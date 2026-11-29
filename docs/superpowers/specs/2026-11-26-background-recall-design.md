# Background recall (IR and WLDA)

## Intent
SAP can take minutes to confirm a recall. Only the recalled record is locked; the rest of the app stays usable.

## Approaches considered
- **A. Angular only (chosen).** The browser calls SAP as before; no backend or SAP network change. Follow-up pauses while the app is closed; the lock is on screen only.
- **B. The backend runs the recall.** Survives the browser and locks on the server, but the backend server must reach SAP. Built first, then removed in favour of A.

## Behaviour
1. Angular saves `Recall Pending` (workflow id kept) through the existing status endpoints, then calls SAP `DELETE /recall`.
2. SAP refuses: the previous status is restored and SAP's reason is shown.
3. No clear answer (network error, 408, 502, 503, 504, or nothing for 5 minutes): stays pending with a warning.
4. A root service (`WwellRecallService`) reads SAP every 5s for 3 minutes, then every 30s, from any screen. Loading the IR or WLDA list resumes pending records.
5. SAP says recalled: `Draft`, workflow id cleared. Approved, rejected or cancelled: that status is saved, id kept.
6. Every save re-reads the record first and is skipped if its workflow id changed, so a late result never erases a newer submission.
7. Retry recall on a pending record asks SAP first, and resends only if the workflow is still open.

## Constraints
- No backend or stored procedure changes for recall.

## Non-goals
- Submit stays blocking.

## Known limits
- Browser closed: stays `Recall Pending` until someone loads that list again.
- Closed or refreshed while SAP is answering: SAP may not have received it; use Retry recall.
- No server lock: a screen loaded before the recall can still change the record or send a second recall. Opening the record there can also replace `Recall Pending` with SAP's still-open status.
- The re-read in step 6 and the save are two requests, not one atomic update.
