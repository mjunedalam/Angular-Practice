import { HttpErrorResponse } from '@angular/common/http';
import { computed, inject } from '@angular/core';
import { patchState, signalStore, withComputed, withHooks, withMethods, withState } from '@ngrx/signals';
import { Observable, catchError, concatMap, finalize, firstValueFrom, forkJoin, from, last, lastValueFrom, map, of, switchMap, tap, throwError, timeout, TimeoutError } from 'rxjs';
import { WldaAttachment, WldaDraft, WldaLetter, WldaPrewap } from '@models/wwell-planning/wlda.model';
import { environment } from '@env/environment';
import { SapAttachmentFile } from '@models/sap/sap-trigger.model';
import { ApprovalChainStep } from '@models/wwell-planning/wwell-planning.model';
import { S3Service } from '@services/s3/s3.service';
import { SapService } from '@services/sap/sap.service';
import { NotificationService } from '@shared/components/notification/notification.service';
import { AuthStore } from 'src/app/features/auth/store/auth.store';
import { mapSapWorkflowStatusToApprovalChain } from '../../wwell-ir/wwell-ir-form/wwell-ir-approval.mapper';
import { WwellIrService } from '../../wwell-ir/wwell-ir.service';
import {
  WWELL_SAP_PENDING,
  WWELL_SAP_PROGRESS,
  WWELL_SAP_STATUS_TIMEOUT_MS,
  WwellSapProgress,
} from '../../shared/wwell-sap-progress.config';
import { WwellRecallService } from '../../shared/wwell-recall.service';
import { attachmentReadError } from '../../shared/wwell-attachment-error.util';
import { WldaService } from '../wlda.service';
import { WLDA_BUSINESS_LINE_APPROVAL, WLDA_DEFAULT_BUSINESS_LINE, WLDA_DISTRIBUTION_MENU, WLDA_SAP_PROCESS_ID, WLDA_SAP_WF_STATUS_APPROVED, WLDA_SAP_WF_STATUS_DRAFT, WLDA_SAP_WF_STATUS_IN_PROGRESS, buildWldaSapWorkflowTitle } from '../wlda.config';
import { buildWldaPdf } from '../wlda-pdf.util';
import {
  WLDA_EMPTY_DRAFT,
  draftOfLetter,
  isWldaDraftDirty,
  toWldaCreatePayload,
  toWldaUpdatePayload,
  viewOfLetter,
  hasLiveWldaWorkflow,
  isApprovalChainComplete,
  isSapApprovalText,
  findPlanForWell,
  isWldaLocked,
  statusOfLetter,
  validateWldaDraft,
  wldaFieldErrors,
  wldaCode,
  wldaKey,
  wldaS3Prefix,
  wldaWellName,
} from '../wlda.util';

/** `empty` = nothing open; `view` = a saved letter, read-only; `create` / `edit` = the draft is live. */
export type WldaMode = 'empty' | 'view' | 'create' | 'edit';

interface WldaState {
  readonly letters: readonly WldaLetter[];
  readonly prewaps: readonly WldaPrewap[];
  /** The letter being authored (create) or changed (edit — then `selectedKey` is also set). */
  readonly draft: WldaDraft | null;
  /** `wldaKey` of the saved letter open on the right, or null. */
  readonly selectedKey: string | null;
  /** Files stored in S3 for the opened letter. */
  readonly storedAttachments: readonly WldaAttachment[];
  readonly loading: boolean;
  readonly saving: boolean;
  readonly deleting: boolean;
  readonly loadError: string | null;
  /** The one-file upload dialog for a saved letter: in flight, byte progress (null = unknown), last failure. */
  readonly uploadingFile: boolean;
  readonly uploadPercent: number | null;
  readonly uploadError: string | null;
  /** The selected letter's SAP approval chain (read live from SAP's GET /display) and whether it is loading. */
  readonly approvalChain: readonly ApprovalChainStep[];
  readonly approvalLoading: boolean;
  /** Letters (by wldaKey) whose recall is running: sent, and SAP has not closed the workflow yet. */
  readonly recallRequestingKeys: readonly string[];
  /** The current step of a running SAP workflow action; the page is blocked while it is set. */
  readonly sapProgress: string | null;
  /** The recipients every letter is distributed to, from the dropdown lookup table. */
  readonly distribution: readonly string[];
}

const initialState: WldaState = {
  letters: [],
  prewaps: [],
  distribution: [],
  draft: null,
  selectedKey: null,
  storedAttachments: [],
  loading: false,
  saving: false,
  deleting: false,
  loadError: null,
  uploadingFile: false,
  uploadPercent: null,
  uploadError: null,
  approvalChain: [],
  approvalLoading: false,
  recallRequestingKeys: [],
  sapProgress: null,
};

