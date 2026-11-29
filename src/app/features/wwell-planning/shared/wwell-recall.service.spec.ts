import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { SapService } from '@services/sap/sap.service';
import { NotificationService } from 'src/app/shared/components/notification/notification.service';
import { AuthStore } from '../../auth/store/auth.store';
import { WwellRecallService } from './wwell-recall.service';
import { WWELL_RECALL_POLL_MS, WWELL_RECALL_REQUEST_TIMEOUT_MS, WWELL_RECALL_WAIT_LIMIT_MS } from './wwell-sap-progress.config';

const sapStatus = (text: string) => ({ header: { wf_status_text: text } });
const httpError = (status: number, error: unknown = null) => throwError(() => new HttpErrorResponse({ status, error }));

describe('WwellRecallService - sends the recall, then reports what SAP says', () => {
  let service: WwellRecallService;
  let notify: NotificationService;
  const sap = { recall: jest.fn(), getWorkflowStatus: jest.fn() };

  let seen: string[];
  let isDone: boolean;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    seen = [];
    isDone = false;
    sap.recall.mockReturnValue(of({ message: 'ok' }));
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
  const recall = () =>
    service.recall('1406', 6, 'IR-1').subscribe({
      next: status => seen.push(status.header.wf_status_text),
      complete: () => (isDone = true),
    });

  it('reads the status only after SAP has answered the recall', () => {
    const request = new Subject<unknown>();
    sap.recall.mockReturnValue(request);

    recall();
    expect(sap.recall).toHaveBeenCalledWith('1406', 6, 'jdoe');
    expect(sap.getWorkflowStatus).not.toHaveBeenCalled();

    request.next({ message: 'ok' });
    request.complete();
    expect(sap.getWorkflowStatus).toHaveBeenCalledWith('1406', 6);
  });

  it('passes on exactly what SAP reports until SAP says Recalled, then stops', () => {
    sap.getWorkflowStatus.mockReturnValueOnce(of(sapStatus('In Process'))).mockReturnValue(of(sapStatus('Recalled')));

    recall();
    tick();
    tick(WWELL_RECALL_POLL_MS * 5);

    expect(seen).toEqual(['In Process', 'Recalled']);
    expect(isDone).toBe(true);
    expect(sap.getWorkflowStatus).toHaveBeenCalledTimes(2);
    expect(notify.info).toHaveBeenCalledWith('IR-1: SAP status is now "Recalled".');
  });

  it.each(['Approved', 'Rejected', 'Cancelled'])('stops and shows "%s" when SAP closed it that way instead', text => {
    sap.getWorkflowStatus.mockReturnValue(of(sapStatus(text)));

    recall();

    expect(seen).toEqual([text]);
    expect(isDone).toBe(true);
    expect(notify.info).toHaveBeenCalledWith(`IR-1: SAP status is now "${text}".`);
  });

  it('keeps waiting while SAP itself reports the recall as pending', () => {
    sap.getWorkflowStatus.mockReturnValue(of(sapStatus('Recall Pending')));

    recall();
    tick();

    expect(isDone).toBe(false);
  });

  it('shows SAP\'s reason and reads nothing when SAP refuses', () => {
    sap.recall.mockReturnValue(httpError(422, { detail: [{ msg: 'Workflow cannot be recalled at this step' }] }));

    recall();
    tick();

    expect(notify.error).toHaveBeenCalledWith('Recalling IR-1 failed: Workflow cannot be recalled at this step');
    expect(sap.getWorkflowStatus).not.toHaveBeenCalled();
    expect(isDone).toBe(true);
  });

  it.each([0, 408, 502, 503, 504])('lets SAP\'s status decide when the recall gets no clear answer (HTTP %i)', status => {
    sap.recall.mockReturnValue(httpError(status));
    sap.getWorkflowStatus.mockReturnValue(of(sapStatus('Recalled')));

    recall();

    expect(seen).toEqual(['Recalled']);
    expect(notify.error).not.toHaveBeenCalled();
  });

  it('reads the status after waiting minutes for an answer that never comes', () => {
    sap.recall.mockReturnValue(new Subject());

    recall();
    tick(WWELL_RECALL_REQUEST_TIMEOUT_MS);

    expect(sap.getWorkflowStatus).toHaveBeenCalled();
  });

  it('tries again when the status cannot be read', () => {
    sap.getWorkflowStatus.mockReturnValueOnce(httpError(500)).mockReturnValue(of(sapStatus('Recalled')));

    recall();
    tick();

    expect(seen).toEqual(['Recalled']);
    expect(notify.error).not.toHaveBeenCalled();
  });

  it('never stacks reads while one is still waiting', () => {
    sap.getWorkflowStatus.mockReturnValue(new Subject());

    recall();
    tick(WWELL_RECALL_POLL_MS * 4);

    expect(sap.getWorkflowStatus).toHaveBeenCalledTimes(1);
  });

  it('stops waiting after the time limit and says what SAP still reports', () => {
    recall();
    tick(WWELL_RECALL_WAIT_LIMIT_MS);
    sap.getWorkflowStatus.mockClear();
    tick(WWELL_RECALL_POLL_MS * 5);

    expect(isDone).toBe(true);
    expect(sap.getWorkflowStatus).not.toHaveBeenCalled();
    expect(notify.warn).toHaveBeenCalledWith(
      'SAP has not confirmed the recall of IR-1 yet; its status is still "In Process". Refresh it later.',
    );
  });
});
