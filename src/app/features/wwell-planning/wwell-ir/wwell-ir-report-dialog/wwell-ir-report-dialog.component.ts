import { ChangeDetectionStrategy, Component, ViewEncapsulation, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { WwellIrReportAudience } from '../wwell-ir-attachments.config';

export interface WwellIrReportDialogData {
  readonly code: string;
  /** The Ministry report needs its own location map attached. */
  readonly hasMinistryMap: boolean;
}

/** Asks who the IR report is for. Closes with the choice, or with nothing when cancelled. */
@Component({
  selector: 'app-wwell-ir-report-dialog',
  standalone: true,
  imports: [MatButtonModule, MatDialogModule, MatFormFieldModule, MatIconModule, MatSelectModule],
  templateUrl: './wwell-ir-report-dialog.component.html',
  styleUrl: './wwell-ir-report-dialog.component.scss',
  // The dropdown panel is rendered into <body>, outside the component's own styles.
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WwellIrReportDialogComponent {
  protected readonly data = inject<WwellIrReportDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject<MatDialogRef<WwellIrReportDialogComponent, WwellIrReportAudience>>(MatDialogRef);

  protected readonly audience = signal<WwellIrReportAudience>('aramco');

  protected download(): void {
    this.dialogRef.close(this.audience());
  }

  protected cancel(): void {
    this.dialogRef.close();
  }
}
