import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { ICellRendererAngularComp } from 'ag-grid-angular';
import { ICellRendererParams } from 'ag-grid-community';
import { WldaGridRow } from '../wlda.util';

/** The grid's Edit / Delete icons. The grid's own cellClicked reads `data-action`, so a button click never also
 *  opens the row. */
@Component({
  selector: 'app-wlda-actions-cell',
  standalone: true,
  imports: [MatButtonModule, MatIconModule],
  template: `
    <button type="button" mat-icon-button class="wlda-act" data-action="edit" title="Edit" [attr.aria-label]="'Edit ' + code()">
      <mat-icon>edit</mat-icon>
    </button>
    <button type="button" mat-icon-button class="wlda-act wlda-act--danger" data-action="delete" title="Delete" [attr.aria-label]="'Delete ' + code()">
      <mat-icon>delete</mat-icon>
    </button>
  `,
  styles: `
    :host { display: flex; align-items: center; justify-content: center; gap: 0.25rem; height: 100%; }
    .wlda-act { width: 30px; height: 30px; padding: 0; line-height: 30px; color: var(--wp-muted); }
    .wlda-act mat-icon { width: 18px; height: 18px; font-size: 18px; line-height: 18px; }
    .wlda-act:hover { color: var(--wp-accent); }
    .wlda-act--danger:hover { color: var(--wp-danger); }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WldaActionsCellComponent implements ICellRendererAngularComp {
  protected readonly code = signal('');

  agInit(params: ICellRendererParams<WldaGridRow>): void {
    this.code.set(params.data?.code ?? '');
  }

  refresh(params: ICellRendererParams<WldaGridRow>): boolean {
    this.agInit(params);
    return true;
  }
}
