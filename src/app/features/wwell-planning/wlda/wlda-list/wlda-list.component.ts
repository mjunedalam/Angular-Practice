import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { AgGridAngular } from 'ag-grid-angular';
import { CellClickedEvent, CellKeyDownEvent, FullWidthCellKeyDownEvent, PaginationChangedEvent } from 'ag-grid-community';
import { WldaGridRow } from '../wlda.util';
import {
  WLDA_GRID_COLUMNS,
  WLDA_GRID_DEFAULT_COLUMN,
  WLDA_GRID_PAGE_SIZE_KEY,
  WLDA_GRID_PAGE_SIZES,
  WLDA_GRID_THEME,
  wldaGridHeight,
} from './wlda-list.config';

/** The rows per page the user last chose, else the first option. */
function savedPageSize(): number {
  const saved = Number(localStorage.getItem(WLDA_GRID_PAGE_SIZE_KEY));
  return WLDA_GRID_PAGE_SIZES.includes(saved) ? saved : WLDA_GRID_PAGE_SIZES[0]!;
}

/** The WLDA landing page: every letter in one grid, with one search across all columns. */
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
  protected readonly pageSizes = WLDA_GRID_PAGE_SIZES;
  protected readonly pageSize = savedPageSize();
  protected readonly gridHeight = signal(wldaGridHeight(0));
  /** The grid ends at the pager, so its menus need the whole page to open downwards instead of over the rows. */
  protected readonly popupParent = document.body;
  protected readonly rowId = (params: { data: WldaGridRow }): string => params.data.key;

  protected onPaginationChanged(event: PaginationChangedEvent<WldaGridRow>): void {
    const size = event.api.paginationGetPageSize();
    if (event.newPageSize) localStorage.setItem(WLDA_GRID_PAGE_SIZE_KEY, String(size));
    const rowsLeft = event.api.getDisplayedRowCount() - event.api.paginationGetCurrentPage() * size;
    this.gridHeight.set(wldaGridHeight(Math.max(0, Math.min(size, rowsLeft))));
  }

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
