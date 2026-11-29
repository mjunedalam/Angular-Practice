import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { EMPTY, Observable, TimeoutError, catchError, concatMap, defer, filter, map, of, repeat, switchMap, take, throwError, timeout, timer } from 'rxjs';
import { SapService } from '@services/sap/sap.service';
import { NotificationService } from 'src/app/shared/components/notification/notification.service';
import { AuthStore } from '../../auth/store/auth.store';
import {
  WWELL_RECALL_FAST_POLLS,
  WWELL_RECALL_POLL_MS,
  WWELL_RECALL_PENDING_STATUS,
  WWELL_RECALL_REQUEST_TIMEOUT_MS,
  WWELL_RECALL_SLOW_POLL_MS,
  WWELL_SAP_STATUS_TIMEOUT_MS,
  isWwellRecallPending,
} from './wwell-sap-progress.config';

const DRAFT_STATUS = 'Draft';
const SAP_RECALLED = /recall(?!\s*pending)/i;
const SAP_CLOSED_OTHERWISE = /approve|reject|cancel/i;
/** Errors from this app's backend after which trying again is pointless: signed out, not allowed, or record gone. */
const FINAL_ERROR_STATUSES: readonly number[] = [401, 403, 404];
/** No answer, or a gateway's answer: SAP may or may not have received the request. */
const UNCLEAR_SAP_STATUSES: readonly number[] = [0, 408, 502, 503, 504];

/** A record's stored SAP workflow. */
export interface WwellWorkflowState {
  readonly wfId: number | null;
  readonly wfStatus: string | null;
}

/** How one IR or WLDA letter is read, saved and shown while its recall runs. */
export interface WwellRecallRecord {
  /** Unique per record, e.g. `ir:9083`. */
  readonly key: string;
  /** What the user calls the record, e.g. `IR-9083`. */
  readonly label: string;
  readonly processId: string;
  /** The SAP workflow being recalled. */
  readonly wfId: number;
  /** Fresh from the database. */
  readonly readStored: () => Observable<WwellWorkflowState>;
  readonly save: (state: WwellWorkflowState) => Observable<unknown>;
  /** Puts a stored state on screen. */
  readonly show: (state: WwellWorkflowState) => void;
  /** Called once, after the recall's final result has been saved. */
  readonly onSettled: (state: WwellWorkflowState) => void;
}

/** SAP's own reason (422 `detail[].msg`), else the backend's `{ message }`. */
function failureReason(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    const body = err.error as { detail?: unknown; message?: unknown } | null;
    if (Array.isArray(body?.detail)) {
      const reasons = body.detail
        .map((item: unknown) => (item as { msg?: unknown } | null)?.msg)
        .filter((msg): msg is string => typeof msg === 'string' && msg !== '');
      if (reasons.length > 0) return reasons.join('; ');
    }
    if (err.status !== 0 && typeof body?.message === 'string' && body.message) return body.message;
  }
  return 'Please try again.';
}

function isUnclearAnswer(err: unknown): boolean {
  return err instanceof TimeoutError || (err instanceof HttpErrorResponse && UNCLEAR_SAP_STATUSES.includes(err.status));
}

/** The state to save for SAP's status text, or null while SAP still has the workflow open. */
function outcomeOf(sapText: string, wfId: number): WwellWorkflowState | null {
  if (SAP_RECALLED.test(sapText)) return { wfId: null, wfStatus: DRAFT_STATUS };
  return SAP_CLOSED_OTHERWISE.test(sapText) ? { wfId, wfStatus: sapText } : null;
}

/**
 * Recalls SAP workflows without blocking the screen, and follows them for as long as the app is open, whichever screen
 * the user is on. "Recall Pending" is saved on the record before SAP is called, so a reload or a closed browser only
 * pauses the follow-up: it resumes when the record is next listed.
 */
@Injectable({ providedIn: 'root' })
export class WwellRecallService {
  private readonly sap = inject(SapService);
  private readonly auth = inject(AuthStore);
  private readonly notify = inject(NotificationService);
  private readonly sending = new Set<string>();
  /** The newest record per key, so a result reaches the screen that is open now. */
  private readonly followed = new Map<string, WwellRecallRecord>();

  /** `previousStatus` is what to restore if SAP refuses; "Recall Pending" means this is a retry. `onSent` runs once the
   *  request is over, however it ended. */
  recall(record: WwellRecallRecord, previousStatus: string, onSent: () => void): void {
    if (this.sending.has(record.key)) return;
    this.sending.add(record.key);
    const done = () => {
      this.sending.delete(record.key);
      onSent();
    };
    if (!isWwellRecallPending(previousStatus)) {
      this.send(record, previousStatus, done);
      return;
    }
    // A retry first asks SAP, which may have recalled it already.
    this.readOutcome(record)
      .pipe(
        catchError(() => of(null)),
        concatMap(outcome => (outcome ? this.settle(record, outcome).pipe(map(() => true)) : of(false))),
      )
      .subscribe({
        next: isSettled => (isSettled ? done() : this.send(record, previousStatus, done)),
        error: (err: unknown) => this.fail(record, err, done),
      });
  }

