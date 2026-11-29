import { TestBed } from '@angular/core/testing';
import { WWELL_SAP_ACTIVITY, WWELL_SAP_ACTIVITY_HINT } from '../../wwell-sap-progress.config';
import { WwellApprovalWorkflowCardComponent } from './wwell-approval-workflow-card.component';

describe('WwellApprovalWorkflowCardComponent - loader while SAP is still working', () => {
  const render = (inputs: { loading?: boolean; activity?: string | null; sapWfId?: number | null }) => {
    const fixture = TestBed.createComponent(WwellApprovalWorkflowCardComponent);
    fixture.componentRef.setInput('ir', { sapWfId: inputs.sapWfId === undefined ? 6 : inputs.sapWfId, chain: [] });
    fixture.componentRef.setInput('loading', inputs.loading ?? false);
    fixture.componentRef.setInput('activity', inputs.activity ?? null);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    return {
      strip: root.querySelector('.approval-card__activity'),
      refresh: root.querySelector<HTMLButtonElement>('[aria-label="Refresh approval status"]'),
      text: root.textContent ?? '',
    };
  };

  it('runs a progress bar over the timeline and spins the button while the status is being read', () => {
    const { strip, refresh } = render({ loading: true });

    expect(strip?.querySelector('mat-progress-bar')).not.toBeNull();
    expect(strip?.textContent).toContain(WWELL_SAP_ACTIVITY.reading);
    expect(strip?.textContent).toContain(WWELL_SAP_ACTIVITY_HINT);
    expect(refresh?.disabled).toBe(true);
    expect(refresh?.getAttribute('aria-busy')).toBe('true');
    expect(refresh?.querySelector('.approval-card__spin')).not.toBeNull();
  });

  it('keeps the loader running while a recall waits for SAP', () => {
    const { strip, refresh } = render({ activity: WWELL_SAP_ACTIVITY.recalling });

    expect(strip?.textContent).toContain(WWELL_SAP_ACTIVITY.recalling);
    expect(refresh?.querySelector('.approval-card__spin')).not.toBeNull();
    expect(refresh?.disabled).toBe(true);
  });

  it('shows the loader while a not-yet-submitted record is being submitted', () => {
    const { strip, text } = render({ sapWfId: null, activity: WWELL_SAP_ACTIVITY.submitting });

    expect(strip?.textContent).toContain(WWELL_SAP_ACTIVITY.submitting);
    expect(text).not.toContain('Not yet submitted');
    expect(text).not.toContain('Submit this record');
  });

  it('allows no second request while reopening', () => {
    expect(render({ activity: WWELL_SAP_ACTIVITY.reopening }).refresh?.disabled).toBe(true);
  });

  it('is still when nothing is running', () => {
    const { strip, refresh } = render({});

    expect(strip).toBeNull();
    expect(refresh?.disabled).toBe(false);
    expect(refresh?.querySelector('.approval-card__spin')).toBeNull();
  });
});
