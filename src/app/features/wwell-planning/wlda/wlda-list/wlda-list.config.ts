import { ColDef, themeQuartz } from 'ag-grid-community';
import { WldaGridRow } from '../wlda.util';
import { WldaActionsCellComponent } from './wlda-actions-cell.component';

export const WLDA_GRID_THEME = themeQuartz.withParams({
  accentColor: 'var(--wp-accent)',
  backgroundColor: 'var(--wp-surface)',
  foregroundColor: 'var(--wp-text)',
  headerBackgroundColor: 'var(--wp-surface-alt)',
  borderColor: 'var(--wp-line)',
  rowHoverColor: 'var(--wp-accent-soft)',
  fontFamily: 'inherit',
  fontSize: 13,
  headerFontWeight: 650,
  rowHeight: 40,
  cellHorizontalPaddingScale: 0.7,
});

export const WLDA_GRID_DEFAULT_COLUMN: ColDef<WldaGridRow> = {
  sortable: true,
  resizable: true,
  filter: 'agTextColumnFilter',
  floatingFilter: true,
  flex: 1,
  minWidth: 96,
};

export const WLDA_GRID_COLUMNS: ColDef<WldaGridRow>[] = [
  { field: 'code', headerName: 'Letter', pinned: 'left', flex: 0, width: 105 },
  { field: 'wellName', headerName: 'Water Well', minWidth: 106 },
  { field: 'field', headerName: 'Field', minWidth: 80 },
  { field: 'wellNumber', headerName: 'Well No.', minWidth: 90 },
  { field: 'wellType', headerName: 'Well Type', minWidth: 120 },
  { field: 'reservoir', headerName: 'Reservoir', minWidth: 112 },
  { field: 'totalDepth', headerName: 'Depth (ft)', filter: 'agNumberColumnFilter' },
  {
    field: 'status',
    headerName: 'Status',
    minWidth: 106,
    cellStyle: params => ({ color: params.data?.statusColor ?? 'inherit', fontWeight: '600' }),
  },
  { field: 'createdDate', headerName: 'Created' },
  { field: 'createdBy', headerName: 'Created By' },
  { field: 'approvedDate', headerName: 'Approved' },
  {
    colId: 'actions',
    headerName: 'Actions',
    cellRenderer: WldaActionsCellComponent,
    pinned: 'right',
    flex: 0,
    width: 90,
    minWidth: 90,
    sortable: false,
    filter: false,
    floatingFilter: false,
    resizable: false,
  },
];
