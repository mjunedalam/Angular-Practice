import { IntegratedRequirement } from '@models/wwell-planning/integrated-requirement.model';
import { statusOfLetter } from '../wlda/wlda.util';
import {
  irBadgeMeta,
  isSapWorkflowRecalled,
  isSapWorkflowResubmittable,
  isSapWorkflowTerminal,
} from '../wwell-ir/wwell-ir.config';
import { isWwellRecallPending } from './wwell-sap-progress.config';

describe('"Recall Pending" is not a recalled workflow', () => {
  it('is recognised as pending', () => {
    expect(isWwellRecallPending(' recall pending ')).toBe(true);
    expect(isWwellRecallPending('Recalled')).toBe(false);
    expect(isWwellRecallPending(null)).toBe(false);
  });

  it('is neither recalled, closed nor open for resubmission', () => {
    expect(isSapWorkflowRecalled('Recall Pending')).toBe(false);
    expect(isSapWorkflowTerminal('Recall Pending')).toBe(false);
    expect(isSapWorkflowResubmittable('Recall Pending')).toBe(false);
  });

  it('leaves SAP\'s own "Recalled" text working', () => {
    expect(isSapWorkflowRecalled('Recalled')).toBe(true);
    expect(isSapWorkflowTerminal('Recalled')).toBe(true);
    expect(isSapWorkflowResubmittable('Recalled')).toBe(true);
  });

  it('is not shown as a rejected badge on an IR', () => {
    const ir = { status: 'in-progress', sapWfStatusText: 'Recall Pending', chain: [] } as unknown as IntegratedRequirement;
    const rejected = { ...ir, sapWfStatusText: 'Rejected' } as IntegratedRequirement;

    expect(irBadgeMeta(ir).label).toBe('Recall Pending');
    expect(irBadgeMeta(ir).bg).not.toBe(irBadgeMeta(rejected).bg);
  });

  it('keeps a WLDA letter with the submitted letters, not the rejected ones', () => {
    expect(statusOfLetter({ sapWfStatus: 'Recall Pending' })).toBe('submitted');
    expect(statusOfLetter({ sapWfStatus: 'Recalled' })).toBe('rejected');
  });
});
