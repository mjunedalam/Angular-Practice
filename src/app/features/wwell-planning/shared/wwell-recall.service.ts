import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { EMPTY, Observable, TimeoutError, catchError, concatMap, defer, filter, of, repeat, takeUntil, takeWhile, tap, throwError, timeout, timer } from 'rxjs';
import { SapWorkflowStatusResponse } from '@models/sap/sap-workflow-status.model';
import { SapService } from '@services/sap/sap.service';
import { NotificationService } from 'src/app/shared/components/notification/notification.service';
import { AuthStore } from '../../auth/store/auth.store';
import {
  WWELL_RECALL_POLL_MS,
  WWELL_RECALL_REQUEST_TIMEOUT_MS,
  WWELL_RECALL_WAIT_LIMIT_MS,
  WWELL_SAP_STATUS_TIMEOUT_MS,
} from './wwell-sap-progress.config';

/** SAP's final statuses. A "Recall Pending" is still on its way. */
const SAP_CLOSED_STATUS = /approve|reject|cancel|recall(?!\s*pending)/i;
/** No answer, or a gateway's answer: SAP may or may not have received the request. */
const UNCLEAR_SAP_STATUSES: readonly number[] = [0, 408, 502, 503, 504];

/** SAP's own reason (422 `detail[].msg`), else the `{ message }` envelope. */
function failureReason(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    const body = err.error as { detail?: unknown; message?: unknown } | null;
    if (Array.isArray(body?.detail)) {
      const reasons = body.detail
        .map((item: unknown) => (item as { msg?: unknown } | null)?.msg)
        .filter((msg): msg is string => typeof msg === 'string' && msg !== '');
      if (reasons.length > 0) return reasons.join('; ');
    }
    if (typeof body?.message === 'string' && body.message) return body.message;
  }
  return 'Please try again.';
}

function isUnclearAnswer(err: unknown): boolean {
  return err instanceof TimeoutError || (err instanceof HttpErrorResponse && UNCLEAR_SAP_STATUSES.includes(err.status));
}

@Injectable({ providedIn: 'root' })
export class WwellRecallService {
  private readonly sap = inject(SapService);
  private readonly auth = inject(AuthStore);
  private readonly notify = inject(NotificationService);

  /**
   * Sends the recall to SAP, then emits every status SAP reports until it closes the workflow or the wait limit is
   * reached. It decides no status of its own: the caller shows and saves what is emitted. The outcome is announced here,
   * and a refused recall completes without a value.
   *
   * `label` is what the user calls the record, e.g. `IR-9083`.
   */
  recall(processId: string, wfId: number, label: string): Observable<SapWorkflowStatusResponse> {
    return defer(() => {
      let latest: string | null = null;
      return this.send(processId, wfId).pipe(
        concatMap(() => this.watch(processId, wfId)),
        tap({
          next: status => (latest = status.header.wf_status_text),
          complete: () => this.announce(label, latest),
        }),
        catchError((err: unknown) => {
          this.notify.error(`Recalling ${label} failed: ${failureReason(err)}`);
          return EMPTY;
        }),
      );
    });
  }

  private send(processId: string, wfId: number): Observable<unknown> {
    return this.sap.recall(processId, wfId, this.auth.networkId() ?? '').pipe(
      timeout(WWELL_RECALL_REQUEST_TIMEOUT_MS),
      // Without a clear answer, SAP's status shows whether the recall arrived.
      catchError((err: unknown) => (isUnclearAnswer(err) ? of(null) : throwError(() => err))),
    );
  }

  private watch(processId: string, wfId: number): Observable<SapWorkflowStatusResponse> {
    const read$ = defer(() => this.sap.getWorkflowStatus(processId, wfId)).pipe(
      timeout(WWELL_SAP_STATUS_TIMEOUT_MS),
      // A failed read is tried again at the next check.
      catchError(() => of(null)),
    );
    return read$.pipe(
      // repeat waits for a read to finish, so slow reads never stack up.
      repeat({ delay: WWELL_RECALL_POLL_MS }),
      filter((status): status is SapWorkflowStatusResponse => status !== null),
      takeWhile(status => !SAP_CLOSED_STATUS.test(status.header.wf_status_text), true),
      takeUntil(timer(WWELL_RECALL_WAIT_LIMIT_MS)),
    );
  }

  private announce(label: string, latest: string | null): void {
    if (latest !== null && SAP_CLOSED_STATUS.test(latest)) {
      this.notify.info(`${label}: SAP status is now "${latest}".`);
      return;
    }
    const current = latest ? `; its status is still "${latest}"` : '';
    this.notify.warn(`SAP has not confirmed the recall of ${label} yet${current}. Refresh it later.`);
  }
}
