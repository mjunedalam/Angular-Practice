import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { WldaLetter } from '@models/wwell-planning/wlda.model';
import { S3Service } from '@services/s3/s3.service';
import { SapService } from '@services/sap/sap.service';
import { NotificationService } from 'src/app/shared/components/notification/notification.service';
import { AuthStore } from '../../../auth/store/auth.store';
import { WWELL_RECALL_POLL_MS } from '../../shared/wwell-sap-progress.config';
import { WwellIrService } from '../../wwell-ir/wwell-ir.service';
import { wldaKey } from '../wlda.util';
import { WldaService } from '../wlda.service';
import { WldaStore } from './wlda.store';

const letter = (ltrId: number, extra: Partial<WldaLetter> = {}): WldaLetter =>
  ({ prewapSeq: 5, ltrId, ltrRmks: 'r', sapWfId: 6, sapWfStatus: 'In Process', sapWfAprvDt: null, wPrimHid: 'HAIL', wNum: '1', ...extra }) as WldaLetter;

const sapStatus = (text: string) => ({
  header: { process_name: 'x', initiator_id: 'a', requester_id: 'a', date_initiated: '2026-09-16', time_initiated: '08:28:57', wf_status: 'S', wf_status_text: text },
  remarks: [],
  reject_remarks: [],
  approval_chain: [],
});

describe('WldaStore - recall in the background', () => {
  const wlda = {
    getLetters: jest.fn(),
    getPrewaps: jest.fn(),
    getLetter: jest.fn(),
    updateLetter: jest.fn(),
    deleteLetter: jest.fn(),
  };
  const sap = { getWorkflowStatus: jest.fn(), trigger: jest.fn(), recall: jest.fn() };
  const s3 = { search: jest.fn(() => of({ objects: [] })), fetch: jest.fn(), store: jest.fn(), delete: jest.fn() };
  let notify: NotificationService;

  /** A stand-in for the letter rows. */
  let rows: WldaLetter[];
  const row = (ltrId: number) => rows.find(item => item.ltrId === ltrId);

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    wlda.getPrewaps.mockReturnValue(of([]));
    wlda.getLetters.mockImplementation(() => of(rows));
    wlda.getLetter.mockImplementation((_prewapSeq: number, ltrId: number) => of(row(ltrId) as WldaLetter));
    wlda.updateLetter.mockImplementation((prewapSeq: number, ltrId: number, payload: Partial<WldaLetter>) => {
      rows = rows.map(item => (item.ltrId === ltrId ? { ...item, ...payload } : item));
      return of({ prewapSeq, ltrId });
    });
    sap.recall.mockReturnValue(of({ message: 'ok' }));
    sap.getWorkflowStatus.mockReturnValue(of(sapStatus('In Process')));
    TestBed.configureTestingModule({
      providers: [
        WldaStore,
        { provide: WldaService, useValue: wlda },
        { provide: WwellIrService, useValue: {} },
        { provide: SapService, useValue: sap },
        { provide: S3Service, useValue: s3 },
        { provide: AuthStore, useValue: { networkId: () => 'jdoe' } },
      ],
    });
    notify = TestBed.inject(NotificationService);
    jest.spyOn(notify, 'info');
    jest.spyOn(notify, 'warn');
    jest.spyOn(notify, 'error');
  });

  afterEach(() => jest.useRealTimers());

  const create = (...letters: WldaLetter[]) => {
    rows = letters;
    return TestBed.inject(WldaStore);
  };

  it('locks only the recalled letter and never blocks the screen', () => {
    sap.recall.mockReturnValue(new Subject());
    const store = create(letter(1), letter(2));
    store.select(wldaKey(letter(1)));

    store.recallLetter();

    expect(sap.recall).toHaveBeenCalledWith(expect.any(String), 6, 'jdoe');
    expect(store.sapProgress()).toBeNull();
    expect(store.selectedRecallBusy()).toBe(true);
    expect(row(1)?.sapWfStatus).toBe('Recall Pending');
    store.select(wldaKey(letter(2)));
    expect(store.selectedRecallBusy()).toBe(false);
  });

  it('marks the letter pending, then saves Draft once SAP confirms, keeping the stored remarks', () => {
    const store = create(letter(1, { sapWfAprvDt: '2026-09-01' }));
    store.select(wldaKey(letter(1)));

    store.recallLetter();

    expect(store.selectedLetter()?.sapWfStatus).toBe('Recall Pending');
    expect(store.selectedRecallPending()).toBe(true);

    rows = [{ ...rows[0], ltrRmks: 'newer remarks' }];
    sap.getWorkflowStatus.mockReturnValue(of(sapStatus('Recalled')));
    jest.advanceTimersByTime(WWELL_RECALL_POLL_MS);

    expect(row(1)).toMatchObject({ sapWfId: null, sapWfStatus: 'Draft', sapWfAprvDt: null, ltrRmks: 'newer remarks' });
    expect(store.selectedLetter()).toMatchObject({ sapWfId: null, sapWfStatus: 'Draft' });
    expect(store.selectedRecallPending()).toBe(false);
    expect(notify.info).toHaveBeenCalledWith('WLDA-1 recalled and returned to Draft.');
  });

  it('stores an approval that beat the recall as APPROVED', () => {
    const store = create(letter(1));
    store.select(wldaKey(letter(1)));
    store.recallLetter();
    sap.getWorkflowStatus.mockReturnValue(of(sapStatus('Approved')));

    jest.advanceTimersByTime(WWELL_RECALL_POLL_MS);

    expect(row(1)).toMatchObject({ sapWfId: 6, sapWfStatus: 'APPROVED' });
    expect(store.selectedLetter()?.sapWfStatus).toBe('APPROVED');
  });

  it('shows SAP\'s reason when the recall is refused, and restores the status', () => {
    sap.recall.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 422, error: { detail: [{ msg: 'Not at this step' }] } })));
    const store = create(letter(1));
    store.select(wldaKey(letter(1)));

    store.recallLetter();

    expect(notify.error).toHaveBeenCalledWith('Recalling WLDA-1 failed: Not at this step');
    expect(store.selectedRecallBusy()).toBe(false);
    expect(row(1)?.sapWfStatus).toBe('In Process');
    expect(store.selectedLetter()?.sapWfStatus).toBe('In Process');
  });

  it('never writes SAP\'s open status over a pending letter, and resumes it from the list', () => {
    const store = create(letter(1, { sapWfStatus: 'Recall Pending' }));

    store.select(wldaKey(letter(1)));
    store.refreshApproval();
    jest.advanceTimersByTime(WWELL_RECALL_POLL_MS);

    expect(wlda.updateLetter).not.toHaveBeenCalled();
    expect(sap.recall).not.toHaveBeenCalled();
    expect(store.selectedLetter()?.sapWfStatus).toBe('Recall Pending');
  });

  it('refuses to delete, submit or reopen a pending letter', () => {
    const store = create(letter(1, { sapWfStatus: 'Recall Pending' }));
    store.select(wldaKey(letter(1)));

    store.deleteLetter();
    store.submitLetter();
    store.reopenLetter();

    expect(wlda.deleteLetter).not.toHaveBeenCalled();
    expect(wlda.updateLetter).not.toHaveBeenCalled();
    expect(store.sapProgress()).toBeNull();
  });
});
