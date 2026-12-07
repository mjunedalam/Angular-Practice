import { ColDef, themeQuartz } from 'ag-grid-community';
import { WldaGridRow } from '../wlda.util';
import { WldaActionsCellComponent } from './wlda-actions-cell.component';

const ROW_HEIGHT = 44;
const HEADER_HEIGHT = 48;
const PAGER_HEIGHT = 48;
/** Room kept for the "no letters" message when there are no rows. */
const EMPTY_ROWS = 3;

/** The height that fits `rows` exactly, borders included, so the pager sits right under the last one. */
export function wldaGridHeight(rows: number): number {
  return HEADER_HEIGHT + (rows || EMPTY_ROWS) * ROW_HEIGHT + PAGER_HEIGHT + 3;
}

export const WLDA_GRID_THEME = themeQuartz.withParams({
  accentColor: 'var(--wp-accent)',
  backgroundColor: 'var(--wp-surface)',
  foregroundColor: 'var(--wp-text)',
  headerBackgroundColor: 'var(--wp-surface-alt)',
  borderColor: 'var(--wp-line)',
  rowHoverColor: 'var(--wp-accent-soft)',
  fontFamily: 'inherit',
  fontSize: 14.5,
  headerFontSize: 12,
  headerFontWeight: 700,
  headerTextColor: 'var(--wp-muted)',
  rowHeight: ROW_HEIGHT,
  headerHeight: HEADER_HEIGHT,
  paginationPanelHeight: PAGER_HEIGHT,
  cellHorizontalPaddingScale: 0.6,
});

export const WLDA_GRID_PAGE_SIZES = [10, 25, 50, 100];
/** Where the user's own rows-per-page choice is kept, so it stays their default. */
export const WLDA_GRID_PAGE_SIZE_KEY = 'wlda.grid.pageSize';

export const WLDA_GRID_DEFAULT_COLUMN: ColDef<WldaGridRow> = {
  sortable: true,
  resizable: true,
  flex: 1,
  minWidth: 96,
};

export const WLDA_GRID_COLUMNS: ColDef<WldaGridRow>[] = [
  { field: 'code', headerName: 'Letter', pinned: 'left', flex: 0, width: 104, cellStyle: { color: 'var(--wp-accent)', fontWeight: '650' } },
  { field: 'wellName', headerName: 'Water Well', minWidth: 112, cellStyle: { fontWeight: '600' } },
  { field: 'field', headerName: 'Field', minWidth: 72 },
  { field: 'wellNumber', headerName: 'Well No.', minWidth: 86 },
  { field: 'wellType', headerName: 'Well Type', minWidth: 120 },
  { field: 'reservoir', headerName: 'Reservoir', minWidth: 112 },
  { field: 'totalDepth', headerName: 'Depth (ft)', minWidth: 90 },
  {
    field: 'status',
    headerName: 'Status',
    minWidth: 106,
    cellStyle: params => ({ color: params.data?.statusColor ?? 'inherit', fontWeight: '600' }),
  },
  { field: 'createdDate', headerName: 'Created', minWidth: 104 },
  { field: 'createdBy', headerName: 'Created By', minWidth: 108 },
  { field: 'approvedDate', headerName: 'Approved', minWidth: 104 },
  {
    colId: 'actions',
    headerName: 'Actions',
    cellRenderer: WldaActionsCellComponent,
    pinned: 'right',
    flex: 0,
    width: 90,
    minWidth: 90,
    sortable: false,
    resizable: false,
  },
];
