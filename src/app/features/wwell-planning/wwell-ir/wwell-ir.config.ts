import { IntegratedRequirement, IntegratedRequirementStatus } from '@models/wwell-planning/integrated-requirement.model';
import { WWELL_STATUS_COLORS, WwellStatusMeta, wwellStatusMeta } from '../shared/wwell-status.config';

/** SAP text that means the workflow was actively killed rather than merely progressing — matched
 *  case-insensitively, the same way wwell-ir-approval.mapper.ts's stepStatus() reads a single
 *  step's own `response`. SAP's exact wording for these isn't part of our contract (the /display
 *  response only documents `wf_status_text` as free text), so this matches on the words themselves
 *  rather than a fixed value list. */
// A "Recall Pending" is excluded: that workflow is still open.
const SAP_TERMINATED_STATUS_TEXT = /reject|cancel|recall(?!\s*pending)/i;
const SAP_APPROVED_STATUS_TEXT = /approve/i;
const SAP_RECALLED_STATUS_TEXT = /recall(?!\s*pending)/i;

/** A record carried over with SAP_WF_STATUS "LEGACY": shown as Legacy, with no live SAP workflow behind it. */
export function isIrLegacy(sapWfStatusText: string | null): boolean {
  return sapWfStatusText !== null && /^\s*legacy\s*$/i.test(sapWfStatusText);
}

const IR_LEGACY_STATUS_META = wwellStatusMeta('Legacy', WWELL_STATUS_COLORS.slate);

/** Every status renders the same view+inline-edit surface (`WwellIrEditorComponent`) now — this
 *  list instead gates the one status-transition action that still needs a distinct status ("Submit
 *  for Review" only makes sense while the record hasn't already been submitted). */
export const WWELL_IR_SUBMITTABLE_STATUSES: readonly IntegratedRequirementStatus[] = ['draft', 'in-progress'];

export const WWELL_IR_STATUS_META: Record<IntegratedRequirementStatus, WwellStatusMeta> = {
  draft: wwellStatusMeta('Draft', WWELL_STATUS_COLORS.amber),
  'in-progress': wwellStatusMeta('In Progress', WWELL_STATUS_COLORS.blue),
  'submit-for-review': { label: 'Submit for Review', bg: 'var(--wp-accent-fill)', color: 'var(--wp-on-accent)', dot: 'var(--wp-on-accent)' },
  'in-review': wwellStatusMeta('In Review', WWELL_STATUS_COLORS.purple),
  approved: wwellStatusMeta('Approved', WWELL_STATUS_COLORS.green),
};

/** True once a record's status badge has something real to show: `status === 'approved'` (a real
 *  fact off publish_flg) or a fetched `sapWfStatusText` (SAP's own current text, or the local
 *  "in progress" placeholder submitIrForReview writes — see WwellIrStore.loadIrApprovalTimeline /
 *  WWELL_IR_SAP_WF_STATUS_IN_PROGRESS). Everything else is the list endpoint's blind "in-progress"
 *  default (no sap_wf_id column to tell a genuine draft from an already-submitted record apart —
 *  see wwell-ir-summary.mapper.ts) and must not be shown as though it were real. Shared by the
 *  list badge, the detail header badge (editor + view), and nowhere else — so all three agree. */
export function hasKnownIrStatus(ir: IntegratedRequirement): boolean {
  return ir.status === 'approved' || ir.sapWfStatusText !== null;
}

/** The status badge's actual colour+label — same fallback rule as the label alone used to follow
 *  (`ir.sapWfStatusText ?? statusMeta[ir.status].label`), but the colour now follows the SAP text
 *  too instead of always trailing `ir.status`. `IntegratedRequirementStatus` has no slot for SAP's
 *  own terminal states (Rejected/Cancelled/Recalled all just leave `ir.status` at whatever it was
 *  pre-submission — see WwellIrStore.loadIrApprovalTimeline), so without this a rejected/cancelled/
 *  recalled record kept showing its old "In Review"/"Submit for Review" colour with only the label
 *  text changing underneath it. Recognised SAP text is shown red (terminated) or green (approved);
 *  anything else keeps riding on `ir.status`'s own colour, only the label swaps, same as before. */