/** Prefers the backend's own `{ message }` over Angular's generic "Http failure response" text. */
function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof HttpErrorResponse) {
    const body: unknown = err.error;
    const message = body && typeof body === 'object' ? (body as { message?: unknown }).message : undefined;
    return err.status !== 0 && typeof message === 'string' && message ? message : fallback;
  }
  return err instanceof Error ? err.message : fallback;
}

/** Prefers SAP's own 422 `detail[].msg` list over the generic `{ message }` envelope. */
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

/** Raw base64 (no `data:` prefix) of bytes — the shape SAP's `attachment_files[].b64` expects. */
function bytesToBase64(bytes: Uint8Array): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([bytes as BlobPart]));
  });
}

/** Copies the plan's details into the draft; `overwrite` (an explicit well link) replaces typed values, otherwise only blanks are filled. */
function fillFromPlan(draft: WldaDraft, plan: WldaPrewap, overwrite = false): WldaDraft {
  const blank = (value: string) => overwrite || value.trim() === '';
  return {
    ...draft,
    prewapSeq: plan.prewapSeq,
    field: overwrite ? (plan.wPrimHid ?? '') : draft.field,
    wellNumber: overwrite ? (plan.wNum ?? '') : draft.wellNumber,
    waterWellName: blank(draft.waterWellName) ? `${plan.wPrimHid ?? ''}-${plan.wNum ?? ''}` : draft.waterWellName,
    reservoir: blank(draft.reservoir) ? (plan.targetForm ?? '') : draft.reservoir,
    wellType: blank(draft.wellType) ? (plan.wellType ?? '') : draft.wellType,
    totalDepth: blank(draft.totalDepth) ? (plan.targetDpth == null ? '' : String(plan.targetDpth)) : draft.totalDepth,
    svYutmCord: blank(draft.svYutmCord) ? (plan.surfaceNorth == null ? '' : String(plan.surfaceNorth)) : draft.svYutmCord,
    svXutmCord: blank(draft.svXutmCord) ? (plan.surfaceEast == null ? '' : String(plan.surfaceEast)) : draft.svXutmCord,
    svUtmZn: blank(draft.svUtmZn) ? (plan.svUtmZn == null ? '' : String(plan.svUtmZn)) : draft.svUtmZn,
  };
}

