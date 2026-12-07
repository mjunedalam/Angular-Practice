import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { DomSanitizer, SafeUrl } from '@angular/platform-browser';
import { filter, merge } from 'rxjs';
import { WldaStore } from '../store/wlda.store';

export interface WldaUploadDialogData {
  /** Passed in rather than injected, like the IR dialog: the store may be provided below the root injector. */
  readonly store: InstanceType<typeof WldaStore>;
  readonly files: readonly File[];
  /** True for a saved letter (uploads now); false while creating, where the files wait for Create. */
  readonly canUpload: boolean;
}

interface UploadRow {
  readonly id: number;
  readonly file: File;
  readonly sizeLabel: string;
  readonly typeLabel: string;
  readonly isPdf: boolean;
  readonly previewUrl: SafeUrl | null;
  readonly state: 'ready' | 'uploading' | 'done' | 'error';
  readonly percent: number;
  readonly error: string | null;
}

/** How long the success state stays up before the dialog closes itself. */
const SUCCESS_LINGER_MS = 900;

/**
 * One list of every file just picked. Each can be uploaded on its own or removed, or all uploaded together;
 * a new letter stages them for the Create click instead. Cancel, Esc and backdrop drop what is still waiting.
 * Same look as the IR attachment dialog, whose stylesheet it shares.
 */
@Component({
  selector: 'app-wlda-upload-dialog',
  standalone: true,
  imports: [MatButtonModule, MatDialogModule, MatIconModule, MatProgressBarModule],
  templateUrl: './wlda-upload-dialog.component.html',
  styleUrls: [
    '../../wwell-ir/wwell-ir-attachment-upload-dialog/wwell-ir-attachment-upload-dialog.component.scss',
    './wlda-upload-dialog.component.scss',
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WldaUploadDialogComponent {
  private readonly data = inject<WldaUploadDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<WldaUploadDialogComponent>);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly destroyRef = inject(DestroyRef);
  private readonly objectUrls: string[] = [];

  protected readonly canUpload = this.data.canUpload;
  protected readonly rows = signal<readonly UploadRow[]>(this.data.files.map((file, id) => this.toRow(file, id)));
  protected readonly isBusy = computed(() => this.rows().some(row => row.state === 'uploading'));
  protected readonly waiting = computed(() => this.rows().filter(row => row.state === 'ready' || row.state === 'error'));
  protected readonly doneCount = computed(() => this.rows().filter(row => row.state === 'done').length);

  constructor() {
    this.destroyRef.onDestroy(() => this.objectUrls.forEach(url => URL.revokeObjectURL(url)));

    this.dialogRef.disableClose = true;
    merge(this.dialogRef.backdropClick(), this.dialogRef.keydownEvents().pipe(filter(event => event.key === 'Escape')))
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.close());

    // Nothing left to decide: every listed file is stored (or the list was emptied).
    effect(onCleanup => {
      if (this.waiting().length > 0 || this.isBusy()) return;
      const timer = setTimeout(() => this.dialogRef.close(), this.doneCount() > 0 ? SUCCESS_LINGER_MS : 0);
      onCleanup(() => clearTimeout(timer));
    });
  }

  protected upload(row: UploadRow): void {
    if (row.state === 'uploading' || row.state === 'done') return;
    if (!this.canUpload) {
      this.stage(row);
      return;
    }
    this.patchRow(row.id, { state: 'uploading', percent: 0, error: null });
    // Not cut off when the dialog goes: a started upload finishes and is listed on the letter.
    this.data.store.uploadLetterFile(row.file).subscribe({
      next: percent => this.patchRow(row.id, { percent }),
      error: (err: Error) => this.patchRow(row.id, { state: 'error', error: err.message }),
      complete: () => this.patchRow(row.id, { state: 'done' }),
    });
  }

  protected uploadAll(): void {
    this.waiting().forEach(row => this.upload(row));
  }

  protected remove(row: UploadRow): void {
    this.rows.update(rows => rows.filter(item => item.id !== row.id));
  }

  protected close(): void {
    if (!this.isBusy()) this.dialogRef.close();
  }

  /** New letter: the file is added to the draft and uploads when the letter is created. */
  private stage(row: UploadRow): void {
    const draft = this.data.store.draft();
    if (!draft) return;
    this.data.store.patchDraft({ files: [...draft.files, row.file] });
    this.patchRow(row.id, { state: 'done' });
  }

  private patchRow(id: number, patch: Partial<UploadRow>): void {
    this.rows.update(rows => rows.map(row => (row.id === id ? { ...row, ...patch } : row)));
  }

  private toRow(file: File, id: number): UploadRow {
    const url = file.type.startsWith('image/') ? URL.createObjectURL(file) : null;
    if (url) this.objectUrls.push(url);
    return {
      id,
      file,
      sizeLabel: formatBytes(file.size),
      typeLabel: file.name.split('.').pop()?.toUpperCase() ?? 'FILE',
      isPdf: file.type === 'application/pdf',
      previewUrl: url ? this.sanitizer.bypassSecurityTrustUrl(url) : null,
      state: 'ready',
      percent: 0,
      error: null,
    };
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
