import { TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { WWELL_SAP_ACTIVITY } from '../../wwell-sap-progress.config';
import { WwellApprovalPillComponent } from './wwell-approval-pill.component';

describe('WwellApprovalPillComponent - loader while SAP is still working', () => {
  const render = (activity: string | null) => {
    TestBed.configureTestingModule({ imports: [NoopAnimationsModule] });
    const fixture = TestBed.createComponent(WwellApprovalPillComponent);
    fixture.componentRef.setInput('approval', { sapWfId: 6, chain: [] });
    fixture.componentRef.setInput('activity', activity);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('spins in the pill and its refresh button', () => {
    const root = render(WWELL_SAP_ACTIVITY.recalling);

    expect(root.querySelector('.approval-pill mat-spinner')).not.toBeNull();
    expect(root.querySelector('.approval-pill')?.getAttribute('aria-busy')).toBe('true');
    expect(root.querySelector('.approval-refresh-btn .approval-spin')).not.toBeNull();
  });

  it('shows the progress ring when nothing is running', () => {
    const root = render(null);

    expect(root.querySelector('.approval-pill mat-spinner')).toBeNull();
    expect(root.querySelector('.approval-pill-ring')).not.toBeNull();
  });
});
