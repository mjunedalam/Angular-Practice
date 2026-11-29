import { ChangeDetectionStrategy, Component, Signal, ViewEncapsulation, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

/** The content of the blocking screen loader — opened only through ScreenLoaderService. */
@Component({
  selector: 'app-screen-loader',
  standalone: true,
  imports: [MatDialogModule, MatProgressSpinnerModule],
  template: `
    <div class="screen-loader" role="status" aria-live="assertive">
      <mat-spinner diameter="44" />
      <p class="screen-loader__message">{{ message() }}</p>
      <p class="screen-loader__hint">This can take a few minutes. Please don't close this page.</p>
    </div>
  `,
  // The dialog overlay sits outside the pages' Material theme, so the colours come from the app's theme variables.
  styles: `
    .screen-loader-panel .mat-mdc-dialog-surface { background: var(--wp-surface, #fff); color: var(--wp-ink, #0f172a); }
    .screen-loader { display: flex; flex-direction: column; align-items: center; gap: 14px; padding: 28px 24px; text-align: center; }
    .screen-loader .mat-mdc-progress-spinner circle { stroke: var(--wp-accent-fill, #2563eb); }
    .screen-loader__message { margin: 0; font-size: 15px; font-weight: 600; }
    .screen-loader__hint { margin: 0; font-size: 12px; opacity: 0.7; }
  `,
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScreenLoaderComponent {
  protected readonly message = inject<Signal<string>>(MAT_DIALOG_DATA);
}
