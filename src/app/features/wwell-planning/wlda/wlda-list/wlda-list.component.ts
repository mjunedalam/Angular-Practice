import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { AgGridAngular } from 'ag-grid-angular';
import { CellClickedEvent, CellKeyDownEvent, FullWidthCellKeyDownEvent } from 'ag-grid-community';
import { WldaGridRow } from '../wlda.util';
import { WLDA_GRID_COLUMNS, WLDA_GRID_DEFAULT_COLUMN, WLDA_GRID_THEME } from './wlda-list.config';

/** The WLDA landing page: every letter in one grid, filterable on any column. */
@Component({
  selector: 'app-wlda-list',
  standalone: true,
  imports: [AgGridAngular, MatButtonModule, MatIconModule],
  templateUrl: './wlda-list.component.html',
  styleUrl: './wlda-list.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WldaListComponent {
  readonly rows = input.required<WldaGridRow[]>();
  readonly loading = input(false);
  readonly loadError = input<string | null>(null);

  /** The row's `key` of the letter to open, edit or delete. */
  readonly view = output<string>();
  readonly edit = output<string>();
  readonly remove = output<string>();
  readonly create = output<void>();
  readonly retry = output<void>();

  protected readonly search = signal('');
  protected readonly columns = WLDA_GRID_COLUMNS;
  protected readonly defaultColumn = WLDA_GRID_DEFAULT_COLUMN;
  protected readonly theme = WLDA_GRID_THEME;
  protected readonly rowId = (params: { data: WldaGridRow }): string => params.data.key;

  protected onSearch(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
  }

  protected onCellClicked(event: CellClickedEvent<WldaGridRow>): void {
    const key = event.data?.key;
    if (!key) return;
    if (event.column.getColId() !== 'actions') {
      this.view.emit(key);
      return;
    }
    const action = (event.event?.target as HTMLElement | null)?.closest<HTMLElement>('[data-action]')?.dataset['action'];
    if (action === 'edit') this.edit.emit(key);
    else if (action === 'delete') this.remove.emit(key);
  }

  /** Enter on a focused cell opens the letter; the action buttons handle their own Enter. */
  protected onCellKeyDown(event: CellKeyDownEvent<WldaGridRow> | FullWidthCellKeyDownEvent<WldaGridRow>): void {
    const pressed = event.event as KeyboardEvent | null | undefined;
    if (pressed?.key !== 'Enter' || (pressed.target as HTMLElement).closest('[data-action]')) return;
    if (event.data) this.view.emit(event.data.key);
  }
}
