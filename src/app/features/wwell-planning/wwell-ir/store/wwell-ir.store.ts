import { extractHttpErrorMessage } from '@core/utils/http-error.util';
import { computed, inject } from '@angular/core';
import { environment } from '@env/environment';
import { HttpContext, HttpErrorResponse } from '@angular/common/http';
import { SUPPRESS_GLOBAL_ERROR } from '@interceptors/error.interceptor';
import { patchState, signalStore, withComputed, withMethods, withState } from '@ngrx/signals';
import { rxMethod } from '@ngrx/signals/rxjs-interop';
import { tapResponse } from '@ngrx/operators';
import { EMPTY, Observable, catchError, firstValueFrom, concatMap, delay, exhaustMap, forkJoin, from, map, of, pipe, switchMap, tap, throwError, timeout, TimeoutError } from 'rxjs';
import { CreateIntegratedRequirementPayload, IntegratedRequirement } from '@models/wwell-planning/integrated-requirement.model';
import { IrAttachment, IrAttachmentSlot, IrPendingAttachment } from '@models/wwell-planning/ir-attachment.model';
import { WWELL_DELETE_DELAY_MS, WWELL_SAVE_DELAY_MS } from '@models/wwell-planning/wwell-planning-loading.constants';
import { SapAttachmentFile } from '@models/sap/sap-trigger.model';
import { SapWorkflowStatusResponse } from '@models/sap/sap-workflow-status.model';
import { SapService } from '@services/sap/sap.service';
import { S3Service } from '@services/s3/s3.service';
import { NotificationService } from '@shared/components/notification/notification.service';
import { AuthStore } from 'src/app/features/auth/store/auth.store';
import { mapSapWorkflowStatusToApprovalChain } from '../wwell-ir-form/wwell-ir-approval.mapper';
import { mergeIrDetailBlocksIntoIntegratedRequirement } from '../wwell-ir-form/wwell-ir-detail-response.mapper';
import { buildIntegratedRequirementFromPayload } from '../wwell-ir-form/wwell-ir-draft.util';
import { WwellIrBulkSavePayload } from '../wwell-ir-form/wwell-ir-payload.model';
import { WwellIrLetterPdfService } from '../wwell-ir-letter-pdf.service';
import { WwellIrService } from '../wwell-ir.service';
import { labelForSlot, slotFromObjectKey } from '../wwell-ir-attachments.config';
import {
  buildSapWorkflowTitle,
  WWELL_IR_SAP_PROCESS_ID,
  WWELL_IR_SAP_SCENARIO_ID,
  WWELL_IR_SAP_WF_STATUS_DRAFT,
  WWELL_IR_SAP_WF_STATUS_IN_PROGRESS,
} from '../wwell-ir-sap.config';
import { isSapWorkflowRecalled } from '../wwell-ir.config';
import {
  WWELL_SAP_PENDING,
  WWELL_SAP_PROGRESS,
  WWELL_SAP_STATUS_TIMEOUT_MS,
  WwellSapProgress,
  isWwellRecallPending,
} from '../../shared/wwell-sap-progress.config';
import { WwellRecallRecord, WwellRecallService, WwellWorkflowState } from '../../shared/wwell-recall.service';
import { attachmentReadError } from '../../shared/wwell-attachment-error.util';
import { WwellIrStoreState, initialWwellIrState } from './wwell-ir.state';

/** Raw base64 (no `data:` prefix) of a blob — the shape SAP's `attachment_files[].b64` expects. */
function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Prefers the backend's own `{ message }` (see ApiResponse<T> — every exad_agwa endpoint here
 *  returns that envelope on both success and error) over Angular's generic "Http failure
 *  response for ..." text, so a specific backend validation error (e.g. an Oracle constraint
 *  message) reaches the user instead of a vague fallback. */
function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof HttpErrorResponse) {
    // status 0 means the request never reached a server at all (refused connection, DNS failure,
    // CORS rejection, offline). There is no ApiResponse envelope to prefer, and `err.error` holds
    // the transport's own TypeError — surfacing its "Failed to fetch" as though it were a backend
    // message tells the user nothing, so the caller's own copy wins here.
    if (err.status === 0) return extractHttpErrorMessage(err, fallback);
    const body: unknown = err.error;
    const backendMessage = body && typeof body === 'object' ? (body as { message?: unknown }).message : undefined;
    if (typeof backendMessage === 'string' && backendMessage) return backendMessage;
    return err.message || fallback;
  }
  return err instanceof Error ? err.message : fallback;
}

/** Like errorMessage above, but prefers the SAP trigger endpoint's own `{ detail: [{ msg }] }`
 *  422 validation shape (SapValidationError) over the generic `{ message }` envelope every other
 *  exad_agwa endpoint here uses — so a real "field X is required" from SAP reaches the user
 *  instead of a vague fallback. */
/** For the recall's reads and writes, whose failures are retried or reported by the recall service. */
function ownErrorHandling(): HttpContext {
  return new HttpContext().set(SUPPRESS_GLOBAL_ERROR, true);
}

function sapErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof HttpErrorResponse) {
    const body: unknown = err.error;
    const detail = body && typeof body === 'object' ? (body as { detail?: unknown }).detail : undefined;
    if (Array.isArray(detail)) {
      const messages = detail
        .map(item => (item && typeof item === 'object' ? (item as { msg?: unknown }).msg : undefined))
        .filter((msg): msg is string => typeof msg === 'string' && msg.length > 0);
      if (messages.length > 0) return messages.join('; ');
    }
  }
  return errorMessage(err, fallback);
}

/** Stamps the just-persisted SAP workflow onto the record: `sapWfId`/`sapWfStatusText` mirror
 *  exactly what `update_ir_sap_wf_prc` just wrote to sap_wf_id/sap_wf_status
 *  (WWELL_IR_SAP_WF_STATUS_IN_PROGRESS — submitting never asks SAP's own GET /display, so this is
 *  a local placeholder, not SAP's real text). `chain` is deliberately left untouched: nothing was
 *  fetched to refresh it with here — the next time this record is *viewed*
 *  (WwellIrStore.loadIrApprovalTimeline, via loadIrDetail or refreshIrApprovalStatus) is what
 *  reads SAP's real current status and chain back over this placeholder, everywhere it's shown
 *  (list badge, detail header badge, Approval Workflow sidebar) at once. */
