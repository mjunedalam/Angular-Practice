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
        { provide: WwellIrService, useValue: { getDropdownMenus: () => of({}) } },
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
    store.select(wldaKey(letter(2)));
    expect(store.selectedRecallBusy()).toBe(false);
  });

  it('shows and saves SAP\'s "Recalled" and keeps the workflow id, never Draft', () => {
    const store = create(letter(1));
    store.select(wldaKey(letter(1)));
    wlda.updateLetter.mockClear();

    store.recallLetter();

    expect(wlda.updateLetter).not.toHaveBeenCalled();
    expect(store.selectedLetter()?.sapWfStatus).toBe('In Process');
    expect(store.selectedRecallBusy()).toBe(true);

    sap.getWorkflowStatus.mockReturnValue(of(sapStatus('Recalled')));
    jest.advanceTimersByTime(WWELL_RECALL_POLL_MS);

    expect(row(1)).toMatchObject({ sapWfId: 6, sapWfStatus: 'Recalled' });
    expect(store.selectedLetter()).toMatchObject({ sapWfId: 6, sapWfStatus: 'Recalled' });
    expect(store.selectedRecallBusy()).toBe(false);
    expect(notify.info).toHaveBeenCalledWith('WLDA-1: SAP status is now "Recalled".');
  });

  it('stores an approval that beat the recall as APPROVED', () => {
    const store = create(letter(1));
    store.select(wldaKey(letter(1)));
    sap.getWorkflowStatus.mockReturnValue(of(sapStatus('Approved')));

    store.recallLetter();

    expect(row(1)).toMatchObject({ sapWfId: 6, sapWfStatus: 'APPROVED' });
    expect(store.selectedLetter()?.sapWfStatus).toBe('APPROVED');
  });

  it('shows SAP\'s reason when the recall is refused, and leaves the letter as it was', () => {
    sap.recall.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 422, error: { detail: [{ msg: 'Not at this step' }] } })));
    const store = create(letter(1));
    store.select(wldaKey(letter(1)));

    store.recallLetter();

    expect(notify.error).toHaveBeenCalledWith('Recalling WLDA-1 failed: Not at this step');
    expect(store.selectedRecallBusy()).toBe(false);
    expect(store.selectedLetter()?.sapWfStatus).toBe('In Process');
  });

  it('replaces an old stored "Recall Pending" with SAP\'s status on opening', () => {
    sap.getWorkflowStatus.mockReturnValue(of(sapStatus('Recalled')));
    const store = create(letter(1, { sapWfStatus: 'Recall Pending' }));

    store.select(wldaKey(letter(1)));

    expect(row(1)).toMatchObject({ sapWfId: 6, sapWfStatus: 'Recalled' });
  });

  it('refuses to delete, submit or reopen a letter while its recall is running', () => {
    sap.recall.mockReturnValue(new Subject());
    const store = create(letter(1));
    store.select(wldaKey(letter(1)));
    store.recallLetter();
    wlda.updateLetter.mockClear();

    store.deleteLetter();
    store.submitLetter();
    store.reopenLetter();

    expect(wlda.deleteLetter).not.toHaveBeenCalled();
    expect(wlda.updateLetter).not.toHaveBeenCalled();
    expect(store.sapProgress()).toBeNull();
  });

  it.each(['Recalled', 'Rejected'])('saves and shows SAP\'s "%s" on opening, and never turns the letter into Draft', text => {
    sap.getWorkflowStatus.mockReturnValue(of(sapStatus(text)));
    const store = create(letter(1));

    store.select(wldaKey(letter(1)));

    expect(row(1)).toMatchObject({ sapWfId: 6, sapWfStatus: text });
    expect(store.selectedLetter()).toMatchObject({ sapWfId: 6, sapWfStatus: text });
  });

  it('writes the latest status to the database on every refresh', () => {
    const store = create(letter(1));
    store.select(wldaKey(letter(1)));
    wlda.updateLetter.mockClear();

    store.refreshApproval();

    expect(wlda.updateLetter).toHaveBeenCalledWith(5, 1, expect.objectContaining({ sapWfId: 6, sapWfStatus: 'In Process' }));
  });

  it('keeps the loader on until the status is saved', () => {
    const write = new Subject<unknown>();
    sap.getWorkflowStatus.mockReturnValue(of(sapStatus('Rejected')));
    const store = create(letter(1));
    wlda.updateLetter.mockReturnValue(write);

    store.select(wldaKey(letter(1)));
    expect(store.approvalLoading()).toBe(true);

    write.next({});
    write.complete();
    expect(store.approvalLoading()).toBe(false);
  });

  it('keeps the saved status when SAP answers with no status text', () => {
    sap.getWorkflowStatus.mockReturnValue(of(sapStatus('')));
    const store = create(letter(1));

    store.select(wldaKey(letter(1)));

    expect(wlda.updateLetter).not.toHaveBeenCalled();
    expect(store.selectedLetter()?.sapWfStatus).toBe('In Process');
  });

  it.each(['Recalled', 'Rejected', 'APPROVED', 'Cancelled'])('saves Draft and removes the workflow id when a "%s" letter is reopened', text => {
    sap.getWorkflowStatus.mockReturnValue(of(sapStatus(text)));
    const store = create(letter(1, { sapWfStatus: text, sapWfAprvDt: '2026-09-01' }));
    store.select(wldaKey(letter(1)));

    store.reopenLetter();

    expect(row(1)).toMatchObject({ sapWfId: null, sapWfStatus: 'Draft', sapWfAprvDt: null });
    expect(store.selectedLetter()).toMatchObject({ sapWfId: null, sapWfStatus: 'Draft' });
    expect(store.mode()).toBe('edit');
  });

  it('does not let a status read still in flight write the old workflow back on reopen', () => {
    const read = new Subject<ReturnType<typeof sapStatus>>();
    sap.getWorkflowStatus.mockReturnValue(read);
    const store = create(letter(1, { sapWfStatus: 'Rejected' }));
    store.select(wldaKey(letter(1)));
    const reopen = new Subject<unknown>();
    wlda.updateLetter.mockReturnValue(reopen);
    store.reopenLetter();

    read.next(sapStatus('Cancelled'));
    reopen.next({});
    reopen.complete();

    expect(wlda.updateLetter).toHaveBeenCalledTimes(1);
    expect(store.selectedLetter()).toMatchObject({ sapWfId: null, sapWfStatus: 'Draft' });
  });
});

