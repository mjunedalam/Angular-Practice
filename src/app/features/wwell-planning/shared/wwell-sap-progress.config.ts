/** The screen loader's message while a blocking SAP workflow action runs (IR and WLDA). A message names what the user
 *  asked for, not the request in flight; `updating` is the last phase, once SAP has done its part. Recall is not here:
 *  it runs in the background. */
export const WWELL_SAP_PROGRESS = {
  submitting: 'Submitting…',
  reopening: 'Reopening…',
  refreshing: 'Refreshing status…',
  updating: 'Updating status…',
} as const;

export type WwellSapProgress = (typeof WWELL_SAP_PROGRESS)[keyof typeof WWELL_SAP_PROGRESS];

/** Shown as warnings when the app stops waiting: the work may still finish, so it is not reported as a failure. */
export const WWELL_SAP_PENDING = {
  status: 'SAP is taking longer than usual to return the status. Refresh it in a few minutes.',
  save: 'Saving the status is taking longer than usual. Reload the page in a few minutes to check it.',
} as const;

/** How long one status read or status write may take before the app stops waiting. */
export const WWELL_SAP_STATUS_TIMEOUT_MS = 120_000;

/** Saved on a record from when its recall is sent until SAP confirms it. The record is locked meanwhile. */
export const WWELL_RECALL_PENDING_STATUS = 'Recall Pending';

export function isWwellRecallPending(status: string | null | undefined): boolean {
  return status?.trim().toLowerCase() === WWELL_RECALL_PENDING_STATUS.toLowerCase();
}

/** A pending recall is checked every 5 seconds for the first 3 minutes, then every 30 seconds. */
export const WWELL_RECALL_POLL_MS = 5_000;
export const WWELL_RECALL_FAST_POLLS = 36;
export const WWELL_RECALL_SLOW_POLL_MS = 30_000;

/** How long to wait for SAP to answer the recall itself before only watching its status. */
export const WWELL_RECALL_REQUEST_TIMEOUT_MS = 300_000;