function markSubmittedForReview(list: readonly IntegratedRequirement[], id: string, sapWfId: number, sapWfStatusText: string): IntegratedRequirement[] {
  // `chain: []` on purpose: a resubmission (after a Rejected/Cancelled/Recalled workflow) mints a brand
  // new SAP workflow, so the previous workflow's steps must not linger on the record — the letter and
  // the sidebar would otherwise keep showing the old table until SAP's own chain is read back.
  return list.map(item => (item.id === id ? { ...item, status: 'submit-for-review' as const, sapWfId, sapWfStatusText, chain: [] } : item));
}

function upsertByIrSeq(list: readonly IntegratedRequirement[], created: IntegratedRequirement): IntegratedRequirement[] {
  const existingIndex = created.irSeq != null ? list.findIndex(item => item.irSeq === created.irSeq) : -1;
  if (existingIndex === -1) return [created, ...list];
  // A brand-new record's `created` (see createIr's own buildIntegratedRequirementFromPayload
  // fallback) has no way to know the record's real approval chain (that's a separate fetch; see
  // loadIrApprovalTimeline), so it always starts a fresh "just initiated" chain. Harmless for a
  // first-time INSERT (nothing to preserve yet), but would otherwise wipe out an already-in-
  // progress/approved record's real chain on every subsequent save. Keep whichever chain this
  // record already had.
  return list.map((item, index) => (index === existingIndex ? { ...created, chain: item.chain } : item));
}