  /** Watches a pending record until SAP closes its workflow. */
  follow(record: WwellRecallRecord): void {
    const isFollowed = this.followed.has(record.key);
    this.followed.set(record.key, record);
    if (isFollowed) return;
    const nextCheck = defer(() => this.check(this.followed.get(record.key) ?? record)).pipe(
      // repeat waits for a check to finish, so slow reads never stack up.
      repeat({ delay: count => timer(count < WWELL_RECALL_FAST_POLLS ? WWELL_RECALL_POLL_MS : WWELL_RECALL_SLOW_POLL_MS) }),
    );
    timer(WWELL_RECALL_POLL_MS)
      .pipe(
        switchMap(() => nextCheck),
        filter(isFinished => isFinished),
        take(1),
      )
      .subscribe({
        next: () => this.followed.delete(record.key),
        error: () => this.followed.delete(record.key),
      });
  }

  private send(record: WwellRecallRecord, previousStatus: string, done: () => void): void {
    const pending: WwellWorkflowState = { wfId: record.wfId, wfStatus: WWELL_RECALL_PENDING_STATUS };
    let isSaved = false;
    this.saveIfUnchanged(record, pending).subscribe({
      next: () => {
        isSaved = true;
        record.show(pending);
        this.callSap(record, previousStatus, done);
      },
      error: (err: unknown) => this.fail(record, err, done),
      complete: () => {
        if (!isSaved) done();
      },
    });
  }

  private callSap(record: WwellRecallRecord, previousStatus: string, done: () => void): void {
    this.sap
      .recall(record.processId, record.wfId, this.auth.networkId() ?? '')
      .pipe(timeout(WWELL_RECALL_REQUEST_TIMEOUT_MS))
      .subscribe({
        next: () => {
          done();
          this.follow(record);
          this.notify.info(`Recall of ${record.label} sent. You can keep working; you'll be told when SAP confirms it.`);
        },
        error: (err: unknown) => {
          if (!isUnclearAnswer(err)) {
            this.restore(record, previousStatus, err, done);
            return;
          }
          done();
          this.follow(record);
          this.notify.warn(
            `SAP hasn't confirmed it received the recall of ${record.label}. The app keeps checking; use Retry recall if it stays pending.`,
          );
        },
      });
  }

  /** SAP refused: the record goes back to what it was, unless it was already pending. */
  private restore(record: WwellRecallRecord, previousStatus: string, refusal: unknown, done: () => void): void {
    if (isWwellRecallPending(previousStatus)) {
      this.follow(record);
      this.fail(record, refusal, done);
      return;
    }
    const previous: WwellWorkflowState = { wfId: record.wfId, wfStatus: previousStatus };
    let isRestored = false;
    this.saveIfUnchanged(record, previous).subscribe({
      next: () => {
        isRestored = true;
        record.show(previous);
      },
      error: () => {
        // Still saved as pending, so keep following it.
        this.follow(record);
        this.fail(record, refusal, done);
      },
      complete: () => {
        if (isRestored) this.fail(record, refusal, done);
        else done();
      },
    });
  }

  private fail(record: WwellRecallRecord, err: unknown, done: () => void): void {
    this.notify.error(`Recalling ${record.label} failed: ${failureReason(err)}`);
    done();
  }

  /** True once there is nothing left to follow. An unreadable SAP or a failed save is tried again later. */
  private check(record: WwellRecallRecord): Observable<boolean> {
    return this.readOutcome(record).pipe(
      catchError(() => of(null)),
      concatMap(outcome => {
        if (!outcome) return of(false);
        return this.settle(record, outcome).pipe(
          map(() => true),
          catchError((err: unknown) =>
            err instanceof HttpErrorResponse && FINAL_ERROR_STATUSES.includes(err.status) ? throwError(() => err) : of(false),
          ),
        );
      }),
    );
  }

  private readOutcome(record: WwellRecallRecord): Observable<WwellWorkflowState | null> {
    return this.sap.getWorkflowStatus(record.processId, record.wfId).pipe(
      timeout(WWELL_SAP_STATUS_TIMEOUT_MS),
      map(status => outcomeOf(status.header.wf_status_text, record.wfId)),
    );
  }

  /** Saves and reports a final result. Emits once, whether it saved or found the record already moved on. */
  private settle(record: WwellRecallRecord, outcome: WwellWorkflowState): Observable<null> {
    return defer(() => record.readStored()).pipe(
      timeout(WWELL_SAP_STATUS_TIMEOUT_MS),
      concatMap(stored => {
        if (stored.wfId !== record.wfId) {
          record.show(stored);
          return of(null);
        }
        return record.save(outcome).pipe(
          timeout(WWELL_SAP_STATUS_TIMEOUT_MS),
          take(1),
          map(() => {
            record.onSettled(outcome);
            this.announce(record.label, outcome);
            return null;
          }),
        );
      }),
    );
  }

  /** Saves only while the record still has the workflow being recalled; otherwise shows what it has now and completes
   *  without a value, so a late result can never erase a newer submission. */
  private saveIfUnchanged(record: WwellRecallRecord, state: WwellWorkflowState): Observable<null> {
    return defer(() => record.readStored()).pipe(
      timeout(WWELL_SAP_STATUS_TIMEOUT_MS),
      concatMap(stored => {
        if (stored.wfId !== record.wfId) {
          record.show(stored);
          this.notify.warn(`${record.label} changed since this page loaded. Its latest status is shown now.`);
          return EMPTY;
        }
        return record.save(state).pipe(
          timeout(WWELL_SAP_STATUS_TIMEOUT_MS),
          take(1),
          map(() => null),
        );
      }),
    );
  }

  private announce(label: string, state: WwellWorkflowState): void {
    if (state.wfId === null) this.notify.info(`${label} recalled and returned to Draft.`);
    else this.notify.warn(`${label} was not recalled: its approval is now "${state.wfStatus}".`);
  }
}