describe('WldaStore - SAP flow aligned with the IR', () => {
  const wlda = { getLetters: jest.fn(), getPrewaps: jest.fn(), getLetter: jest.fn(), updateLetter: jest.fn(), deleteLetter: jest.fn() };
  const sap = { getWorkflowStatus: jest.fn(), trigger: jest.fn(), recall: jest.fn() };
  const s3 = { search: jest.fn(), fetch: jest.fn(), store: jest.fn(), delete: jest.fn() };
  const irService = { getNextSapWorkflowSeq: jest.fn(), getDropdownMenus: jest.fn() };
  let rows: WldaLetter[];

  beforeEach(() => {
    jest.clearAllMocks();
    irService.getDropdownMenus.mockReturnValue(of({}));
    wlda.getPrewaps.mockReturnValue(of([]));
    wlda.getLetters.mockImplementation(() => of(rows));
    wlda.getLetter.mockImplementation((_prewapSeq: number, ltrId: number) => of(rows.find(item => item.ltrId === ltrId) as WldaLetter));
    wlda.updateLetter.mockImplementation((prewapSeq: number, ltrId: number, payload: Partial<WldaLetter>) => {
      rows = rows.map(item => (item.ltrId === ltrId ? { ...item, ...payload } : item));
      return of({ prewapSeq, ltrId });
    });
    wlda.deleteLetter.mockReturnValue(of(undefined));
    s3.search.mockReturnValue(of({ objects: [] }));
    sap.getWorkflowStatus.mockReturnValue(of(sapStatus('In Process')));
    TestBed.configureTestingModule({
      providers: [
        WldaStore,
        { provide: WldaService, useValue: wlda },
        { provide: WwellIrService, useValue: irService },
        { provide: SapService, useValue: sap },
        { provide: S3Service, useValue: s3 },
        { provide: AuthStore, useValue: { networkId: () => 'jdoe' } },
      ],
    });
  });

  const open = (extra: Partial<WldaLetter> = {}) => {
    rows = [letter(1, extra)];
    const store = TestBed.inject(WldaStore);
    store.select(wldaKey(rows[0]));
    return store;
  };

  const approval = (...responses: (string | null)[]) => ({
    ...sapStatus('Approved'),
    approval_chain: responses.map((response, index) => ({
      level: `0${index}`, received_date: '2026-09-16', received_time: '', approver_network_id: null, approver_name: 'A', approver_title: 'Manager',
      approver_category: 'Approver', response_date: response ? '2026-09-17' : '0000-00-00', response_time: '', response,
    })),
  });

  it('saves APPROVED, with the date, only once every step is approved', () => {
    sap.getWorkflowStatus.mockReturnValue(of(approval('APPROVED', 'APPROVED')));

    open();

    expect(rows[0]).toMatchObject({ sapWfStatus: 'APPROVED', sapWfAprvDt: '2026-09-17' });
  });

  it.each(['Approved', 'APPROVED'])('does not mark the letter approved in the database for "%s" with an unfinished step', text => {
    sap.getWorkflowStatus.mockReturnValue(of({ ...approval('APPROVED', null), header: sapStatus(text).header }));

    open();

    expect(rows[0]).toMatchObject({ sapWfStatus: 'Approved', sapWfAprvDt: null });
  });

  it('refuses to delete a letter whose approval is still active in SAP', () => {
    const store = open();

    store.deleteLetter();

    expect(wlda.deleteLetter).not.toHaveBeenCalled();
  });

  it('deletes a letter once SAP has closed its workflow', () => {
    sap.getWorkflowStatus.mockReturnValue(of(sapStatus('Recalled')));
    const store = open();

    store.deleteLetter();

    expect(wlda.deleteLetter).toHaveBeenCalledWith(5, 1);
  });

  it('reads, saves and returns SAP\'s latest status for a download', async () => {
    const store = open();
    sap.getWorkflowStatus.mockReturnValue(of(approval('APPROVED')));

    const latest = await store.syncApprovalStatus(store.selectedLetter() as WldaLetter);

    expect(latest.letter.sapWfStatus).toBe('APPROVED');
    expect(latest.chain.map(step => step.status)).toEqual(['approved']);
    expect(rows[0].sapWfStatus).toBe('APPROVED');
  });

  it('still allows the download, with what is on screen, when SAP cannot be reached', async () => {
    const store = open();
    sap.getWorkflowStatus.mockReturnValue(throwError(() => new Error('down')));

    const latest = await store.syncApprovalStatus(store.selectedLetter() as WldaLetter);

    expect(latest.letter.sapWfStatus).toBe('In Process');
  });

  it('reads SAP only once after a submit and keeps the status it read', async () => {
    const store = open({ sapWfId: null, sapWfStatus: 'Draft' });
    irService.getNextSapWorkflowSeq.mockReturnValue(of(7));
    sap.trigger.mockReturnValue(of({ message: 'ok' }));
    sap.getWorkflowStatus.mockReturnValue(of(sapStatus('Pending Approval')));

    store.submitLetter();
    await new Promise(resolve => setTimeout(resolve, 300));

    expect(sap.getWorkflowStatus).toHaveBeenCalledTimes(1);
    expect(store.selectedLetter()).toMatchObject({ sapWfId: 7, sapWfStatus: 'Pending Approval' });
    expect(store.sapProgress()).toBeNull();
  });

  it('loads the distribution list from the lookup menu', () => {
    irService.getDropdownMenus.mockReturnValue(of({ wlda_distribution_menu: ['Manager, APED, R-E3895, Abqaiq', 'PE Well Files, R-3895, Abqaiq'], ir_completion_menu: ['Open Hole'] }));

    const store = open();

    expect(store.distribution()).toEqual(['Manager, APED, R-E3895, Abqaiq', 'PE Well Files, R-3895, Abqaiq']);
  });

  it('still loads the letters when the distribution lookup fails', () => {
    irService.getDropdownMenus.mockReturnValue(throwError(() => new Error('down')));

    const store = open();

    expect(store.distribution()).toEqual([]);
    expect(store.letters()).toHaveLength(1);
  });
});