export const WwellIrStore = signalStore(
  withState<WwellIrStoreState>(initialWwellIrState),

  withComputed(
    ({
      irsLoading,
      linkedRequestWells,
      linkedRequestWellsLoading,
      gwdOpsMembers,
      aquifers,
      stratInfos,
      offsetWellSources,
      irsError,
      linkedRequestWellsError,
      gwdOpsMembersError,
      createIrError,
      sapTriggerError,
      sapRecallError,
      irDetailError,
      irApprovalTimelineError,
      deleteIrError,
      attachmentError,
    }) => ({
      isLoading: computed(() => irsLoading() || linkedRequestWellsLoading()),
      /** Trimmed {value,label} view of linkedRequestWells for the "Link to Request" picker itself —
       *  see wwell-ir-editor.component.ts's `applyLinkedRequestWell` for where the full record
       *  (looked up from linkedRequestWells by this same value) drives the auto-populate. */
      linkedRequestWellOptions: computed(() => linkedRequestWells().map(well => ({ value: String(well.prewapSeq), label: well.wellName }))),
      /** FULL_NAME option list for the Geologist Contact "Primary"/"Secondary" pickers — value and
       *  label are the same string; the real EMPNUM to persist is resolved separately via
       *  `geologistEmpNumByName` below at save time. */
      /** {value: code, label: "CODE - description"} for every Formation/Aquifer dropdown — the code is
       *  what gets saved; the description (absent in the JSON fallback list) is display only. */
      aquiferOptions: computed(() =>
        aquifers().map(aquifer => ({ value: aquifer.code, label: aquifer.description ? `${aquifer.code} - ${aquifer.description}` : aquifer.code })),
      ),
      /** {value, label} = st_long_cd for the Formation Tops "Formation" dropdown — the name is both what
       *  the user sees and what gets saved, so there is no separate code to resolve at save time. */
      formationOptions: computed(() => stratInfos().map(strat => ({ value: strat.description, label: strat.description }))),
      /** {value, label} = well name for the Area Water Wells "Select Offset Water Well" picker. */
      offsetWellSourceOptions: computed(() => offsetWellSources().map(well => ({ value: well.wellName, label: well.wellName }))),
      geologistOptions: computed(() => gwdOpsMembers().map(member => member.fullName)),
      /** FULL_NAME → EMPNUM, threaded into buildWwellIrBulkSavePayload's WwellIrSaveContext so
       *  cont_geologist/sub_cont_geologist persist the real employee number, not a display name. */
      geologistEmpNumByName: computed<Readonly<Record<string, number>>>(() =>
        Object.fromEntries(gwdOpsMembers().map(member => [member.fullName, member.empNum])),
      ),
      /** Inverse of geologistEmpNumByName - EMPNUM → FULL_NAME, so a detail/list fetch that comes
       *  back with exad_gwd_ir_header.cont_geologist/sub_cont_geologist (a raw EMPNUM) can be
       *  redisplayed as the name the Geologist Contact picker showed when it was saved. Without
       *  this, mergeIrDetailBlocksIntoIntegratedRequirement has no way to turn that EMPNUM back
       *  into a name and the field renders blank even though the correct value is in the DB. */
      geologistNameByEmpNum: computed<Readonly<Record<number, string>>>(() =>
        Object.fromEntries(gwdOpsMembers().map(member => [member.empNum, member.fullName])),
      ),
      activeErrors: computed(() =>
        [
          irsError(),
          linkedRequestWellsError(),
          gwdOpsMembersError(),
          createIrError(),
          sapTriggerError(),
          sapRecallError(),
          irDetailError(),
          irApprovalTimelineError(),
          deleteIrError(),
          attachmentError(),
        ].filter((message): message is string => message !== null),
      ),
      hasError: computed(
        () =>
          irsError() !== null ||
          linkedRequestWellsError() !== null ||
          gwdOpsMembersError() !== null ||
          createIrError() !== null ||
          sapTriggerError() !== null ||
          sapRecallError() !== null ||
          irDetailError() !== null ||
          irApprovalTimelineError() !== null ||
          deleteIrError() !== null ||
          attachmentError() !== null,
      ),
    }),
  ),

  withMethods((
    store,
    svc = inject(WwellIrService),
    recalls = inject(WwellRecallService),
    sap = inject(SapService),
    s3 = inject(S3Service),
    letterPdf = inject(WwellIrLetterPdfService),
    authStore = inject(AuthStore),
    notify = inject(NotificationService),
  ) => {
    // Step 3, reached only after SAP has accepted the workflow (step 2): records the id on the IR header with
    // "In Progress", then replaces that with SAP's real status. The id is saved first so it is never lost if
    // SAP's status can't be read.
    //
    // Deliberately not called on a failed trigger: sap_wf_id/sap_wf_status describe a workflow
    // that exists in SAP, so recording one for a push SAP never accepted would leave the header
    // pointing at an id no SAP workflow was ever created under.
    function persistSapWorkflow(ir: IntegratedRequirement, irSeq: number, seq: number): void {
      patchState(store, { sapProgress: WWELL_SAP_PROGRESS.updating });
      svc.updateIrSapWorkflow(irSeq, seq, WWELL_IR_SAP_WF_STATUS_IN_PROGRESS).subscribe({
        next: () => {
          patchState(store, {
            sapTriggerError: null,
            irs: markSubmittedForReview(store.irs(), ir.id, seq, WWELL_IR_SAP_WF_STATUS_IN_PROGRESS),
          });
          fetchAndSaveSapStatus(irSeq, seq, WWELL_SAP_PROGRESS.updating, () => patchState(store, { updatingIrStatus: false }));
        },
        error: (err: unknown) =>
          patchState(store, {
            updatingIrStatus: false,
            sapProgress: null,
            sapTriggerError: errorMessage(err, 'SAP workflow triggered, but failed to record it on the integrated requirement'),
          }),
      });
    }

    // Pulls every stored attachment's bytes back from the S3 proxy as base64 for the trigger's
    // `attachment_files`, preceded by the complete IR letter — the "Download PDF"
    // output minus the Approval List table (omitted for SAP only; wellbore diagram captured from an
    // off-screen Letter render, attachments appended as trailing pages; see WwellIrLetterPdfService). All-or-nothing: if any read fails the submit
    // fails, rather than silently sending SAP a review package with documents missing.
    function loadSapAttachmentFiles(ir: IntegratedRequirement, newWorkflowSeq: number) {
      // Always the store's current record for the attachments (an upload/replace since the editor
      // handed `ir` over must not be missed), and always the NEW workflow for the letter: `ir` still
      // carries the previous workflow's id, status text (e.g. Rejected → a red stamp) and approval
      // chain on a resubmission, which is exactly what the letter's workflow table would print.
      const current = store.irs().find(item => item.id === ir.id) ?? ir;
      const submission: IntegratedRequirement = {
        ...ir,
        attachments: current.attachments,
        sapWfId: newWorkflowSeq,
        sapWfStatusText: WWELL_IR_SAP_WF_STATUS_IN_PROGRESS,
        chain: [],
      };
      const letter$ = from(letterPdf.buildLetterPdf(submission, true)).pipe(
        switchMap(blob => blobToBase64(blob)),
        map((b64): SapAttachmentFile => ({ file_name: `${ir.code}-letter.pdf`, b64 })),
      );
      const stored$ = submission.attachments.map(attachment =>
        s3.fetch(attachment.objectKey).pipe(
          map((response): SapAttachmentFile => ({ file_name: attachment.fileName, b64: response.content })),
          catchError((err: unknown) => throwError(() => attachmentReadError(attachment.fileName, err))),
        ),
      );
      return forkJoin([letter$, ...stored$]);
    }

    // Steps 1-2: mint a workflow id (get_wf_next_id_fnc), then push the workflow to SAP under it.
    // workflow_id sent to SAP is the raw minted seq, as-is — no network id or scenario suffix.
    function triggerSapWorkflow(ir: IntegratedRequirement, irSeq: number): void {
      const networkId = authStore.networkId() ?? '';
      svc.getNextSapWorkflowSeq().subscribe({
        next: seq => {
          loadSapAttachmentFiles(ir, seq)
            .pipe(
              switchMap(attachmentFiles =>
                sap.trigger({
                  workflow_title: buildSapWorkflowTitle(ir.code, ir.requestReference.wellName, environment.production),
                  initiator_network_id: networkId,
                  requester_network_id: networkId,
                  process_id: WWELL_IR_SAP_PROCESS_ID,
                  scenario_id: WWELL_IR_SAP_SCENARIO_ID,
                  workflow_id: String(seq),
                  attachment_files: attachmentFiles,
                  body: [],
                }),
              ),
            )
            .subscribe({
              next: () => persistSapWorkflow(ir, irSeq, seq),
              // SAP refused the workflow (or an attachment couldn't be read), so there is nothing to
              // stamp — surface the failure and leave the header exactly as it was.
              error: (err: unknown) =>
                patchState(store, {
                  updatingIrStatus: false,
                  sapProgress: null,
                  sapTriggerError: sapErrorMessage(err, 'Failed to trigger the SAP review workflow'),
                }),
            });
        },
        // Nothing to trigger or persist without a real id — never call SAP with a fabricated one.
        error: (err: unknown) =>
          patchState(store, { updatingIrStatus: false, sapProgress: null, sapTriggerError: errorMessage(err, 'Failed to generate a SAP workflow id') }),
      });
    }

    /** Shows a record's stored workflow: Draft once the id is gone, otherwise the saved status. */
    function applyRecallState(irSeq: number, state: WwellWorkflowState): void {
      patchState(store, {
        irs: store.irs().map(item => {
          if (item.irSeq !== irSeq) return item;
          return state.wfId === null
            ? { ...item, status: 'draft' as const, sapWfId: null, sapWfStatusText: state.wfStatus, chain: [] }
            : { ...item, sapWfId: state.wfId, sapWfStatusText: state.wfStatus };
        }),
      });
    }

    /** Re-reads the approval chain of a workflow SAP closed some other way than by recalling it. */
    function refreshClosedChain(irSeq: number, state: WwellWorkflowState): void {
      if (state.wfId === null || isWwellRecallPending(state.wfStatus)) return;
      sap.getWorkflowStatus(WWELL_IR_SAP_PROCESS_ID, state.wfId).subscribe({
        next: status =>
          patchState(store, {
            irs: store.irs().map(item =>
              item.irSeq === irSeq && item.sapWfId === state.wfId ? { ...item, chain: mapSapWorkflowStatusToApprovalChain(status) } : item,
            ),
          }),
        // The saved status is already shown; the chain is read again when the record is next opened.
        error: () => undefined,
      });
    }

    /** How the recall service reads, saves and shows this IR. It may outlive this screen. */
    function recallRecord(irSeq: number, wfId: number): WwellRecallRecord {
      return {
        key: `ir:${irSeq}`,
        label: store.irs().find(item => item.irSeq === irSeq)?.code ?? `IR ${irSeq}`,
        processId: WWELL_IR_SAP_PROCESS_ID,
        wfId,
        readStored: () =>
          svc.getIrs(ownErrorHandling()).pipe(
            map(irs => {
              const found = irs.find(item => item.irSeq === irSeq);
              if (!found) throw new HttpErrorResponse({ status: 404 });
              return { wfId: found.sapWfId ?? null, wfStatus: found.sapWfStatusText };
            }),
          ),
        save: state => svc.updateIrSapWorkflow(irSeq, state.wfId, state.wfStatus ?? WWELL_IR_SAP_WF_STATUS_DRAFT, ownErrorHandling()),
        show: state => applyRecallState(irSeq, state),
        onSettled: state => {
          applyRecallState(irSeq, state);
          refreshClosedChain(irSeq, state);
        },
      };
    }

    function followRecall(irSeq: number): void {
      const wfId = store.irs().find(item => item.irSeq === irSeq)?.sapWfId;
      if (wfId != null) recalls.follow(recallRecord(irSeq, wfId));
    }

    /** The recall runs in the background and only this record is locked. The service reports the outcome, because the
     *  user may have moved on. */
    function requestRecall(irSeq: number, wfId: number, previousStatus: string): void {
      patchState(store, { recallRequestingIds: [...store.recallRequestingIds(), irSeq] });
      recalls.recall(recallRecord(irSeq, wfId), previousStatus, () =>
        patchState(store, { recallRequestingIds: store.recallRequestingIds().filter(id => id !== irSeq) }),
      );
    }

    /** True while a record's recall is being sent or is waiting for SAP: nothing else may change it. */
    function isRecallLocked(irSeq: number): boolean {
      const text = store.irs().find(item => item.irSeq === irSeq)?.sapWfStatusText;
      return store.recallRequestingIds().includes(irSeq) || isWwellRecallPending(text);
    }

    // Back to an unsubmitted Draft: workflow id cleared and status "Draft" written to the header, the approval chain
    // dropped.
    function writeIrDraft(irSeq: number, sapWfId: number | null): Observable<void> {
      return svc.updateIrSapWorkflow(irSeq, null, WWELL_IR_SAP_WF_STATUS_DRAFT).pipe(
        timeout(WWELL_SAP_STATUS_TIMEOUT_MS),
        tap(() =>
          patchState(store, {
            irs: store.irs().map(item =>
              item.irSeq === irSeq && item.sapWfId === sapWfId
                ? { ...item, status: 'draft' as const, sapWfId: null, sapWfStatusText: WWELL_IR_SAP_WF_STATUS_DRAFT, chain: [] }
                : item,
            ),
          }),
        ),
      );
    }

    // Used when the user reopens a closed workflow for editing.
    function resetIrToDraft(irSeq: number, sapWfId: number | null, progress: WwellSapProgress, failureMessage: string): void {
      patchState(store, { sapProgress: progress });
      writeIrDraft(irSeq, sapWfId).subscribe({
        next: () => patchState(store, { sapProgress: null, sapRecallError: null }),
        error: (err: unknown) =>
          patchState(store, {
            sapProgress: null,
            ...(err instanceof TimeoutError ? { sapNotice: WWELL_SAP_PENDING.save } : { sapRecallError: failureMessage }),
          }),
      });
    }

    // Keeps exad_gwd_ir_header.sap_wf_status in step with what SAP actually reports, so the list (which reads that
    // column) files the record under the right bucket without having to open it. A failed write is ignored here: the
    // next read of the record tries again.
    function syncSapStatusToTable(irSeq: number, sapWfId: number, previousText: string | null, text: string): Observable<void> {
      if (previousText === text) return EMPTY;
      return svc.updateIrSapWorkflow(irSeq, sapWfId, text).pipe(
        timeout(WWELL_SAP_STATUS_TIMEOUT_MS),
        catchError(() => EMPTY),
      );
    }

    /** Puts SAP's real status and chain on the record and returns the header write. Nothing happens if the record has
     *  since been reset or resubmitted, because writing it back would restore the old workflow id. */
    function applySapStatus(irSeq: number, sapWfId: number, status: SapWorkflowStatusResponse): Observable<void> {
      const current = store.irs().find(item => item.irSeq === irSeq);
      if (current && current.sapWfId !== sapWfId) return EMPTY;
      const text = status.header.wf_status_text;
      // The recall service saves a pending recall's outcome; here only the chain is shown.
      if (isWwellRecallPending(current?.sapWfStatusText)) {
        patchState(store, {
          irs: store.irs().map(item => (item.irSeq === irSeq ? { ...item, chain: mapSapWorkflowStatusToApprovalChain(status) } : item)),
        });
        followRecall(irSeq);
        return EMPTY;
      }
      // A recall SAP confirmed after the app stopped waiting for it: the IR goes back to Draft now.
      if (isSapWorkflowRecalled(text)) return writeIrDraft(irSeq, sapWfId).pipe(catchError(() => EMPTY));
      patchState(store, {
        irs: store.irs().map(item =>
          item.irSeq === irSeq ? { ...item, chain: mapSapWorkflowStatusToApprovalChain(status), sapWfStatusText: text } : item,
        ),
      });
      return syncSapStatusToTable(irSeq, sapWfId, current?.sapWfStatusText ?? null, text);
    }

    /** Reads SAP's status and saves it, keeping the screen blocked until both are done. Used after a submit and by the
     *  manual refresh. It has its own subscription: loadIrApprovalTimeline cancels its request when another record is
     *  selected. */
    function fetchAndSaveSapStatus(irSeq: number, sapWfId: number, progress: WwellSapProgress, onDone: () => void = () => undefined): void {
      patchState(store, { sapProgress: progress, sapNotice: null, irApprovalTimelineLoading: true, irApprovalTimelineError: null });
      const finish = () => {
        patchState(store, { sapProgress: null, irApprovalTimelineLoading: false });
        onDone();
      };
      sap
        .getWorkflowStatus(WWELL_IR_SAP_PROCESS_ID, sapWfId)
        .pipe(
          timeout(WWELL_SAP_STATUS_TIMEOUT_MS),
          concatMap(status => applySapStatus(irSeq, sapWfId, status)),
        )
        .subscribe({
          complete: finish,
          error: (err: unknown) => {
            patchState(
              store,
              err instanceof TimeoutError
                ? { sapNotice: WWELL_SAP_PENDING.status }
                : { irApprovalTimelineError: sapErrorMessage(err, 'Failed to load the SAP approval workflow status') },
            );
            finish();
          },
        });
    }

    const loadIrs = rxMethod<void>(
      pipe(
        tap(() => patchState(store, { irsLoading: true, irsError: null })),
        switchMap(() =>
          svc.getIrs().pipe(
            tapResponse({
              next: irs => {
                patchState(store, { irs, irsLoading: false });
                irs.forEach(ir => {
                  if (ir.irSeq != null && isWwellRecallPending(ir.sapWfStatusText)) followRecall(ir.irSeq);
                });
              },
              error: (err: unknown) => patchState(store, { irsLoading: false, irsError: errorMessage(err, 'Failed to load integrated requirements') }),
            }),
          ),
        ),
      ),
    );

    // exhaustMap, not switchMap: this fires once at list init and again on the first selection —
    // milliseconds apart whenever the list is already in the store — and switchMap aborted the first
    // request (a red "(canceled)" row in the network tab) in favor of an identical second one.
    const loadLinkedRequestWells = rxMethod<void>(
      pipe(
        tap(() => patchState(store, { linkedRequestWellsLoading: true, linkedRequestWellsError: null })),
        exhaustMap(() =>
          svc.getEligibleWellsForIr().pipe(
            tapResponse({
              next: linkedRequestWells => patchState(store, { linkedRequestWells, linkedRequestWellsLoading: false }),
              error: (err: unknown) =>
                patchState(store, {
                  linkedRequestWellsLoading: false,
                  linkedRequestWellsError: errorMessage(err, 'Failed to load wells eligible for IR initiation'),
                }),
            }),
          ),
        ),
      ),
    );

    // Stable reference data (not tied to a specific IR selection, unlike loadLinkedRequestWells) —
    // loaded once at list-page init, see WwellIrComponent.ngOnInit.
    const loadGwdOpsMembers = rxMethod<void>(
      pipe(
        tap(() => patchState(store, { gwdOpsMembersLoading: true, gwdOpsMembersError: null })),
        switchMap(() =>
          svc.getGwdOpsMembers().pipe(
            tapResponse({
              next: gwdOpsMembers => patchState(store, { gwdOpsMembers, gwdOpsMembersLoading: false }),
              error: (err: unknown) =>
                patchState(store, { gwdOpsMembersLoading: false, gwdOpsMembersError: errorMessage(err, 'Failed to load GWD ops members') }),
            }),
          ),
        ),
      ),
    );

    const loadStratInfos = rxMethod<void>(
      pipe(
        switchMap(() =>
          svc.getStratInfo().pipe(
            tapResponse({
              next: stratInfos => patchState(store, { stratInfos }),
              error: (err: unknown) => notify.error(errorMessage(err, 'Failed to load formation list')),
            }),
          ),
        ),
      ),
    );

    const loadOffsetWellSources = rxMethod<void>(
      pipe(
        switchMap(() =>
          svc.getOffsetWellSources().pipe(
            tapResponse({
              // A well is identified by its name, so one without a name can't be picked.
              next: wells => patchState(store, { offsetWellSources: wells.filter(well => !!well.wellName?.trim()) }),
              error: (err: unknown) => notify.error(errorMessage(err, 'Failed to load offset water wells')),
            }),
          ),
        ),
      ),
    );

    const loadAquifers = rxMethod<void>(
      pipe(
        switchMap(() =>
          svc.getAquifers().pipe(
            tapResponse({
              next: aquifers => patchState(store, { aquifers }),
              error: (err: unknown) => notify.error(errorMessage(err, 'Failed to load aquifer list')),
            }),
          ),
        ),
      ),
    );

    const loadDropdownMenus = rxMethod<void>(
      pipe(
        switchMap(() =>
          svc.getDropdownMenus().pipe(
            tapResponse({
              next: dropdownMenus => patchState(store, { dropdownMenus }),
              // Non-fatal: the dropdowns just stay empty (no arrow) until a reload succeeds.
              error: () => undefined,
            }),
          ),
        ),
      ),
    );

    // Keyed by ir_seq (the real primary key once an IR is saved) — switchMap cancels a still-in-
    // flight fetch for a previously-selected row if the user picks another one before it resolves,
    // so a slow first response can never land after (and clobber) a faster later selection.
    const loadIrDetail = rxMethod<number>(
      pipe(
        tap(() => patchState(store, { irDetailLoading: true, irDetailError: null })),
        switchMap(irSeq =>
          svc.getIrDetailBlocks(irSeq).pipe(
            tapResponse({
              next: blocks => {
                const existing = store.irs().find(item => item.irSeq === irSeq);
                // Nothing to merge onto if the summary row isn't loaded (shouldn't happen from the
                // normal select-a-row flow) — just clear the loading flag and leave state as-is.
                if (!existing) {
                  patchState(store, { irDetailLoading: false });
                  return;
                }
                const merged = mergeIrDetailBlocksIntoIntegratedRequirement(existing, blocks, store.geologistNameByEmpNum());
                patchState(store, { irs: upsertByIrSeq(store.irs(), merged), irDetailLoading: false });
                // Only the detail fetch's exad_gwd_ir_header block carries sap_wf_id (the list
                // endpoint doesn't — see wwell-ir-summary.mapper.ts), so this is the first point a
                // real SAP lookup becomes possible for a freshly-selected record.
                loadIrApprovalTimeline({ irSeq, sapWfId: merged.sapWfId });
              },
              error: (err: unknown) =>
                patchState(store, { irDetailLoading: false, irDetailError: errorMessage(err, 'Failed to load integrated requirement detail') }),
            }),
          ),
        ),
      ),
    );

    // Feeds the Approval Workflow sidebar straight from SAP's own GET /display, looked up by the
    // IR's sapWfId (== wf_obj_id, the raw id minted by Submit for Review — see
    // wwell-ir-sap.config.ts). An IR never submitted has no sapWfId and therefore no SAP workflow
    // to look up — that case clears the chain locally instead of calling SAP with nothing to ask
    // about. Same switchMap-cancels-a-stale-fetch reasoning as loadIrDetail applies when the
    // selection changes quickly.
    const loadIrApprovalTimeline = rxMethod<{ irSeq: number; sapWfId: number | null }>(
      pipe(
        tap(() => patchState(store, { irApprovalTimelineLoading: true, irApprovalTimelineError: null })),
        switchMap(({ irSeq, sapWfId }) => {
          // Nothing to look up yet — leave `chain` exactly as it was (the initial local preview;
          // see buildIntegratedRequirementFromPayload) rather than blank it, since chainBorderColor
          // reads it for the detail panel's accent strip in both view and edit mode, not only the
          // view-mode sidebar this gates (wwell-ir.component.html).
          if (sapWfId == null) {
            patchState(store, { irApprovalTimelineLoading: false });
            return EMPTY;
          }
          return sap.getWorkflowStatus(WWELL_IR_SAP_PROCESS_ID, sapWfId).pipe(
            tapResponse({
              next: status => {
                applySapStatus(irSeq, sapWfId, status).subscribe();
                patchState(store, { irApprovalTimelineLoading: false });
              },
              error: (err: unknown) =>
                patchState(store, {
                  irApprovalTimelineLoading: false,
                  irApprovalTimelineError: sapErrorMessage(err, 'Failed to load the SAP approval workflow status'),
                }),
            }),
          );
        }),
      ),
    );

    /** Every object stored under this IR's prefix (trailing slash so IR 900's query can never match
     *  IR 9006's objects — see S3Service.search), newest-first from the proxy and reversed here to
     *  oldest-uploaded-first (matches `irAttachmentsFor`'s doc comment). A key that doesn't parse as
     *  one of this app's own slots (see `slotFromObjectKey`) is silently skipped rather than shown
     *  with a broken slot. */
    const loadIrAttachments = rxMethod<number>(
      pipe(
        tap(() => patchState(store, { attachmentsLoading: true, attachmentError: null })),
        switchMap(irSeq =>
          s3.search(`ir-attachments/ir-${irSeq}/`).pipe(
            tapResponse({
              next: ({ objects }) => {
                const attachments: IrAttachment[] = [...objects]
                  .reverse()
                  .flatMap(object => {
                    const slot = slotFromObjectKey(object.OBJ_KEY);
                    if (!slot) return [];
                    return [
                      {
                        slot,
                        objectKey: object.OBJ_KEY,
                        label: labelForSlot(slot),
                        fileName: object.ORIGINAL_FILENAME,
                        sizeBytes: object.OBJ_SIZE,
                        contentType: object.CONTENT_TYPE_CD,
                      },
                    ];
                  });
                patchState(store, {
                  irs: store.irs().map(item => (item.irSeq === irSeq ? { ...item, attachments } : item)),
                  attachmentsLoading: false,
                });
              },
              error: (err: unknown) =>
                patchState(store, { attachmentsLoading: false, attachmentError: errorMessage(err, 'Failed to load attachments') }),
            }),
          ),
        ),
      ),
    );

    /** Appends a newly-uploaded attachment onto the record, leaving every existing one (in this
     *  slot or any other) untouched — a slot accumulates attachments rather than holding just one. */
    const appendAttachment = (irSeq: number, attachment: IrAttachment) =>
      store.irs().map(item => (item.irSeq === irSeq ? { ...item, attachments: [...item.attachments, attachment] } : item));

    /** Drops one specific stored attachment (matched by its object key, its only identity) off the
     *  record, leaving every other attachment in place. */
    const withoutAttachment = (irSeq: number, objectKey: string) =>
      store.irs().map(item =>
        item.irSeq === irSeq ? { ...item, attachments: item.attachments.filter(existing => existing.objectKey !== objectKey) } : item,
      );

    /** Marks one pending file as mid-upload (or clears that marking) — shared by the single-item
     *  and sweep upload paths below so both track busy/progress identically per file id. */
    function setPendingUploadBusy(id: string, percent: number | null): void {
      patchState(store, {
        uploadingPendingIds: new Set(store.uploadingPendingIds()).add(id),
        uploadProgressByPendingId: { ...store.uploadProgressByPendingId(), [id]: percent },
      });
    }

    function clearPendingUploadBusy(id: string): void {
      const uploadingPendingIds = new Set(store.uploadingPendingIds());
      uploadingPendingIds.delete(id);
      const uploadProgressByPendingId = { ...store.uploadProgressByPendingId() };
      delete uploadProgressByPendingId[id];
      patchState(store, { uploadingPendingIds, uploadProgressByPendingId });
    }

    /** Drops one staged file (by id) from its slot's pending list, leaving any others staged there untouched. */
    function withoutPendingAttachment(slot: IrAttachmentSlot, id: string): Partial<Record<IrAttachmentSlot, readonly IrPendingAttachment[]>> {
      const remaining = (store.pendingAttachments()[slot] ?? []).filter(item => item.id !== id);
      return { ...store.pendingAttachments(), [slot]: remaining };
    }

    /**
     * Uploads one staged file straight to the S3 object-store proxy — the sole upload call now,
     * with no agwa-planning involvement at all (see ir-attachment.model.ts's class doc comment).
     * Independent of every other file in flight — each call tracks its own busy/progress by the
     * pending item's id (see `uploadingPendingIds`/`uploadProgressByPendingId`), so clicking several
     * rows' Upload buttons in a row fires that many concurrent requests rather than queuing behind
     * one another. Clears the staging only after the proxy confirms, so a failed upload leaves the
     * file in its slot to retry rather than silently dropping the user's pick.
     */
    function uploadOne(irSeq: number, slot: IrAttachmentSlot, item: IrPendingAttachment): void {
      setPendingUploadBusy(item.id, null);
      patchState(store, { attachmentError: null });
      const networkId = authStore.networkId() ?? '';
      const prefix = `ir-attachments/ir-${irSeq}/${slot}`;
      s3.store(item.file, prefix, networkId, item.file.name).subscribe({
        next: ({ percent, response }) => {
          if (!response) {
            setPendingUploadBusy(item.id, percent);
            return;
          }
          const attachment: IrAttachment = {
            slot,
            objectKey: response.key,
            label: labelForSlot(slot),
            fileName: item.file.name,
            sizeBytes: item.file.size,
            contentType: response.content_type,
          };
          clearPendingUploadBusy(item.id);
          patchState(store, {
            irs: appendAttachment(irSeq, attachment),
            pendingAttachments: withoutPendingAttachment(slot, item.id),
          });
          notify.info(`${attachment.label} uploaded.`);
        },
        error: (err: unknown) => {
          clearPendingUploadBusy(item.id);
          patchState(store, { attachmentError: errorMessage(err, `Failed to upload the ${slot} attachment`) });
        },
      });
    }

    return {
      loadIrs(): void {
        loadIrs();
      },

      loadIrDetail(irSeq: number): void {
        loadIrDetail(irSeq);
      },

      loadIrAttachments(irSeq: number): void {
        loadIrAttachments(irSeq);
      },

      /**
       * Stages a picked file alongside whatever else is already staged for that slot — attaching
       * never replaces, only adds. Attaching never uploads on its own either: the user sends it with
       * the file's own upload action (`uploadPendingAttachment`), or, for a New IR with no ir_seq to
       * upload against yet, the first save flushes everything staged via `uploadPendingAttachments`.
       */
      addPendingAttachment(slot: IrAttachmentSlot, file: File): string {
        const item: IrPendingAttachment = { id: crypto.randomUUID(), file };
        const existing = store.pendingAttachments()[slot] ?? [];
        patchState(store, {
          pendingAttachments: { ...store.pendingAttachments(), [slot]: [...existing, item] },
          attachmentError: null,
        });
        return item.id;
      },

      /** Sends one staged file. See `uploadOne` above for why this is safe to call for several
       *  files at once without them fighting over shared progress/busy state. */
      uploadPendingAttachment(irSeq: number, slot: IrAttachmentSlot, id: string): void {
        const item = (store.pendingAttachments()[slot] ?? []).find(candidate => candidate.id === id);
        if (!item) return;
        uploadOne(irSeq, slot, item);
      },

      /** Un-stages one file without sending it — the user changed their mind before uploading. */
      removePendingAttachment(slot: IrAttachmentSlot, id: string): void {
        patchState(store, { pendingAttachments: withoutPendingAttachment(slot, id) });
      },

      /** Drops every held file — the draft was abandoned, or a different record was selected. */
      clearPendingAttachments(): void {
        patchState(store, { pendingAttachments: {} });
      },

      /**
       * Uploads everything held for a draft that has just been assigned `irSeq` — every staged file
       * in every slot, each independently (see `uploadOne`). State is cleared up front so a second
       * save can't re-upload the same files, and a failure on one file doesn't abort the others:
       * each reports its own error and the rest continue.
       */
      uploadPendingAttachments(irSeq: number): void {
        const bySlot = store.pendingAttachments();
        patchState(store, { pendingAttachments: {} });
        (Object.entries(bySlot) as [IrAttachmentSlot, readonly IrPendingAttachment[]][]).forEach(([slot, items]) =>
          items.forEach(item => uploadOne(irSeq, slot, item)),
        );
      },

      /** Deletes one specific stored attachment by its object key — its only identity now. Tracked
       *  by that same key in `deletingAttachmentKeys` so only this one row shows busy, not the rest
       *  of the slot's list. Calls the S3 object-store proxy directly — there is no backend
       *  round-trip for attachments at all anymore (see ir-attachment.model.ts's class doc comment). */
      deleteIrAttachment(irSeq: number, objectKey: string): void {
        const networkId = authStore.networkId() ?? '';
        patchState(store, { deletingAttachmentKeys: new Set(store.deletingAttachmentKeys()).add(objectKey), attachmentError: null });
        s3.delete(objectKey, networkId).subscribe({
          next: () => {
            const deletingAttachmentKeys = new Set(store.deletingAttachmentKeys());
            deletingAttachmentKeys.delete(objectKey);
            patchState(store, { irs: withoutAttachment(irSeq, objectKey), deletingAttachmentKeys });
          },
          error: (err: unknown) => {
            const deletingAttachmentKeys = new Set(store.deletingAttachmentKeys());
            deletingAttachmentKeys.delete(objectKey);
            patchState(store, { deletingAttachmentKeys, attachmentError: errorMessage(err, 'Failed to remove the attachment') });
          },
        });
      },

      loadLinkedRequestWells(): void {
        loadLinkedRequestWells();
      },

      loadGwdOpsMembers(): void {
        loadGwdOpsMembers();
      },

      loadAquifers(): void {
        loadAquifers();
      },

      loadStratInfos(): void {
        loadStratInfos();
      },

      loadOffsetWellSources(): void {
        loadOffsetWellSources();
      },

      loadDropdownMenus(): void {
        loadDropdownMenus();
      },

      /**
       * No optimistic echo: the backend only ever confirms an `ir_seq` (see WwellIrSaveResult),
       * so this waits out a real follow-up GET (getIrDetailBlocks) and merges *that* onto the
       * record's last known-real state before `irs` ever changes — never onto whatever was just
       * typed. A field with no backing column at all (client, targetAquifer, targetDepthFt... see
       * mergeIrDetailBlocksIntoIntegratedRequirement's own doc comment) simply won't reflect the
       * edit once this settles, since there is nowhere real to read it back from — better an
       * honest revert than a value that only looks saved until the next reload.
       *
       * `creatingIr` stays true for both round-trips (POST, then GET), so the spinner is what
       * covers the extra latency — nothing renders in between.
       */
      createIr(payload: CreateIntegratedRequirementPayload, irBulkPayload: WwellIrBulkSavePayload): void {
        patchState(store, { creatingIr: true, createIrError: null });
        svc
          .createIr(irBulkPayload)
          .pipe(
            delay(WWELL_SAVE_DELAY_MS),
            // A brand-new IR is inserted with status Draft (no workflow id yet); a re-save of an existing one leaves
            // its status alone. A failed stamp must not read as a failed save — the list then simply files it under Active.
            switchMap(irSeq => {
              const isNew = irSeq !== null && store.draftIrSeq() !== irSeq && !store.irs().some(item => item.irSeq === irSeq);
              if (!isNew) return of(irSeq);
              return svc.updateIrSapWorkflow(irSeq, null, WWELL_IR_SAP_WF_STATUS_DRAFT).pipe(
                map(() => irSeq),
                catchError(() => of(irSeq)),
              );
            }),
            switchMap(irSeq => {
              if (irSeq === null) return of({ irSeq, blocks: null });
              return svc.getIrDetailBlocks(irSeq).pipe(
                map(blocks => ({ irSeq, blocks })),
                // The save itself already succeeded here — a hiccup on this second, read-only
                // call must not read as "the save failed" (see the `blocks === null` branch below).
                catchError(() => of({ irSeq, blocks: null })),
              );
            }),
          )
          .subscribe({
            next: ({ irSeq, blocks }) => {
              if (irSeq === null) {
                // No identity to file this under at all — shouldn't happen for a genuine backend
                // success, so there's nothing to merge or select; just stop spinning.
                patchState(store, { creatingIr: false });
                return;
              }
              if (blocks === null) {
                // Confirmed saved (a real ir_seq came back) but the follow-up detail fetch failed
                // — record the real identity so a resave correctly UPDATEs instead of re-INSERTing,
                // but leave `irs` untouched rather than show anything unconfirmed.
                patchState(store, {
                  draftIrSeq: irSeq,
                  creatingIr: false,
                  createIrError: 'Saved, but the latest data failed to reload — refresh to see it.',
                });
                return;
              }
              const existing = store.irs().find(item => item.irSeq === irSeq);
              const base =
                existing ?? buildIntegratedRequirementFromPayload(payload, { id: `IR-${irSeq}`, code: `IR-${irSeq}`, irSeq });
              const merged = mergeIrDetailBlocksIntoIntegratedRequirement(base, blocks, store.geologistNameByEmpNum());
              patchState(store, {
                irs: upsertByIrSeq(store.irs(), merged),
                draftIrSeq: irSeq,
                creatingIr: false,
              });
              // A brand-new record's local draft never had a real sapWfId — this GET's own
              // exad_gwd_ir_header block is the first point one could exist (a resave of an
              // already-submitted IR).
              loadIrApprovalTimeline({ irSeq, sapWfId: merged.sapWfId });
            },
            error: (err: unknown) => patchState(store, { creatingIr: false, createIrError: errorMessage(err, 'Failed to create integrated requirement') }),
          });
      },

      /**
       * "Submit for Review" is the SAP workflow submission, in three steps against two backends:
       * mint a workflow id (agwa-planning's get_wf_next_id_fnc) → push the workflow to SAP AAE
       * under that id (SapService.trigger) → record the id on the IR header (update_ir_sap_wf_prc) with
       * "In Progress". SAP's real status (GET /display) is then read and saved over it.
       *
       * There is no separate IR status-transition call: exad_gwd_ir_header has no status column of
       * its own, so the SAP workflow columns this writes ARE the record of having submitted.
       * `updatingIrStatus` stays true across all three so the editor's Submit button spins for the
       * whole action rather than flickering between steps.
       */
      submitIrForReview(ir: IntegratedRequirement): void {
        if (store.sapProgress() !== null || (ir.irSeq != null && isRecallLocked(ir.irSeq))) return;
        // A draft that was never saved has no ir_seq to file the workflow under, so there would be
        // nothing to record the outcome against — refuse before calling SAP rather than after.
        if (ir.irSeq == null) {
          patchState(store, { sapTriggerError: 'Save the integrated requirement before submitting it for review.' });
          return;
        }
        if (!ir.attachments.some(attachment => attachment.slot === 'location-map')) {
          patchState(store, { sapTriggerError: 'Attach a Location Map before submitting for review.' });
          return;
        }
        patchState(store, { updatingIrStatus: true, sapTriggerError: null, sapNotice: null, sapProgress: WWELL_SAP_PROGRESS.submitting });
        triggerSapWorkflow(ir, ir.irSeq);
      },

      /** "Recall" pulls back an already-submitted workflow — the editor only shows the button once
       *  `sapWfId` is set (see WwellIrEditorComponent.canRecallIr), but this guards it again since
       *  the store method is the one place that actually matters: there is no workflow to recall
       *  without a real `irSeq`/`sapWfId` pair to act on. */
      recallIr(ir: IntegratedRequirement): void {
        if (store.sapProgress() !== null) return;
        if (ir.irSeq == null || ir.sapWfId == null) {
          patchState(store, { sapRecallError: 'This integrated requirement has not been submitted for review.' });
          return;
        }
        // A pending record may be recalled again: SAP is rechecked and the recall resent if it must be.
        if (store.recallRequestingIds().includes(ir.irSeq)) return;
        patchState(store, { sapRecallError: null, sapNotice: null });
        requestRecall(ir.irSeq, ir.sapWfId, ir.sapWfStatusText ?? WWELL_IR_SAP_WF_STATUS_IN_PROGRESS);
      },

      /** Reopens an IR whose workflow is already closed (rejected, recalled, cancelled or approved) for editing. A live
       *  workflow must go through recallIr instead, or it would stay pending in SAP. */
      reopenIr(ir: IntegratedRequirement): void {
        if (ir.irSeq == null || store.sapProgress() !== null || isRecallLocked(ir.irSeq)) return;
        patchState(store, { sapRecallError: null, sapNotice: null });
        resetIrToDraft(ir.irSeq, ir.sapWfId ?? null, WWELL_SAP_PROGRESS.reopening, 'Failed to reopen the integrated requirement for editing');
      },

      /** On-demand counterpart to the automatic loadIrDetail → loadIrApprovalTimeline refresh: lets
       *  the UI (the Approval Workflow sidebar's refresh button, the detail header's status badge)
       *  pull SAP's real current status/chain for an already-selected record without needing a
       *  reselect. A no-op for a record with no `sapWfId` — there is no SAP workflow to ask about
       *  yet, same guard `loadIrApprovalTimeline` itself already applies. */
      refreshIrApprovalStatus(irSeq: number, sapWfId: number | null): void {
        if (sapWfId == null || store.sapProgress() !== null) return;
        fetchAndSaveSapStatus(irSeq, sapWfId, WWELL_SAP_PROGRESS.refreshing);
      },

      /** Reads SAP's live status/chain for the record's CURRENT workflow, writes it into the store
       *  (so the screen matches) and returns the record with it applied — what the letter/PDF must
       *  print, rather than whatever was cached when the record was last opened. Resolves with the
       *  record unchanged when it has no `sapWfId` or SAP can't be reached: a SAP outage must not
       *  block a download, it just falls back to the last known workflow. */
      async syncApprovalStatus(ir: IntegratedRequirement): Promise<IntegratedRequirement> {
        if (ir.irSeq == null || ir.sapWfId == null) return ir;
        try {
          const status = await firstValueFrom(sap.getWorkflowStatus(WWELL_IR_SAP_PROCESS_ID, ir.sapWfId));
          const stored = store.irs().find(item => item.irSeq === ir.irSeq)?.sapWfStatusText ?? ir.sapWfStatusText;
          const fresh = {
            chain: mapSapWorkflowStatusToApprovalChain(status),
            sapWfStatusText: isWwellRecallPending(stored) ? stored : status.header.wf_status_text,
          };
          patchState(store, { irs: store.irs().map(item => (item.irSeq === ir.irSeq ? { ...item, ...fresh } : item)) });
          return { ...ir, ...fresh };
        } catch {
          return ir;
        }
      },

      /** Deletes the whole IR (header row, cascading to casing/tops/hydrogeology/water — see
       *  WwellIrService.deleteIr) and drops it from `irs` on success. `irSeq` must already be a
       *  persisted record's — there's nothing to delete server-side for a local-only draft. */
      deleteIr(irSeq: number): void {
        patchState(store, { deletingIr: true, deleteIrError: null });
        svc
          .deleteIr(irSeq)
          .pipe(delay(WWELL_DELETE_DELAY_MS))
          .subscribe({
            next: () => patchState(store, { irs: store.irs().filter(item => item.irSeq !== irSeq), deletingIr: false }),
            error: (err: unknown) => patchState(store, { deletingIr: false, deleteIrError: errorMessage(err, 'Failed to delete integrated requirement') }),
          });
      },
    };
  }),
);
