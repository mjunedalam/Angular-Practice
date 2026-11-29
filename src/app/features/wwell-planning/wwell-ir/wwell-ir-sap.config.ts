/** SAP AAE trigger identifiers for the IR "Submit for Review" workflow — fixed for this process,
 *  not derived from IR data. See SapService.trigger and WwellIrStore.submitIrForReview. */
export const WWELL_IR_SAP_PROCESS_ID = '1406';
export const WWELL_IR_SAP_SCENARIO_ID = 'IRA';

/** Written to exad_gwd_ir_header.sap_wf_status (update_ir_sap_wf_prc, docs/ir/update_ir_sap_wf_prc.sql)
 *  the moment SAP has accepted the workflow — a refused trigger leaves the header untouched, so
 *  there is deliberately no FAILED counterpart to this. Saved together with the new workflow id, then replaced by
 *  SAP's real status, which is read right after. */
export const WWELL_IR_SAP_WF_STATUS_IN_PROGRESS = 'In Progress';

/** Stamped on exad_gwd_ir_header.sap_wf_status when an IR is first created (no workflow id yet); replaced by the
 *  placeholder above on Submit for Review and by SAP's own text from then on. */
export const WWELL_IR_SAP_WF_STATUS_DRAFT = 'Draft';

/** The well's full name for letters, SAP and email (e.g. SHYB_1031(SHAYBAH)), else the short wellName. */
export function irWellFullName(ir: { readonly requestReference: { readonly wellName: string; readonly wellFullName?: string | null } }): string {
  return ir.requestReference.wellFullName?.trim() || ir.requestReference.wellName;
}

/** The SAP workflow title: `[IR-11018] Integrated Requirement for AMYL_801` in production, and
 *  `[TEST-IR-11018] Integrated Requirement for AMYL_801` on every other (dev/test) build. */
export function buildSapWorkflowTitle(irCode: string, wellName: string, isProduction: boolean): string {
  return `[${isProduction ? '' : 'TEST-'}${irCode}] Integrated Requirement for ${wellName}`;
}