export function irBadgeMeta(ir: IntegratedRequirement): WwellStatusMeta {
  const text = ir.sapWfStatusText;
  const fallback = WWELL_IR_STATUS_META[ir.status];
  if (!text) return fallback;
  if (isIrLegacy(text)) return IR_LEGACY_STATUS_META;
  if (/^draft$/i.test(text.trim())) return WWELL_IR_STATUS_META.draft;
  if (SAP_TERMINATED_STATUS_TEXT.test(text)) return wwellStatusMeta(text, WWELL_STATUS_COLORS.red);
  if (SAP_APPROVED_STATUS_TEXT.test(text) && isChainComplete(ir)) return wwellStatusMeta(text, WWELL_STATUS_COLORS.green);
  if (SAP_APPROVED_STATUS_TEXT.test(text)) return wwellStatusMeta(text, WWELL_STATUS_COLORS.amber);
  return { ...fallback, label: text };
}

/** True once SAP's own text says the workflow is done moving — rejected, cancelled, recalled, or
 *  approved — same two patterns irBadgeMeta colours red/green. Gates the editor's "Recall" button
 *  (WwellIrEditorComponent.canRecallIr): a workflow already at a terminal SAP state has nothing left
 *  to recall, same as a real SAP recall would refuse it. */
export function isSapWorkflowTerminal(sapWfStatusText: string | null): boolean {
  if (sapWfStatusText === null) return false;
  return isIrLegacy(sapWfStatusText) || SAP_TERMINATED_STATUS_TEXT.test(sapWfStatusText) || SAP_APPROVED_STATUS_TEXT.test(sapWfStatusText);
}

/** A submitted, approved or legacy IR is read-only: editing it first resets it to Draft, with the user's consent, and it must
 *  then be routed for approval again. */
export function isIrLockedForEdit(ir: IntegratedRequirement): boolean {
  return ir.sapWfId != null || ir.status === 'approved' || isIrLegacy(ir.sapWfStatusText);
}

/** True only for the recalled subset of `isSapWorkflowTerminal` — unlike Approved/Rejected/Cancelled,
 *  a recall was the user's own action, so the record isn't done: `WwellIrEditorComponent` brings
 *  "Submit for Review" back for it (`canSubmitForReview`), letting them resubmit fresh under a new
 *  SAP workflow id. Deliberately its own predicate rather than reusing `isSapWorkflowTerminal` — the
 *  other three terminal outcomes stay terminal, with no way back from the editor. */
export function isSapWorkflowRecalled(sapWfStatusText: string | null): boolean {
  return sapWfStatusText !== null && SAP_RECALLED_STATUS_TEXT.test(sapWfStatusText);
}

/** A workflow SAP closed without approving — rejected, cancelled or recalled — leaves the record open for a
 *  fresh Submit for Review (a new SAP workflow id is minted, and the letter then prints the new workflow
 *  only). Approved stays final. Gates `WwellIrEditorComponent.canSubmitForReview`. */
export function isSapWorkflowResubmittable(sapWfStatusText: string | null): boolean {
  return sapWfStatusText !== null && SAP_TERMINATED_STATUS_TEXT.test(sapWfStatusText);
}

/** Classifies the live SAP status text into the IR letter PDF's three stamp states — the exact
 *  same two patterns `irBadgeMeta` uses to colour the badge red/green, reused here so this is the
 *  one place that decision gets made. Sent directly to agwa-planning (see
 *  `WwellIrService.downloadLetterPdf`'s `stampStatus` param / `LetterPdfRequest.stampStatus`) so
 *  the backend just stamps whatever it's told rather than keeping its own copy of this
 *  classification. `null` when the IR was never submitted (no SAP text at all) — the backend
 *  skips the stamp image entirely in that case instead of defaulting to "Pending". */
export function resolveLetterStampStatus(ir: IntegratedRequirement): 'APPROVED' | 'REJECTED' | 'PENDING' | null {
  const text = ir.sapWfStatusText;
  if (!text || isIrLegacy(text)) return null;
  if (SAP_TERMINATED_STATUS_TEXT.test(text)) return 'REJECTED';
  if (SAP_APPROVED_STATUS_TEXT.test(text)) return isChainComplete(ir) ? 'APPROVED' : 'PENDING';
  return 'PENDING';
}

/** True when every step of a non-empty chain is approved (an empty chain = not loaded, don't block). */
function isChainComplete(ir: IntegratedRequirement): boolean {
  return ir.chain.every(step => step.status === 'approved');
}

