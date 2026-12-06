import { ApprovalChainStep } from '@models/wwell-planning/wwell-planning.model';
import { WldaLetter } from '@models/wwell-planning/wlda.model';
import { WLDA_STATUS_META } from './wlda.config';
import { WLDA_EMPTY_DRAFT, hasLiveWldaWorkflow, statusOfLetter, wldaBadgeMeta, findPlanForWell, draftOfLetter, isWldaDraftDirty, toWldaCreatePayload, toWldaUpdatePayload, validateWldaDraft, viewOfDraft, viewOfLetter, wldaS3Prefix, wldaWellName } from './wlda.util';

const plan = { prewapSeq: 5001, wPrimHid: 'HAIL', wNum: '601', wellType: null, targetDpth: 3000, targetForm: null, gospAreaPlant: null, svUtmZn: 38 };

describe('wlda.util', () => {
  const valid = {
    ...WLDA_EMPTY_DRAFT,
    waterWellName: 'HAIL-601',
    field: 'HAIL',
    wellNumber: '601',
    reservoir: 'UER',
    wellType: 'Drilling Water Supply',
    totalDepth: '3000',
    svXutmCord: '512345.67', svYutmCord: '2712345.5', svUtmZn: '38', ltrRmks: 'r' };

  it('requires every starred field when creating', () => {
    const errors = validateWldaDraft(WLDA_EMPTY_DRAFT);
    expect(errors).toContain('Water Well Name is required.');
    expect(errors).toContain('Total Depth is required.');
    expect(errors).toContain('East (X) is required.');
  });

  it('requires only the plan and remarks when editing, where the well and location are locked', () => {
    expect(validateWldaDraft(WLDA_EMPTY_DRAFT, 'edit')).toEqual(['This letter has no pre-well plan.', 'Remarks is required.']);
    expect(validateWldaDraft({ ...WLDA_EMPTY_DRAFT, prewapSeq: 5001, ltrRmks: 'r' }, 'edit')).toEqual([]);
    expect(validateWldaDraft({ ...WLDA_EMPTY_DRAFT, prewapSeq: 5001, ltrRmks: '  ' }, 'edit')).toEqual(['Remarks is required.']);
  });

  it('accepts a fully valid draft that matches a plan', () => {
    expect(validateWldaDraft(valid, 'create', plan)).toEqual([]);
  });

  it('explains when no plan matches the typed field and well number', () => {
    expect(validateWldaDraft(valid, 'create', null)).toEqual(['No pre-well plan exists for HAIL 601 — link a water well above.']);
  });

  it('matches a plan on field code and well number, ignoring case and spaces', () => {
    const plans = [plan, { ...plan, prewapSeq: 5002, wNum: '602' }];
    expect(findPlanForWell(plans, ' hail ', '602')?.prewapSeq).toBe(5002);
    expect(findPlanForWell(plans, 'HAIL', '999')).toBeNull();
    expect(findPlanForWell(plans, '', '601')).toBeNull();
  });

  it('rejects coordinates over the column precision', () => {
    const errors = validateWldaDraft({ ...valid, svXutmCord: '1000000', svYutmCord: '1.234' }, 'create', plan);
    expect(errors).toHaveLength(2);
  });

  it('rejects a zone outside 1-60', () => {
    expect(validateWldaDraft({ ...valid, svUtmZn: '61' }, 'create', plan)).toHaveLength(1);
  });

  it('counts remarks in UTF-8 bytes', () => {
    expect(validateWldaDraft({ ...valid, ltrRmks: 'ع'.repeat(1001) }, 'create', plan)).toHaveLength(1);
  });

  it('builds a payload with nulls for blanks and a Draft SAP status', () => {
    expect(toWldaCreatePayload({ ...valid, svYutmCord: '', ltrRmks: '  ' })).toEqual({
      svXutmCord: 512345.67,
      svYutmCord: null,
      svUtmZn: 38,
      ltrRmks: null,
      sapWfId: null,
      sapWfStatus: 'Draft',
      sapWfAprvDt: null,
      cathodicProtectFlg: 'N',
    });
  });

  it('sends a ticked Cathodic Protection as Y', () => {
    expect(toWldaCreatePayload({ ...valid, cathodicProtection: true }).cathodicProtectFlg).toBe('Y');
  });

  it('builds the S3 prefix and well name', () => {
    expect(wldaS3Prefix(5001, 7)).toBe('wlda-letters/prewap-5001/ltr-7');
    expect(wldaWellName({ wPrimHid: 'HAIL', wNum: '601' })).toBe('HAIL 601');
  });
});

