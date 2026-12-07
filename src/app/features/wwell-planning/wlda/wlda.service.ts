import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { WldaBusinessLine, WldaCreatePayload, WldaCreateResult, WldaLetter, WldaPrewap, WldaUpdatePayload } from '@models/wwell-planning/wlda.model';
import { ApiResponse } from 'src/app/shared/models/wwell/api-response.model';
import { ExternalConfigService } from 'src/app/shared/services/external-config.service';
import { wldaKey } from './wlda.util';

/** An exad_rcd_prewap row as `GET /prewaps` returns it (`select a.*`, column names camel-cased; an empty column can be
 *  missing). Only the columns WLDA reads are listed. */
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

  /** BI choice per letter key: there is no column for it, so it lasts only until the page is reloaded. */
  private readonly businessLines = new Map<string, WldaBusinessLine>();

  rememberBusinessLine(letter: Pick<WldaLetter, 'prewapSeq' | 'ltrId'>, businessLine: WldaBusinessLine): void {
    this.businessLines.set(wldaKey(letter), businessLine);
  }

  private withBusinessLine(letter: WldaLetter): WldaLetter {
    return { ...letter, businessLine: this.businessLines.get(wldaKey(letter)) };
  }

  private get apiUrl(): string {
    const serverUrl = this.extConfigService.settings.planningServiceUrl ?? '';
    return `${serverUrl}/planning/api/v1`;
  }

  /**
   * Every pre-well plan, for the "Link to Water Well" dropdown: `GET /prewaps`
   * (EXAD_AGWA_QUERIES_PKG.get_prewap_data_prc).
   */
  getPrewaps(): Observable<WldaPrewap[]> {
    return this.http.get<ApiResponse<WldaPrewapRow>>(`${this.apiUrl}/prewaps`).pipe(map(res => res.data.map(toPrewap)));
  }

  /** Every letter of every plan. */
  getLetters(): Observable<WldaLetter[]> {
    return this.http.get<ApiResponse<WldaLetter>>(`${this.apiUrl}/wlda-letters`).pipe(map(res => res.data.map(letter => this.withBusinessLine(letter))));
  }

  /** One letter (get_wlda_letters_prc with both prewap and letter id), fresh from the database. */
  getLetter(prewapSeq: number, ltrId: number, context?: HttpContext): Observable<WldaLetter> {
    return this.http
      .get<ApiResponse<WldaLetter>>(`${this.apiUrl}/prewaps/${prewapSeq}/wlda-letters/${ltrId}`, { context })
      .pipe(map(res => this.withBusinessLine(res.data[0])));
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
