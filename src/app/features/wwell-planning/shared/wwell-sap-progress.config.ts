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

/** While a recall runs, SAP's status is read this often, for at most this long. */
export const WWELL_RECALL_POLL_MS = 5_000;
export const WWELL_RECALL_WAIT_LIMIT_MS = 600_000;

/** How long to wait for SAP to answer the recall itself before only reading its status. */
export const WWELL_RECALL_REQUEST_TIMEOUT_MS = 300_000;

/** What the approval workflow panel says, under its progress bar, while SAP work is still running. */
export const WWELL_SAP_ACTIVITY = {
  submitting: 'Submitting to SAP…',
  reading: 'Getting the latest status from SAP…',
  reopening: 'Returning to Draft…',
  recalling: 'Waiting for SAP to confirm the recall…',
} as const;

export const WWELL_SAP_ACTIVITY_HINT = 'This can take a minute or more.';

/** What is running for the record on screen, or null when its status is final. */
export function wwellSapActivity(state: {
  readonly progress: string | null;
  readonly isRecalling: boolean;
  readonly isLoading: boolean;
}): string | null {
  if (state.progress === WWELL_SAP_PROGRESS.submitting || state.progress === WWELL_SAP_PROGRESS.updating) {
    return WWELL_SAP_ACTIVITY.submitting;
  }
  if (state.progress === WWELL_SAP_PROGRESS.reopening) return WWELL_SAP_ACTIVITY.reopening;
  if (state.isRecalling) return WWELL_SAP_ACTIVITY.recalling;
  return state.isLoading ? WWELL_SAP_ACTIVITY.reading : null;
}
