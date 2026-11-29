import { Injectable, inject, signal } from '@angular/core';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { ScreenLoaderComponent } from './screen-loader.component';

/** A full-screen loader that blocks clicks and the keyboard until `hide()`; Esc and backdrop clicks do not close it. */
@Injectable({ providedIn: 'root' })
export class ScreenLoaderService {
  private readonly dialog = inject(MatDialog);
  private readonly message = signal('');
  private ref: MatDialogRef<ScreenLoaderComponent> | null = null;

  /** Opens the loader, or only changes its message when it is already open. */
  show(message: string): void {
    this.message.set(message);
    this.ref ??= this.dialog.open(ScreenLoaderComponent, {
      data: this.message.asReadonly(),
      disableClose: true,
      closeOnNavigation: false,
      autoFocus: 'dialog',
      width: '360px',
      maxWidth: '94vw',
      ariaLabel: 'Please wait',
      panelClass: 'screen-loader-panel',
    });
  }

  hide(): void {
    this.ref?.close();
    this.ref = null;
  }
}