/** SAP says Approved and no chain step is still pending / in progress. */
export function isIrFullyApproved(ir: IntegratedRequirement): boolean {
  return SAP_APPROVED_STATUS_TEXT.test(ir.sapWfStatusText ?? '') && ir.chain.length > 0 && isChainComplete(ir);
}

/** Every field the IR form schema marks `required` (wwell-ir-form.schema.ts), outside the
 *  repeatable rows — Casing/Formation Tops/Offset Wells only validate a row once one exists, so
 *  there's no top-level requirement that those sections hold any rows at all. Gates "Submit for
 *  Review": checked against the already-saved `ir` itself, not a live, possibly-still-open form,
 *  because submitting sends exactly this record (WwellIrEditorComponent.submitForReview calls
 *  `store.submitIrForReview(this.ir())`) — an in-progress edit elsewhere doesn't change whether
 *  the saved record is actually ready. The one attachment checked is the Location Map: it must be
 *  uploaded before the record can go for review (Initiation Request is not part of this gate). */
export function wwellIrHasRequiredSubmitFields(ir: IntegratedRequirement): boolean {
  return (
    !!ir.requestReference.linkedRequestId &&
    !!ir.requestReference.letterNumber?.trim() &&
    !!ir.requestReference.wellName.trim() &&
    (!!ir.programDetails.completionType.trim() || !!ir.programDetails.completion.trim()) &&
    !!ir.contacts.geologistPrimary.trim() &&
    !!ir.hydrogeology.aquifer.trim() &&
    !!ir.testProgram.testType &&
    ir.attachments.some(attachment => attachment.slot === 'location-map')
  );
}

/** The live SAP workflow as printed on the downloaded letter's "SAP Approval Workflow" section. */
export interface WwellIrLetterWorkflow {
  readonly workflowId: string | null;
  readonly workflowStatusText: string | null;
  readonly workflowSteps: readonly { readonly role: string; readonly name: string; readonly status: string; readonly date: string | null }[];
}

/** Sends exactly what the editor/view already show for the record (the chain and status text are
 *  refreshed from SAP on selection), so the letter matches the screen. `null` when the IR was never
 *  submitted — there is no workflow to print yet. */
export function resolveLetterWorkflow(ir: IntegratedRequirement): WwellIrLetterWorkflow | null {
  if (ir.sapWfId == null) return null;
  return {
    workflowId: String(ir.sapWfId),
    workflowStatusText: ir.sapWfStatusText,
    workflowSteps: ir.chain.map(({ role, name, status, date }) => ({ role, name, status, date })),
  };
}

/** The list's mutually exclusive status filters: a record shows in exactly one, never in several. */
export type WwellIrListBucket = 'draft' | 'in-progress' | 'rejected' | 'recalled' | 'approved' | 'legacy';

export const WWELL_IR_LIST_BUCKETS: readonly WwellIrListBucket[] = ['draft', 'in-progress', 'rejected', 'recalled', 'approved', 'legacy'];

export const WWELL_IR_LIST_BUCKET_LABEL: Record<WwellIrListBucket, string> = {
  draft: 'Draft',
  // Non-breaking hyphen: the narrow chip wraps only before "(SAP)".
  'in-progress': 'In\u2011Process (SAP)',
  rejected: 'Rejected',
  recalled: 'Recalled',
  approved: 'Approved',
  legacy: 'Legacy',
};

/** Which filter a record belongs to, from SAP's status on exad_gwd_ir_header alone (publish_flg is deliberately
 *  ignored): LEGACY → Legacy; recalled → Recalled; rejected / cancelled → Rejected; approved → Approved; Draft, or
 *  never submitted (no status and no workflow id) → Draft; anything else, including "Recall Pending" → In-Process. */
export function irListBucket(ir: IntegratedRequirement): WwellIrListBucket {
  const text = ir.sapWfStatusText;
  if (isIrLegacy(text)) return 'legacy';
  if (isSapWorkflowRecalled(text)) return 'recalled';
  if (isSapWorkflowResubmittable(text)) return 'rejected';
  if (text !== null && SAP_APPROVED_STATUS_TEXT.test(text)) return 'approved';
  const isNeverSubmitted = text === null ? ir.sapWfId == null : /^\s*draft\s*$/i.test(text);
  return isNeverSubmitted ? 'draft' : 'in-progress';
}
