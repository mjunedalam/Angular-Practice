import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, forkJoin, map, of, shareReplay } from 'rxjs';
import { Aquifer } from '@models/daily-operation/aquifer.model';
import { DailyOperationService } from '@services/daily-operation.service';
import { WldaBusinessLine, WldaCreatePayload, WldaCreateResult, WldaLetter, WldaPrewap, WldaUpdatePayload } from '@models/wwell-planning/wlda.model';
import { ApiResponse } from 'src/app/shared/models/wwell/api-response.model';
import { ExternalConfigService } from 'src/app/shared/services/external-config.service';
import { wldaKey, wldaReservoirLabel } from './wlda.util';

/** An exad_rcd_prewap row as `GET /prewaps` returns it (`select a.*`, column names camel-cased; an empty column is
 *  null). Only the columns WLDA reads are listed. */
interface WldaPrewapRow {
  readonly prewapSeq: number;
  readonly wPrimHid?: string | null;
  readonly wNum?: string | null;
  readonly wellType?: string | null;
  readonly targetDpth?: number | null;
  readonly targetForm?: string | null;
  readonly gospAreaPlant?: string | null;
  readonly svUtmZn?: number | null;
  readonly surfacen?: number | null;
  readonly surfacee?: number | null;
}

/** agwa-planning's WLDA letter endpoints. Attachments are not here — they go to the S3 service. */
@Injectable({ providedIn: 'root' })
export class WldaService {
  private readonly http = inject(HttpClient);
  private readonly extConfigService = inject(ExternalConfigService);
  private readonly dailyOperations = inject(DailyOperationService);
  private aquifers$: Observable<readonly Aquifer[]> | null = null;

  /** BI choice per letter key: there is no column for it, so it lasts only until the page is reloaded. */
  private readonly businessLines = new Map<string, WldaBusinessLine>();

  rememberBusinessLine(letter: Pick<WldaLetter, 'prewapSeq' | 'ltrId'>, businessLine: WldaBusinessLine): void {
    this.businessLines.set(wldaKey(letter), businessLine);
  }

  private withBusinessLine(letter: WldaLetter): WldaLetter {
    return { ...letter, businessLine: this.businessLines.get(wldaKey(letter)) };
  }

  /** The aquifer list (aquifer_list), read once. A failed read shows the bare codes and is tried again next time. */
  private aquifers(): Observable<readonly Aquifer[]> {
    this.aquifers$ ??= this.dailyOperations.getAquifers().pipe(
      catchError(() => {
        this.aquifers$ = null;
        return of([]);
      }),
      shareReplay(1),
    );
    return this.aquifers$;
  }

  /** `targetForm` holds the aquifer code; WLDA only displays it, so the name is added as the rows are read. */
  private withReservoirNames<T extends { readonly targetForm: string | null }>(rows$: Observable<T[]>): Observable<T[]> {
    return forkJoin([rows$, this.aquifers()]).pipe(
      map(([rows, aquifers]) => rows.map(row => ({ ...row, targetForm: wldaReservoirLabel(row.targetForm, aquifers) }))),
    );
  }

  private get apiUrl(): string {
    const serverUrl = this.extConfigService.settings.planningServiceUrl ?? '';
    return `${serverUrl}/v1`;
  }

  /**
   * Every pre-well plan, for the "Link to Water Well" dropdown: `GET /prewaps`
   * (EXAD_AGWA_QUERIES_PKG.get_prewap_data_prc).
   */
  getPrewaps(): Observable<WldaPrewap[]> {
    return this.withReservoirNames(this.http.get<ApiResponse<WldaPrewapRow>>(`${this.apiUrl}/prewaps`).pipe(map(res => res.data.map(toPrewap))));
  }

  /** Every letter of every plan. */
  getLetters(): Observable<WldaLetter[]> {
    return this.withReservoirNames(
      this.http.get<ApiResponse<WldaLetter>>(`${this.apiUrl}/wlda-letters`).pipe(map(res => res.data.map(letter => this.withBusinessLine(letter)))),
    );
  }

  /** One letter (get_wlda_letters_prc with both prewap and letter id), fresh from the database. */
  getLetter(prewapSeq: number, ltrId: number, context?: HttpContext): Observable<WldaLetter> {
    const rows$ = this.http
      .get<ApiResponse<WldaLetter>>(`${this.apiUrl}/prewaps/${prewapSeq}/wlda-letters/${ltrId}`, { context })
      .pipe(map(res => res.data.map(letter => this.withBusinessLine(letter))));
    return this.withReservoirNames(rows$).pipe(map(rows => rows[0]!));
  }

  createLetter(prewapSeq: number, payload: WldaCreatePayload): Observable<WldaCreateResult> {
    return this.http
      .post<ApiResponse<WldaCreateResult>>(`${this.apiUrl}/prewaps/${prewapSeq}/wlda-letters`, payload)
      .pipe(map(res => res.data[0]));
  }

  updateLetter(prewapSeq: number, ltrId: number, payload: WldaUpdatePayload, context?: HttpContext): Observable<WldaCreateResult> {
    return this.http
      .put<ApiResponse<WldaCreateResult>>(`${this.apiUrl}/prewaps/${prewapSeq}/wlda-letters/${ltrId}`, payload, { context })
      .pipe(map(res => res.data[0]));
  }

  deleteLetter(prewapSeq: number, ltrId: number): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/prewaps/${prewapSeq}/wlda-letters/${ltrId}`);
  }
}

function toPrewap(row: WldaPrewapRow): WldaPrewap {
  return {
    prewapSeq: row.prewapSeq,
    wPrimHid: row.wPrimHid ?? null,
    wNum: row.wNum ?? null,
    wellType: row.wellType ?? null,
    targetDpth: row.targetDpth ?? null,
    targetForm: row.targetForm ?? null,
    gospAreaPlant: row.gospAreaPlant ?? null,
    svUtmZn: row.svUtmZn ?? null,
    surfaceNorth: row.surfacen ?? null,
    surfaceEast: row.surfacee ?? null,
  };
}
