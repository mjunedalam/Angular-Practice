import { IntegratedRequirement } from '@models/wwell-planning/integrated-requirement.model';
import { statusOfLetter } from '../wlda/wlda.util';
import {
  irBadgeMeta,
  isSapWorkflowResubmittable,
  isSapWorkflowTerminal,
} from '../wwell-ir/wwell-ir.config';

describe('recall statuses', () => {
  it.each(['Recalled', 'In Process', 'Recall Pending'])('labels an IR with SAP\'s own text "%s"', sapWfStatusText => {
    const ir = { status: 'in-progress', sapWfStatusText, chain: [] } as unknown as IntegratedRequirement;

    expect(irBadgeMeta(ir).label).toBe(sapWfStatusText);
  });

  it('treats "Recalled" as closed and open for resubmission', () => {
    expect(isSapWorkflowTerminal('Recalled')).toBe(true);
    expect(isSapWorkflowResubmittable('Recalled')).toBe(true);
    expect(statusOfLetter({ sapWfStatus: 'Recalled' })).toBe('rejected');
  });

  it('treats a pending recall as a workflow that is still open', () => {
    expect(isSapWorkflowTerminal('Recall Pending')).toBe(false);
    expect(isSapWorkflowResubmittable('Recall Pending')).toBe(false);
    expect(statusOfLetter({ sapWfStatus: 'Recall Pending' })).toBe('submitted');
  });
});