describe('wlda.util edit helpers', () => {
  const letter = {
    prewapSeq: 5001, ltrId: 7, svXutmCord: 512345.67, svYutmCord: 2712345.5, svUtmZn: 38, ltrRmks: 'old',
    sapWfId: 9, sapWfStatus: 'APPROVED', sapWfAprvDt: '2026-02-25', epCrDataDt: null, epCrDataCd: null,
    wPrimHid: 'HAIL', wNum: '601', wellType: null, targetDpth: 3000, targetForm: null, gospAreaPlant: null, currentFlg: 'Y', cathodicProtectFlg: 'Y',
  };

  it.each([['Y', true], ['N', false], [null, null]])('ticks the saved letter from its cathodic flag %s', (cathodicProtectFlg, ticked) => {
    expect(viewOfLetter({ ...letter, cathodicProtectFlg }, []).cathodic).toBe(ticked);
  });

  it('shows the saved cathodic choice on the edit form', () => {
    expect(draftOfLetter(letter).cathodicProtection).toBe(true);
    expect(draftOfLetter({ ...letter, cathodicProtectFlg: null }).cathodicProtection).toBe(false);
    expect(isWldaDraftDirty(draftOfLetter(letter), letter)).toBe(false);
  });

  it('echoes the SAP columns back on update so the proc does not wipe them', () => {
    const payload = toWldaUpdatePayload({ ...draftOfLetter(letter), ltrRmks: 'new' }, letter);
    expect(payload).toEqual({ ltrRmks: 'new', sapWfId: 9, sapWfStatus: 'APPROVED', sapWfAprvDt: '2026-02-25', cathodicProtectFlg: 'Y' });
  });

  it('is dirty only after a real change', () => {
    const draft = draftOfLetter(letter);
    expect(isWldaDraftDirty(draft, letter)).toBe(false);
    expect(isWldaDraftDirty({ ...draft, ltrRmks: 'changed' }, letter)).toBe(true);
    expect(isWldaDraftDirty({ ...draft, removedKeys: ['k'] }, letter)).toBe(true);
  });

  it('prints the lookup distribution list on a saved letter and on an unsaved draft', () => {
    const recipients = ['Manager, APED, R-E3895, Abqaiq', 'PE Well Files, R-3895, Abqaiq'];
    expect(viewOfLetter(letter, [], null, [], recipients).distribution).toEqual(recipients);
    expect(viewOfDraft(WLDA_EMPTY_DRAFT, null, recipients).distribution).toEqual(recipients);
  });

  it('has no distribution until the lookup list is loaded', () => {
    expect(viewOfLetter(letter, []).distribution).toEqual([]);
  });

  it('hides removed stored files and appends pending ones while editing', () => {
    const stored = [
      { key: 'a', name: 'a.pdf', pendingIndex: null },
      { key: 'b', name: 'b.pdf', pendingIndex: null },
    ];
    const draft = { ...draftOfLetter(letter), removedKeys: ['a'], files: [new File(['x'], 'c.pdf')] };
    expect(viewOfLetter(letter, stored, draft).attachments.map(file => file.name)).toEqual(['b.pdf', 'c.pdf']);
  });
});

describe('wlda.util SAP status, same rules as the IR', () => {
  const row = (sapWfStatus: string | null, sapWfId: number | null = 6) => ({ prewapSeq: 5, ltrId: 1, sapWfId, sapWfStatus }) as WldaLetter;
  const steps = (...statuses: ApprovalChainStep['status'][]): ApprovalChainStep[] =>
    statuses.map(status => ({ role: 'Manager', name: 'A', status, date: null }));

  it.each(['In Process', 'Pending Approval', 'Recall Pending', 'Recalled', 'Rejected'])('labels the letter with SAP\'s own text "%s"', text => {
    expect(wldaBadgeMeta(row(text)).label).toBe(text);
  });

  it('keeps Draft and a fully approved letter on their own labels', () => {
    expect(wldaBadgeMeta(row('Draft', null))).toEqual(WLDA_STATUS_META.draft);
    expect(wldaBadgeMeta(row('APPROVED'), steps('approved'))).toEqual(WLDA_STATUS_META.approved);
  });

  it.each(['APPROVED', 'Approved by VP'])('reads "%s" as approved', text => {
    expect(statusOfLetter(row(text))).toBe('approved');
  });

  it.each(['Pending Approval', 'Disapproved', 'Not Approved'])('does not read "%s" as approved', text => {
    expect(statusOfLetter(row(text))).not.toBe('approved');
  });

  it('shows SAP\'s text in amber and prints no APPROVED stamp while a step is unfinished', () => {
    const chain = steps('approved', 'in-progress');

    expect(wldaBadgeMeta(row('Approved'), chain).label).toBe('Approved');
    expect(wldaBadgeMeta(row('Approved'), chain).color).not.toBe(WLDA_STATUS_META.approved.color);
    expect(viewOfLetter(row('Approved'), [], null, chain).status).toBe('submitted');
    expect(viewOfLetter(row('APPROVED'), [], null, steps('approved')).status).toBe('approved');
  });

  it.each(['In Process', 'In Progress', 'Recall Pending', null])('counts a "%s" workflow as still active in SAP', text => {
    expect(hasLiveWldaWorkflow(row(text))).toBe(true);
  });

  it.each(['Recalled', 'Rejected', 'Cancelled', 'APPROVED'])('counts a "%s" workflow as closed', text => {
    expect(hasLiveWldaWorkflow(row(text))).toBe(false);
  });

  it('has no active workflow before submission', () => {
    expect(hasLiveWldaWorkflow(row('Draft', null))).toBe(false);
  });
});