export const WldaStore = signalStore(
  withState<WldaState>(initialState),

  withComputed(({ letters, prewaps, draft, selectedKey, recallRequestingKeys }) => {
    const selectedLetter = computed(() => letters().find(letter => wldaKey(letter) === selectedKey()) ?? null);
    const draftPlan = computed(() => {
      const current = draft();
      if (!current) return null;
      if (selectedLetter() || current.prewapSeq !== null) return prewaps().find(plan => plan.prewapSeq === current.prewapSeq) ?? null;
      return findPlanForWell(prewaps(), current.field, current.wellNumber);
    });
    /** The selected letter's recall is running. */
    const selectedRecallBusy = computed(() => {
      const key = selectedKey();
      return key !== null && recallRequestingKeys().includes(key);
    });
    return {
      selectedLetter,
      selectedRecallBusy,
      draftPlan,
      draftFieldErrors: computed(() => {
        const current = draft();
        return current ? wldaFieldErrors(current, selectedLetter() ? 'edit' : 'create', draftPlan()) : {};
      }),
      draftErrors: computed(() => {
        const current = draft();
        return current ? validateWldaDraft(current, selectedLetter() ? 'edit' : 'create', draftPlan()) : [];
      }),
      mode: computed<WldaMode>(() => {
        if (draft()) return selectedLetter() ? 'edit' : 'create';
        return selectedLetter() ? 'view' : 'empty';
      }),
      isDirty: computed(() => {
        const current = draft();
        return current ? isWldaDraftDirty(current, selectedLetter()) : false;
      }),
    };
  }),

  withMethods((store, wldaService = inject(WldaService), irService = inject(WwellIrService), sap = inject(SapService), s3 = inject(S3Service), authStore = inject(AuthStore), notify = inject(NotificationService), recalls = inject(WwellRecallService)) => {
    const networkId = () => authStore.networkId() ?? '';

    /** Uploads each file under the letter's prefix; resolves to the names that failed (letter stays saved). */
    function uploadFiles(files: readonly File[], prewapSeq: number, ltrId: number): Observable<string[]> {
      if (files.length === 0) return of([]);
      const prefix = wldaS3Prefix(prewapSeq, ltrId);
      return forkJoin(
        files.map(file =>
          s3.store(file, prefix, networkId(), file.name).pipe(
            last(),
            map((): string | null => null),
            catchError(() => of(file.name)),
          ),
        ),
      ).pipe(map(outcomes => outcomes.filter((name): name is string => name !== null)));
    }

    /** Deletes stored objects by key; resolves to the names that failed. */
    function deleteStored(keys: readonly string[], names: ReadonlyMap<string, string>): Observable<string[]> {
      if (keys.length === 0) return of([]);
      return forkJoin(
        keys.map(key =>
          s3.delete(key, networkId()).pipe(
            map((): string | null => null),
            catchError(() => of(names.get(key) ?? key)),
          ),
        ),
      ).pipe(map(outcomes => outcomes.filter((name): name is string => name !== null)));
    }

    function loadStored(letter: WldaLetter, key: string): void {
      s3.search(`${wldaS3Prefix(letter.prewapSeq, letter.ltrId)}/`).subscribe({
        next: res => {
          if (store.selectedKey() !== key) return;
          patchState(store, {
            storedAttachments: res.objects.map(object => ({ key: object.OBJ_KEY, name: object.ORIGINAL_FILENAME, pendingIndex: null })),
          });
        },
        error: () => {
          if (store.selectedKey() === key) notify.error('Could not load the letter attachments');
        },
      });
    }

    /**
     * "Submit for Approval", same three steps as the IR: mint a workflow id, push the workflow to SAP (the
     * letter PDF plus every stored file as `attachment_files`), then stamp the id and "In Progress" on the
     * letter. A refused trigger leaves the letter exactly as it was (Draft).
     */
    function submitToSap(letter: WldaLetter): Observable<WldaLetter> {
      const prefix = `${wldaS3Prefix(letter.prewapSeq, letter.ltrId)}/`;
      return irService.getNextSapWorkflowSeq().pipe(
        switchMap(seq => {
          const submitted: WldaLetter = { ...letter, sapWfId: seq, sapWfStatus: WLDA_SAP_WF_STATUS_IN_PROGRESS };
          return s3.search(prefix).pipe(
            switchMap(res => {
              const objects = res.objects;
              const stored = objects.map(object => ({ key: object.OBJ_KEY, name: object.ORIGINAL_FILENAME, pendingIndex: null }));
              const code = wldaCode(letter.ltrId);
              const letter$ = from(buildWldaPdf(viewOfLetter(submitted, stored, null, [], store.distribution()), { omitWorkflowTable: true })).pipe(
                switchMap(bytes => bytesToBase64(bytes)),
                map((b64): SapAttachmentFile => ({ file_name: `${code}-letter.pdf`, b64 })),
              );
              const files$ = objects.map(object =>
                s3.fetch(object.OBJ_KEY).pipe(
                  map((response): SapAttachmentFile => ({ file_name: object.ORIGINAL_FILENAME, b64: response.content })),
                  catchError((err: unknown) => throwError(() => attachmentReadError(object.ORIGINAL_FILENAME, err))),
                ),
              );
              return forkJoin([letter$, ...files$]);
            }),
            switchMap(attachmentFiles =>
              sap
                .trigger({
                  workflow_title: buildWldaSapWorkflowTitle(wldaCode(letter.ltrId), wldaWellName(letter) || `Plan #${letter.prewapSeq}`, environment.production),
                  initiator_network_id: networkId(),
                  requester_network_id: networkId(),
                  process_id: WLDA_SAP_PROCESS_ID,
                  scenario_id: WLDA_BUSINESS_LINE_APPROVAL[letter.businessLine ?? WLDA_DEFAULT_BUSINESS_LINE].sapScenarioId,
                  workflow_id: String(seq),
                  attachment_files: attachmentFiles,
                  body: [],
                })
                .pipe(catchError((err: unknown) => throwError(() => new Error(sapErrorMessage(err, 'Failed to trigger the SAP approval workflow'))))),
            ),
            tap(() => patchState(store, { sapProgress: WWELL_SAP_PROGRESS.updating })),
            switchMap(() =>
              wldaService
                .updateLetter(letter.prewapSeq, letter.ltrId, { ltrRmks: letter.ltrRmks, sapWfId: seq, sapWfStatus: WLDA_SAP_WF_STATUS_IN_PROGRESS, sapWfAprvDt: letter.sapWfAprvDt, cathodicProtectFlg: letter.cathodicProtectFlg })
                .pipe(catchError((err: unknown) => throwError(() => new Error(errorMessage(err, 'SAP workflow triggered, but failed to record it on the letter'))))),
            ),
            map((): WldaLetter => submitted),
          );
        }),
      );
    }

    function listedLetter(key: string): WldaLetter | undefined {
      return store.letters().find(item => wldaKey(item) === key);
    }

    /** The letter being reset to Draft for editing: a SAP reply arriving meanwhile must not write its old workflow back. */
    let reopeningKey: string | null = null;

    /** How SAP's status is stored on a letter. An approval with every step approved is stored as 'APPROVED'
     *  (get_wlda_letters_prc's current_flg matches it exactly) with the last approval date; anything else is kept as
     *  sent, so an unfinished approval never counts as the current letter. */
    function storedStatusOf(letter: WldaLetter, statusText: string, chain: readonly ApprovalChainStep[]) {
      const isApprovalText = isSapApprovalText(statusText);
      if (isApprovalText && isApprovalChainComplete(chain)) {
        const approvalDates = chain.flatMap(step => (step.status === 'approved' && step.date ? [step.date] : [])).sort();
        return { sapWfStatus: WLDA_SAP_WF_STATUS_APPROVED, sapWfAprvDt: approvalDates.at(-1) ?? letter.sapWfAprvDt };
      }
      // The exact 'APPROVED' is what marks a letter approved in the database.
      const sapWfStatus = statusText === WLDA_SAP_WF_STATUS_APPROVED ? 'Approved' : statusText;
      return { sapWfStatus, sapWfAprvDt: letter.sapWfAprvDt };
    }

    /** A failed write is ignored here: the next click or refresh writes it again. */
    function writeStatus(letter: WldaLetter): Observable<unknown> {
      return wldaService
        .updateLetter(letter.prewapSeq, letter.ltrId, {
          ltrRmks: letter.ltrRmks,
          sapWfId: letter.sapWfId,
          sapWfStatus: letter.sapWfStatus,
          sapWfAprvDt: letter.sapWfAprvDt,
          cathodicProtectFlg: letter.cathodicProtectFlg,
        })
        .pipe(timeout(WWELL_SAP_STATUS_TIMEOUT_MS), catchError(() => of(null)));
    }

    /** Shows SAP's latest status on the letter and returns the write, so the list and the database follow SAP.
     *  `isForced` writes even when the screen already shows it. */
    function syncStatus(letter: WldaLetter, statusText: string, chain: readonly ApprovalChainStep[], isForced = false): Observable<unknown> {
      // LEGACY stays until the user reopens the letter: a SAP reply must not overwrite it.
      if (wldaKey(letter) === reopeningKey || statusOfLetter(letter) === 'legacy') return of(null);
      const text = statusText?.trim();
      // A blank text says nothing new.
      if (!text) return of(null);
      const stored = storedStatusOf(letter, text, chain);
      if (!isForced && letter.sapWfStatus === stored.sapWfStatus && letter.sapWfAprvDt === stored.sapWfAprvDt) return of(null);
      const key = wldaKey(letter);
      patchState(store, { letters: store.letters().map(item => (wldaKey(item) === key ? { ...item, ...stored } : item)) });
      return writeStatus({ ...letter, ...stored });
    }

    function notifyReadFailure(err: unknown): void {
      if (err instanceof TimeoutError) notify.warn(WWELL_SAP_PENDING.status);
      else notify.error(sapErrorMessage(err, 'Failed to load the SAP approval workflow status'));
    }

    /** The refresh button: reads SAP's latest status and saves it; unlike loadApproval it still saves when another
     *  letter is selected. */
    function fetchAndSaveStatus(letter: WldaLetter, progress: WwellSapProgress): void {
      const key = wldaKey(letter);
      if (letter.sapWfId == null) return;
      const finish = () => patchState(store, { sapProgress: null, approvalLoading: false });
      patchState(store, { sapProgress: progress, approvalLoading: true });
      sap
        .getWorkflowStatus(WLDA_SAP_PROCESS_ID, letter.sapWfId)
        .pipe(
          timeout(WWELL_SAP_STATUS_TIMEOUT_MS),
          concatMap(status => {
            const current = listedLetter(key) ?? letter;
            if (current.sapWfId !== letter.sapWfId) return of(null);
            const chain = mapSapWorkflowStatusToApprovalChain(status);
            if (store.selectedKey() === key) patchState(store, { approvalChain: chain });
            return syncStatus(current, status.header.wf_status_text, chain, true);
          }),
        )
        .subscribe({
          complete: finish,
          error: (err: unknown) => {
            notifyReadFailure(err);
            finish();
          },
        });
    }

    /** After a submit: the letter as it should now be shown, with SAP's latest status read and saved. If it can't be
     *  read, "In Progress" (already saved) is kept. */
    function readSubmittedStatus(letter: WldaLetter): Observable<{ letter: WldaLetter; chain: readonly ApprovalChainStep[] }> {
      const unread = { letter, chain: [] as readonly ApprovalChainStep[] };
      if (letter.sapWfId == null) return of(unread);
      return sap.getWorkflowStatus(WLDA_SAP_PROCESS_ID, letter.sapWfId).pipe(
        timeout(WWELL_SAP_STATUS_TIMEOUT_MS),
        concatMap(status => {
          const chain = mapSapWorkflowStatusToApprovalChain(status);
          const text = status.header.wf_status_text?.trim();
          if (!text) return of({ letter, chain });
          const latest: WldaLetter = { ...letter, ...storedStatusOf(letter, text, chain) };
          const write$ = latest.sapWfStatus === letter.sapWfStatus ? of(null) : writeStatus(latest);
          return write$.pipe(map(() => ({ letter: latest, chain })));
        }),
        catchError((err: unknown) => {
          notifyReadFailure(err);
          return of(unread);
        }),
      );
    }

    /** Back to an unsubmitted Draft: workflow id and approval date cleared, status "Draft". Emits the reset letter. */
    function writeDraft(letter: WldaLetter): Observable<WldaLetter> {
      const key = wldaKey(letter);
      const reset = { sapWfId: null, sapWfStatus: WLDA_SAP_WF_STATUS_DRAFT, sapWfAprvDt: null };
      return wldaService.updateLetter(letter.prewapSeq, letter.ltrId, { ltrRmks: letter.ltrRmks, cathodicProtectFlg: letter.cathodicProtectFlg, ...reset }).pipe(
        timeout(WWELL_SAP_STATUS_TIMEOUT_MS),
        map((): WldaLetter => ({ ...(listedLetter(key) ?? letter), ...reset })),
        tap(fresh =>
          patchState(store, {
            letters: store.letters().map(item => (wldaKey(item) === key ? fresh : item)),
            ...(store.selectedKey() === key ? { approvalChain: [], approvalLoading: false } : {}),
          }),
        ),
      );
    }

    /** Used when the user reopens a closed workflow for editing. A failed write leaves the letter locked. */
    function resetToDraft(letter: WldaLetter): void {
      patchState(store, { sapProgress: WWELL_SAP_PROGRESS.reopening });
      reopeningKey = wldaKey(letter);
      writeDraft(letter).pipe(finalize(() => (reopeningKey = null))).subscribe({
        next: fresh => {
          const isOpen = store.selectedKey() === wldaKey(letter);
          patchState(store, { sapProgress: null, ...(isOpen ? { draft: draftOfLetter(fresh) } : {}) });
          notify.info(`${wldaCode(letter.ltrId)} reopened as Draft.`);
        },
        error: (err: unknown) => {
          patchState(store, { sapProgress: null });
          if (err instanceof TimeoutError) notify.warn(WWELL_SAP_PENDING.save);
          else notify.error(errorMessage(err, 'Failed to reopen the letter for editing'));
        },
      });
    }

    /** The recall runs in the background and only this letter is locked, so the user may move on. Every status SAP
     *  reports meanwhile is shown and saved like any other status read. */
    function requestRecall(letter: WldaLetter, wfId: number): void {
      const key = wldaKey(letter);
      patchState(store, { recallRequestingKeys: [...store.recallRequestingKeys(), key] });
      recalls
        .recall(WLDA_SAP_PROCESS_ID, wfId, wldaCode(letter.ltrId))
        .pipe(
          concatMap(status => {
            const current = listedLetter(key);
            if (!current || current.sapWfId !== wfId) return of(null);
            const chain = mapSapWorkflowStatusToApprovalChain(status);
            if (store.selectedKey() === key) patchState(store, { approvalChain: chain });
            return syncStatus(current, status.header.wf_status_text, chain);
          }),
          finalize(() => patchState(store, { recallRequestingKeys: store.recallRequestingKeys().filter(item => item !== key) })),
        )
        .subscribe();
    }

    /** True while a letter's recall is running: nothing else may change it. */
    function isRecallLocked(letter: WldaLetter): boolean {
      return store.recallRequestingKeys().includes(wldaKey(letter));
    }

    /** Reads the letter's real approval chain and status from SAP; a never-submitted letter has nothing to ask about. */
    function loadApproval(letter: WldaLetter): void {
      const key = wldaKey(letter);
      if (letter.sapWfId == null) {
        patchState(store, { approvalChain: [], approvalLoading: false });
        return;
      }
      patchState(store, { approvalLoading: true });
      sap.getWorkflowStatus(WLDA_SAP_PROCESS_ID, letter.sapWfId).pipe(timeout(WWELL_SAP_STATUS_TIMEOUT_MS)).subscribe({
        next: status => {
          if (store.selectedKey() !== key) return;
          // Reset or resubmitted while this read was in flight: saving it would restore the old workflow.
          const current = listedLetter(key);
          if (!current || current.sapWfId !== letter.sapWfId) {
            patchState(store, { approvalLoading: false });
            return;
          }
          const chain = mapSapWorkflowStatusToApprovalChain(status);
          patchState(store, { approvalChain: chain });
          syncStatus(current, status.header.wf_status_text, chain).subscribe({
            complete: () => {
              if (store.selectedKey() === key) patchState(store, { approvalLoading: false });
            },
          });
        },
        error: (err: unknown) => {
          if (store.selectedKey() !== key) return;
          patchState(store, { approvalLoading: false });
          notifyReadFailure(err);
        },
      });
    }

    /** Reads the saved letter back and submits it; resolves to the submitted letter or the failure text (never errors). */
    function submitSaved(prewapSeq: number, ltrId: number): Observable<WldaLetter | string> {
      return wldaService.getLetter(prewapSeq, ltrId).pipe(
        switchMap(letter => submitToSap(letter)),
        catchError((err: unknown) => of(errorMessage(err, 'Something went wrong. Please try again.'))),
      );
    }

    /** Re-reads one letter (single-letter GET) and its files, e.g. after a save. `reopenEdit` re-bases the open draft on
     *  the fresh row. `readsApproval` is off right after a submit, which has just read SAP's status. */
    function refreshLetter(prewapSeq: number, ltrId: number, { reopenEdit = false, readsApproval = true } = {}): void {
      const key = wldaKey({ prewapSeq, ltrId });
      wldaService.getLetter(prewapSeq, ltrId).subscribe({
        next: row => {
          const isOpen = store.selectedKey() === key;
          const shown = listedLetter(key);
          // The status just read stays on screen, even if saving it failed.
          const fresh =
            !readsApproval && shown && shown.sapWfId === row.sapWfId ? { ...row, sapWfStatus: shown.sapWfStatus, sapWfAprvDt: shown.sapWfAprvDt } : row;
          patchState(store, {
            letters: store.letters().map(item => (wldaKey(item) === key ? fresh : item)),
            // A letter that turns out to be locked (just submitted, here or elsewhere) drops out of the editor.
            ...(isOpen && isWldaLocked(fresh) ? { draft: null } : isOpen && reopenEdit ? { draft: draftOfLetter(fresh) } : {}),
          });
          loadStored(fresh, key);
          if (readsApproval && store.selectedKey() === key) loadApproval(fresh);
        },
        error: (err: unknown) => notify.error(errorMessage(err, 'Failed to refresh the WLDA letter')),
      });
    }

    return {
      /** Uploads one file straight to the opened letter's S3 folder (edit mode) and lists it on success. */
      uploadLetterFile(file: File): void {
        const letter = store.selectedLetter();
        if (!letter || store.uploadingFile()) return;
        patchState(store, { uploadingFile: true, uploadPercent: null, uploadError: null });
        s3.store(file, wldaS3Prefix(letter.prewapSeq, letter.ltrId), networkId(), file.name).subscribe({
          next: ({ percent, response }) => {
            if (!response) {
              patchState(store, { uploadPercent: percent });
              return;
            }
            patchState(store, {
              uploadingFile: false,
              uploadPercent: null,
              storedAttachments: [...store.storedAttachments(), { key: response.key, name: file.name, pendingIndex: null }],
            });
            notify.info(`${file.name} uploaded.`);
          },
          error: (err: unknown) =>
            patchState(store, { uploadingFile: false, uploadPercent: null, uploadError: errorMessage(err, `Failed to upload ${file.name}`) }),
        });
      },

      /** Clears a previous upload failure before the next file's dialog opens. */
      resetUpload(): void {
        patchState(store, { uploadError: null, uploadPercent: null });
      },

      loadAll(): void {
        // The first visit asks twice: when the store is created and when the page opens.
        if (store.loading()) return;
        patchState(store, { loading: true, loadError: null });
        // The letters are usable without the list, so a failed lookup only warns and leaves the placeholder.
        const distribution$ = irService.getDropdownMenus().pipe(
          map(menus => menus[WLDA_DISTRIBUTION_MENU] ?? []),
          catchError(() => {
            notify.warn('Could not load the distribution list; letters will show a placeholder.');
            return of<string[]>([]);
          }),
        );
        forkJoin({ prewaps: wldaService.getPrewaps(), letters: wldaService.getLetters(), distribution: distribution$ }).subscribe({
          next: ({ prewaps, letters, distribution }) => {
            patchState(store, { prewaps, letters, distribution, loading: false });
          },
          error: (err: unknown) => patchState(store, { loading: false, loadError: errorMessage(err, 'Failed to load WLDA letters') }),
        });
      },

      /** Re-reads the wells the "Link to Water Well" dropdown offers. */
      loadPrewaps(): void {
        wldaService.getPrewaps().subscribe({
          next: prewaps => patchState(store, { prewaps }),
          error: (err: unknown) => notify.error(errorMessage(err, 'Failed to refresh the water well list')),
        });
      },

      startDraft(): void {
        patchState(store, { draft: WLDA_EMPTY_DRAFT, selectedKey: null, storedAttachments: [] });
        this.loadPrewaps();
      },

      /** Switches the opened letter from view to edit. */
      startEdit(): void {
        const letter = store.selectedLetter();
        if (letter && !isWldaLocked(letter)) patchState(store, { draft: draftOfLetter(letter) });
      },

      patchDraft(patch: Partial<WldaDraft>): void {
        const current = store.draft();
        if (!current) return;
        let next: WldaDraft = { ...current, ...patch };
        // Typing a different Field / Well Number un-links the chosen well; the typed values decide again.
        if (!store.selectedLetter() && ('field' in patch || 'wellNumber' in patch)) next = { ...next, prewapSeq: null };
        // Creating: once Field + Well Number land on a plan, fill the details it already knows (blank fields only).
        if (!store.selectedLetter() && ('field' in patch || 'wellNumber' in patch)) {
          const before = findPlanForWell(store.prewaps(), current.field, current.wellNumber);
          const plan = findPlanForWell(store.prewaps(), next.field, next.wellNumber);
          if (plan && plan !== before) next = fillFromPlan(next, plan);
        }
        patchState(store, { draft: next });
      },

      /** "Link to Water Well": pick a pre-well plan and populate the form from it (null clears the link). */
      linkWell(prewapSeq: number | null): void {
        const current = store.draft();
        if (!current || store.selectedLetter()) return;
        const plan = store.prewaps().find(item => item.prewapSeq === prewapSeq);
        patchState(store, { draft: plan ? fillFromPlan(current, plan, true) : { ...current, prewapSeq: null } });
      },

      /** Drops the draft: a create goes back to nothing open, an edit back to viewing the saved letter. */
      discardDraft(): void {
        patchState(store, { draft: null });
      },

      /** Opens a saved letter: the listed row at once, then a fresh single-letter GET and its S3 files. */
      select(key: string | null): void {
        patchState(store, { selectedKey: key, storedAttachments: [], draft: null, approvalChain: [], approvalLoading: false });
        const letter = store.letters().find(item => wldaKey(item) === key);
        if (letter && key) refreshLetter(letter.prewapSeq, letter.ltrId);
      },

      /** Saves the letter first (it owns the LTR_ID the S3 prefix needs), then uploads each file. */
      createLetter(): void {
        const draft = store.draft();
        const plan = store.draftPlan();
        if (store.mode() !== 'create' || !draft || !plan || store.saving() || validateWldaDraft(draft, 'create', plan).length > 0) return;
        patchState(store, { saving: true });

        wldaService
          .createLetter(plan.prewapSeq, toWldaCreatePayload(draft))
          .pipe(
            switchMap(result =>
              uploadFiles(draft.files, result.prewapSeq, result.ltrId).pipe(map(failed => ({ result, failed }))),
            ),
          )
          .subscribe({
            next: ({ result, failed }) => {
              wldaService.rememberBusinessLine(result, draft.businessLine);
              // The draft stays up (now keyed to the saved letter) until the fresh row lands, so the page stays in the editor.
              patchState(store, { saving: false, selectedKey: wldaKey(result), storedAttachments: [], draft: { ...draft, prewapSeq: result.prewapSeq, files: [], removedKeys: [] } });
              notify.info(`${wldaCode(result.ltrId)} saved as Draft.`);
              if (failed.length > 0) notify.error(`Letter saved, but these files did not upload: ${failed.join(', ')}`);
              wldaService.getLetters().subscribe({
                next: letters => {
                  patchState(store, { letters });
                  refreshLetter(result.prewapSeq, result.ltrId, { reopenEdit: true });
                },
                // Saved, but the list could not reload: fall back to viewing so a second Create can't duplicate it.
                error: () => patchState(store, { draft: null }),
              });
            },
            error: (err: unknown) => {
              patchState(store, { saving: false });
              notify.error(errorMessage(err, 'Failed to save the WLDA letter'));
            },
          });
      },

      /** Saves remarks (coordinates are not updatable), removes dropped files from S3, uploads new ones. */
      updateLetter(): void {
        const draft = store.draft();
        const letter = store.selectedLetter();
        if (store.mode() !== 'edit' || !draft || !letter || store.saving() || validateWldaDraft(draft, 'edit').length > 0) return;
        patchState(store, { saving: true });
        const names = new Map(store.storedAttachments().map(file => [file.key ?? '', file.name]));

        wldaService
          .updateLetter(letter.prewapSeq, letter.ltrId, toWldaUpdatePayload(draft, letter))
          .pipe(
            switchMap(() =>
              forkJoin({
                removeFailed: deleteStored(draft.removedKeys, names),
                uploadFailed: uploadFiles(draft.files, letter.prewapSeq, letter.ltrId),
              }),
            ),
          )
          .subscribe({
            next: ({ removeFailed, uploadFailed }) => {
              wldaService.rememberBusinessLine(letter, draft.businessLine);
              patchState(store, { saving: false, draft: { ...draft, files: [], removedKeys: [] } });
              notify.info(`${wldaCode(letter.ltrId)} updated.`);
              if (removeFailed.length > 0) notify.error(`Could not remove: ${removeFailed.join(', ')}`);
              if (uploadFailed.length > 0) notify.error(`Letter saved, but these files did not upload: ${uploadFailed.join(', ')}`);
              refreshLetter(letter.prewapSeq, letter.ltrId, { reopenEdit: true });
            },
            error: (err: unknown) => {
              patchState(store, { saving: false });
              notify.error(errorMessage(err, 'Failed to update the WLDA letter'));
            },
          });
      },

      /** Submits an already-saved Draft (or a rejected/recalled letter) for approval. */
      submitLetter(): void {
        const letter = store.selectedLetter();
        if (!letter || store.saving() || store.isDirty() || store.sapProgress() !== null || isRecallLocked(letter)) return;
        patchState(store, { saving: true, sapProgress: WWELL_SAP_PROGRESS.submitting });
        const finish = (readsApproval: boolean) => {
          patchState(store, { saving: false, sapProgress: null });
          refreshLetter(letter.prewapSeq, letter.ltrId, { reopenEdit: store.mode() === 'edit', readsApproval });
        };
        submitSaved(letter.prewapSeq, letter.ltrId).subscribe(result => {
          if (typeof result === 'string') {
            notify.error(`Submitting ${wldaCode(letter.ltrId)} for approval failed: ${result}`);
            finish(true);
            return;
          }
          // Shown as submitted only now, so the Submit button keeps its loader until SAP's latest status is saved.
          readSubmittedStatus(result).subscribe(({ letter: latest, chain }) => {
            const key = wldaKey(latest);
            patchState(store, {
              letters: store.letters().map(item => (wldaKey(item) === key ? latest : item)),
              ...(store.selectedKey() === key ? { approvalChain: chain } : {}),
            });
            notify.info(`${wldaCode(letter.ltrId)} submitted for approval.`);
            finish(false);
          });
        });
      },

      /** Reads SAP's latest status and chain, shows and saves them, and returns the letter with them applied: what a
       *  download must print. If SAP can't be reached the download still works, with what is already loaded. */
      async syncApprovalStatus(letter: WldaLetter): Promise<{ letter: WldaLetter; chain: readonly ApprovalChainStep[] }> {
        const key = wldaKey(letter);
        const unread = { letter, chain: store.selectedKey() === key ? store.approvalChain() : [] };
        if (letter.sapWfId == null) return unread;
        try {
          const status = await firstValueFrom(
            sap.getWorkflowStatus(WLDA_SAP_PROCESS_ID, letter.sapWfId).pipe(timeout(WWELL_SAP_STATUS_TIMEOUT_MS)),
          );
          const current = listedLetter(key) ?? letter;
          // Reset or resubmitted meanwhile: this reply belongs to the old workflow.
          if (current.sapWfId !== letter.sapWfId) return unread;
          const chain = mapSapWorkflowStatusToApprovalChain(status);
          if (store.selectedKey() === key) patchState(store, { approvalChain: chain });
          await lastValueFrom(syncStatus(current, status.header.wf_status_text, chain), { defaultValue: null });
          return { letter: listedLetter(key) ?? current, chain };
        } catch {
          return unread;
        }
      },

      /** The approval card's refresh button: re-reads the chain from SAP. */
      refreshApproval(): void {
        const letter = store.selectedLetter();
        if (letter && store.sapProgress() === null) fetchAndSaveStatus(letter, WWELL_SAP_PROGRESS.refreshing);
      },

      /** Recall runs in the background. */
      recallLetter(): void {
        const letter = store.selectedLetter();
        if (!letter || letter.sapWfId == null || store.sapProgress() !== null || store.selectedRecallBusy()) return;
        requestRecall(letter, letter.sapWfId);
      },

      /** Reopens a letter whose workflow is already closed (approved, rejected, cancelled or recalled) for editing.
       *  A live workflow must go through recallLetter instead, or it would stay pending in SAP. */
      reopenLetter(): void {
        const letter = store.selectedLetter();
        if (!letter || !isWldaLocked(letter) || store.sapProgress() !== null || isRecallLocked(letter)) return;
        resetToDraft(letter);
      },

      /** Deletes the letter, then its S3 files best-effort (the row is already gone, so a failure only leaves orphans).
       *  The files are listed first: a letter deleted from the grid was never opened, so they aren't loaded. */
      deleteLetter(key: string | null = store.selectedKey()): void {
        const letter = key === null ? undefined : listedLetter(key);
        if (!letter || store.deleting() || isRecallLocked(letter) || hasLiveWldaWorkflow(letter)) return;
        patchState(store, { deleting: true });
        let isUnlisted = false;

        s3.search(`${wldaS3Prefix(letter.prewapSeq, letter.ltrId)}/`)
          .pipe(
            map(res => res.objects.map(object => object.OBJ_KEY)),
            catchError(() => {
              isUnlisted = true;
              return of<string[]>([]);
            }),
            switchMap(keys => wldaService.deleteLetter(letter.prewapSeq, letter.ltrId).pipe(switchMap(() => deleteStored(keys, new Map())))),
          )
          .subscribe({
            next: orphaned => {
              patchState(store, {
                deleting: false,
                letters: store.letters().filter(item => wldaKey(item) !== key),
                ...(store.selectedKey() === key ? { draft: null, selectedKey: null, storedAttachments: [] } : {}),
              });
              notify.info(`${wldaCode(letter.ltrId)} deleted.`);
              if (isUnlisted || orphaned.length > 0) notify.error('Letter deleted, but its stored files could not all be removed.');
            },
            error: (err: unknown) => {
              patchState(store, { deleting: false });
              notify.error(errorMessage(err, 'Failed to delete the WLDA letter'));
            },
          });
      },
    };
  }),

  withHooks({ onInit: store => store.loadAll() }),
);
