import { WldaBusinessLine, WldaStatus } from '@models/wwell-planning/wlda.model';
import { WWELL_IR_SAP_PROCESS_ID } from '../wwell-ir/wwell-ir-sap.config';
import { WWELL_STATUS_COLORS, WwellStatusMeta, wwellStatusMeta } from '../shared/wwell-status.config';

export const WLDA_WELL_TYPES: readonly string[] = [
  'Drilling Water Supply',
  'Facility Water Supply',
  'Production',
  'Observation',
  'Monitoring',
  'Injection',
];

/** The BI toggle's options, in display order. */
export const WLDA_BUSINESS_LINES: readonly WldaBusinessLine[] = ['BI 60', 'BI 58'];
export const WLDA_DEFAULT_BUSINESS_LINE: WldaBusinessLine = 'BI 60';

/** What the BI choice decides: the SAP scenario the letter is submitted under and the manager who initiates it. */
export const WLDA_BUSINESS_LINE_APPROVAL: Record<WldaBusinessLine, { readonly sapScenarioId: string; readonly initiatorDivision: string }> = {
  'BI 58': { sapScenarioId: 'WW58', initiatorDivision: 'Groundwater Div' },
  'BI 60': { sapScenarioId: 'WW60', initiatorDivision: 'SA Oil Drilling Engineering Div.' },
};

export const WLDA_DIVISION = 'Groundwater Division';
export const WLDA_LETTER_TITLE = 'Well Location & Drilling Approval';

export const WLDA_STATUS_META: Record<WldaStatus, WwellStatusMeta> = {
  draft: wwellStatusMeta('Draft', WWELL_STATUS_COLORS.amber),
  submitted: wwellStatusMeta('In Progress', WWELL_STATUS_COLORS.blue),
  approved: wwellStatusMeta('Approved', WWELL_STATUS_COLORS.green),
  rejected: wwellStatusMeta('Rejected', WWELL_STATUS_COLORS.red),
  legacy: wwellStatusMeta('Legacy', WWELL_STATUS_COLORS.slate),
};

export const WLDA_FORM_TITLE = 'WELL LOCATION & DRILLING APPROVAL';
export const WLDA_FORM_NUMBER = 'Aramco Form 6208(9/93)';
export const WLDA_TO_LINE =
  'Director, Exploration & Oil Drilling Engineering Department R-R-32-1, Floor 1, D Wing, Dhahran Heights Portable (Bldg. 9171) Dhahran';

/** `LKUP_NAME` in the dropdown lookup table that holds the letter's distribution list, one row per recipient. */
export const WLDA_DISTRIBUTION_MENU = 'wlda_distribution_menu';

/** Shown while the SAP workflow chain is empty, or when the distribution lookup holds no recipients. */
export const WLDA_WORKFLOW_PLACEHOLDER = 'SAP approval workflow steps will appear here.';
export const WLDA_DISTRIBUTION_PLACEHOLDER = 'Distribution list to be provided.';
export const WLDA_WORKFLOW_COLUMNS: readonly string[] = ['Name', 'Title', 'Status', 'Approved Date'];

/** SAP AAE trigger identifiers for the WLDA "Submit for Approval" workflow — the same process as the IR; the scenario follows the BI choice. */
export const WLDA_SAP_PROCESS_ID = WWELL_IR_SAP_PROCESS_ID;

/** Written to exad_agwa_wlda_ltr.sap_wf_status: Draft when the letter is first inserted, In Progress once SAP accepted the workflow. */
export const WLDA_SAP_WF_STATUS_DRAFT = 'Draft';
export const WLDA_SAP_WF_STATUS_IN_PROGRESS = 'In Progress';
export const WLDA_SAP_WF_STATUS_APPROVED = 'APPROVED';

/** The SAP workflow title: `[WLDA-11] WLDA for SHYB-1031`, prefixed `TEST-` on every non-production build. */
export function buildWldaSapWorkflowTitle(code: string, wellName: string, isProduction: boolean): string {
  return `[${isProduction ? '' : 'TEST-'}${code}] WLDA for ${wellName}`;
}
