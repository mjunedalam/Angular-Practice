import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { SapService } from '@services/sap/sap.service';
import { NotificationService } from 'src/app/shared/components/notification/notification.service';
import { AuthStore } from '../../auth/store/auth.store';
import { WwellRecallRecord, WwellRecallService, WwellWorkflowState } from './wwell-recall.service';
import { WWELL_RECALL_POLL_MS, WWELL_RECALL_REQUEST_TIMEOUT_MS, WWELL_RECALL_SLOW_POLL_MS } from './wwell-sap-progress.config';

const sapStatus = (text: string) => ({ header: { wf_status_text: text } });
const httpError = (status: number, error: unknown = null) => throwError(() => new HttpErrorResponse({ status, error }));

describe('WwellRecallService - Angular calls SAP and saves the result', () => {
  let service: WwellRecallService;
  let notify: NotificationService;
  const sap = { recall: jest.fn(), getWorkflowStatus: jest.fn() };

  /** A stand-in for the database row. */
  let stored: WwellWorkflowState;
  let calls: string[];

  const record = (extra: Partial<WwellRecallRecord> = {}): WwellRecallRecord => ({
    key: 'ir:1',
    label: 'IR-1',
    processId: '1406',
    wfId: 6,
    readStored: jest.fn(() => of(stored)),
    save: jest.fn((state: WwellWorkflowState): Observable<unknown> => {
      calls.push(`save ${state.wfId} ${state.wfStatus}`);
      stored = state;
      return of(null);
    }),
    show: jest.fn(),
    onSettled: jest.fn(),
    ...extra,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    stored = { wfId: 6, wfStatus: 'In Process' };
    calls = [];
    sap.recall.mockImplementation(() => {
      calls.push('sap recall');
      return of({ message: 'ok' });
    });
    sap.getWorkflowStatus.mockReturnValue(of(sapStatus('In Process')));
    TestBed.configureTestingModule({
      providers: [
        { provide: SapService, useValue: sap },
        { provide: AuthStore, useValue: { networkId: () => 'jdoe' } },
      ],
    });
    service = TestBed.inject(WwellRecallService);
    notify = TestBed.inject(NotificationService);
    jest.spyOn(notify, 'info');
    jest.spyOn(notify, 'warn');
    jest.spyOn(notify, 'error');
  });

  afterEach(() => jest.useRealTimers());

  const tick = (ms = WWELL_RECALL_POLL_MS) => jest.advanceTimersByTime(ms);
  const recall = (job: WwellRecallRecord, previous = 'In Process', done = jest.fn()) => {
    service.recall(job, previous, done);
    return done;
  };

  it('saves Recall Pending before calling SAP, so a closed tab cannot lose the recall', () => {
    const done = recall(record());

    expect(calls).toEqual(['save 6 Recall Pending', 'sap recall']);
    expect(sap.recall).toHaveBeenCalledWith('1406', 6, 'jdoe');
    expect(done).toHaveBeenCalledTimes(1);
    expect(notify.info).toHaveBeenCalledWith("Recall of IR-1 sent. You can keep working; you'll be told when SAP confirms it.");
  });

  it('saves Draft and reports it once SAP confirms', () => {
    const job = record();
    recall(job);
    tick();
    expect(job.onSettled).not.toHaveBeenCalled();

    sap.getWorkflowStatus.mockReturnValue(of(sapStatus('Recalled')));
    tick();
    tick(WWELL_RECALL_SLOW_POLL_MS);

    expect(stored).toEqual({ wfId: null, wfStatus: 'Draft' });
    expect(job.onSettled).toHaveBeenCalledTimes(1);
    expect(notify.info).toHaveBeenCalledWith('IR-1 recalled and returned to Draft.');
  });

  it.each(['Approved', 'Rejected', 'Cancelled'])('keeps the workflow and warns when SAP reports %s instead', text => {
    sap.getWorkflowStatus.mockReturnValue(of(sapStatus(text)));
    recall(record());
    tick();

    expect(stored).toEqual({ wfId: 6, wfStatus: text });
    expect(notify.warn).toHaveBeenCalledWith(`IR-1 was not recalled: its approval is now "${text}".`);
  });

  it('puts the old status back and shows SAP\'s reason when SAP refuses', () => {
    sap.recall.mockReturnValue(httpError(422, { detail: [{ msg: 'Workflow cannot be recalled at this step' }] }));

    const done = recall(record());
    tick(WWELL_RECALL_SLOW_POLL_MS);

    expect(stored).toEqual({ wfId: 6, wfStatus: 'In Process' });
    expect(notify.error).toHaveBeenCalledWith('Recalling IR-1 failed: Workflow cannot be recalled at this step');
    expect(done).toHaveBeenCalledTimes(1);
    expect(sap.getWorkflowStatus).not.toHaveBeenCalled();
  });

  it.each([0, 408, 502, 503, 504])('stays pending and keeps checking when SAP gives no clear answer (HTTP %i)', status => {
    sap.recall.mockReturnValue(httpError(status));

    recall(record());
    tick();

    expect(stored).toEqual({ wfId: 6, wfStatus: 'Recall Pending' });
    expect(notify.error).not.toHaveBeenCalled();
    expect(notify.warn).toHaveBeenCalledWith(expect.stringContaining('Retry recall'));
    expect(sap.getWorkflowStatus).toHaveBeenCalled();
  });

  it('waits minutes for SAP before saying anything, and never reports a failure', () => {
    sap.recall.mockReturnValue(new Subject());
    const done = recall(record());

    tick(WWELL_RECALL_REQUEST_TIMEOUT_MS - 1);
    expect(done).not.toHaveBeenCalled();
    expect(notify.warn).not.toHaveBeenCalled();
    tick(1);

    expect(done).toHaveBeenCalledTimes(1);
    expect(notify.error).not.toHaveBeenCalled();
    expect(stored.wfStatus).toBe('Recall Pending');
  });

  it('does not call SAP when Recall Pending cannot be saved', () => {
    const done = recall(record({ save: () => httpError(500, { message: 'Database is down' }) }));

    expect(sap.recall).not.toHaveBeenCalled();
    expect(notify.error).toHaveBeenCalledWith('Recalling IR-1 failed: Database is down');
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('leaves a record alone when it changed since the page loaded', () => {
    stored = { wfId: 9, wfStatus: 'In Process' };
    const job = record();

    recall(job);

    expect(job.save).not.toHaveBeenCalled();
    expect(sap.recall).not.toHaveBeenCalled();
    expect(job.show).toHaveBeenCalledWith(stored);
    expect(notify.warn).toHaveBeenCalledWith('IR-1 changed since this page loaded. Its latest status is shown now.');
  });

  it('never lets a late result erase a newer workflow', () => {
    const job = record();
    recall(job);
    stored = { wfId: 9, wfStatus: 'In Process' };
    calls = [];
    sap.getWorkflowStatus.mockReturnValue(of(sapStatus('Recalled')));

    tick();
    tick(WWELL_RECALL_SLOW_POLL_MS);

    expect(calls).toEqual([]);
    expect(job.show).toHaveBeenLastCalledWith(stored);
    expect(job.onSettled).not.toHaveBeenCalled();
    expect(sap.getWorkflowStatus).toHaveBeenCalledTimes(1);
  });

  it('does not undo a Draft saved while SAP was still answering, even if SAP then reports an error', () => {
    const request = new Subject<unknown>();
    sap.recall.mockReturnValue(request);
    recall(record());
    stored = { wfId: null, wfStatus: 'Draft' };

    request.error(new HttpErrorResponse({ status: 500 }));

    expect(stored).toEqual({ wfId: null, wfStatus: 'Draft' });
  });

  describe('Retry recall', () => {
    beforeEach(() => (stored = { wfId: 6, wfStatus: 'Recall Pending' }));

    it('saves Draft without resending when SAP already recalled it', () => {
      sap.getWorkflowStatus.mockReturnValue(of(sapStatus('Recalled')));

      const done = recall(record(), 'Recall Pending');

      expect(sap.recall).not.toHaveBeenCalled();
      expect(stored).toEqual({ wfId: null, wfStatus: 'Draft' });
      expect(done).toHaveBeenCalledTimes(1);
    });

    it('resends when SAP still shows the workflow open, or cannot be read', () => {
      sap.getWorkflowStatus.mockReturnValue(httpError(0));

      recall(record(), 'Recall Pending');

      expect(sap.recall).toHaveBeenCalledTimes(1);
    });

    it('stays pending when SAP refuses the resend', () => {
      sap.recall.mockReturnValue(httpError(422));

      recall(record(), 'Recall Pending');

      expect(stored.wfStatus).toBe('Recall Pending');
      expect(notify.error).toHaveBeenCalled();
    });
  });

  it('ignores a second recall of the same record while the first is being sent, but not another record', () => {
    sap.recall.mockReturnValue(new Subject());

    recall(record());
    recall(record(), 'Recall Pending');
    recall(record({ key: 'ir:2' }));

    expect(sap.recall).toHaveBeenCalledTimes(2);
  });

  describe('following a pending record after a page load', () => {
    beforeEach(() => (stored = { wfId: 6, wfStatus: 'Recall Pending' }));

    it('checks SAP and saves the result without resending', () => {
      sap.getWorkflowStatus.mockReturnValue(of(sapStatus('Recalled')));

      service.follow(record());
      tick();

      expect(sap.recall).not.toHaveBeenCalled();
      expect(stored).toEqual({ wfId: null, wfStatus: 'Draft' });
    });

    it('follows a record once and reports to the newest screen', () => {
      const first = record();
      const latest = record();

      service.follow(first);
      service.follow(latest);
      sap.getWorkflowStatus.mockReturnValue(of(sapStatus('Recalled')));
      tick();

      expect(sap.getWorkflowStatus).toHaveBeenCalledTimes(1);
      expect(first.onSettled).not.toHaveBeenCalled();
      expect(latest.onSettled).toHaveBeenCalledTimes(1);
    });

    it('slows down after the first few minutes', () => {
      service.follow(record());
      tick(WWELL_RECALL_POLL_MS * 36);
      sap.getWorkflowStatus.mockClear();

      tick(WWELL_RECALL_SLOW_POLL_MS * 2);

      expect(sap.getWorkflowStatus).toHaveBeenCalledTimes(2);
    });

    it('keeps trying through SAP and network errors without bothering the user', () => {
      sap.getWorkflowStatus.mockReturnValueOnce(httpError(404)).mockReturnValue(of(sapStatus('Recalled')));
      const job = record();

      service.follow(job);
      tick(WWELL_RECALL_POLL_MS * 2);

      expect(job.onSettled).toHaveBeenCalledTimes(1);
      expect(notify.error).not.toHaveBeenCalled();
    });

    it('tries saving the result again when the database is unavailable', () => {
      sap.getWorkflowStatus.mockReturnValue(of(sapStatus('Recalled')));
      const save = jest.fn().mockReturnValueOnce(httpError(500)).mockReturnValue(of(null));
      const job = record({ save });

      service.follow(job);
      tick(WWELL_RECALL_POLL_MS * 2);

      expect(save).toHaveBeenCalledTimes(2);
      expect(job.onSettled).toHaveBeenCalledTimes(1);
    });

    it.each([401, 403, 404])('stops quietly when the app answers HTTP %i, and can be followed again', status => {
      sap.getWorkflowStatus.mockReturnValue(of(sapStatus('Recalled')));
      const readStored = jest.fn(() => httpError(status));

      service.follow(record({ readStored }));
      tick(WWELL_RECALL_POLL_MS * 4);
      expect(readStored).toHaveBeenCalledTimes(1);

      service.follow(record({ readStored }));
      tick();
      expect(readStored).toHaveBeenCalledTimes(2);
    });

    it('does not stack SAP reads while one is still waiting', () => {
      sap.getWorkflowStatus.mockReturnValue(new Subject());

      service.follow(record());
      tick(WWELL_RECALL_POLL_MS * 4);

      expect(sap.getWorkflowStatus).toHaveBeenCalledTimes(1);
    });
  });
});
