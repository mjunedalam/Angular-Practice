import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { IntegratedRequirement } from '@models/wwell-planning/integrated-requirement.model';
import { IrAttachment, IrAttachmentSlot } from '@models/wwell-planning/ir-attachment.model';
import { WWELL_IR_ATTACHMENT_SLOTS, irAttachmentsFor } from '../../wwell-ir-attachments.config';
import {
  EMPTY_VALUE,
  KvRow,
  buildGeologistContactRows,
  buildHydrogeologyRows,
  buildRequestReferenceRows,
} from '../../wwell-ir-editor/wwell-ir-detail-rows.util';
import { WwellIrStore } from '../../store/wwell-ir.store';
import { WWELL_IR_SUBMITTABLE_STATUSES, isIrLegacy, wwellIrHasRequiredSubmitFields } from '../../wwell-ir.config';
import { WwellIrProgramDetailsComponent } from '../../wwell-ir-program-details/wwell-ir-program-details.component';
import { WwellIrViewKvCardComponent } from '../wwell-ir-view-kv-card/wwell-ir-view-kv-card.component';

/** "Details" step of the read-only IR view: General Information, Program Details, Geologist
 *  Contact, Attachments, Area Water Wells, Estimated Hydrology, and — mirroring the reference
 *  GWD/AGWA "Integrated Requirements" screen — an Approval action at the bottom. Every KV card
 *  besides Attachments/Area Water Wells reuses the exact same `KvRow` builders
 *  WwellIrEditorComponent's own read display already uses, so this page never drifts out of sync
 *  with what the inline editor shows for the same record. */
@Component({
  selector: 'app-wwell-ir-view-details',
  standalone: true,
  imports: [MatIconModule, MatButtonModule, MatProgressSpinnerModule, WwellIrViewKvCardComponent, WwellIrProgramDetailsComponent],
  templateUrl: './wwell-ir-view-details.component.html',
  styleUrl: './wwell-ir-view-details.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WwellIrViewDetailsComponent {
  readonly ir = input.required<IntegratedRequirement>();

  protected readonly attachmentSlots = WWELL_IR_ATTACHMENT_SLOTS;

  protected attachmentsFor(slot: IrAttachmentSlot): readonly IrAttachment[] {
    return irAttachmentsFor(this.ir().attachments, slot);
  }
  /** Resolves `requestReference.linkedRequestId` to a well name — see
   *  buildRequestReferenceRows' own doc comment. Falls back to the raw id when omitted. */
  readonly linkedRequestWellOptions = input<readonly { readonly value: string; readonly label: string }[]>([]);

  private readonly store = inject(WwellIrStore);
  protected readonly isSubmitting = this.store.updatingIrStatus;

  // Record-level fields (`code`/`updatedDate`) layered onto the request-reference fields —
  // matches the reference screen's "General Information" card, which shows both together.
  protected readonly generalInfoRows = computed<readonly KvRow[]>(() => [
    { label: 'IR #', value: this.ir().code, mono: true },
    ...buildRequestReferenceRows(this.ir(), this.linkedRequestWellOptions()),
    { label: 'Last Updated', value: this.ir().updatedDate ?? EMPTY_VALUE, mono: true },
  ]);
  protected readonly geologistContactRows = computed(() => buildGeologistContactRows(this.ir()));
  protected readonly hydrogeologyRows = computed(() => buildHydrogeologyRows(this.ir()));

  // "Request Approval" only makes sense before the record has already left the author's hands —
  // same gate WwellIrEditorComponent's own "Submit for Review" button uses, `sapWfId` check
  // included (see that gate's own doc comment for why `status` alone can't be trusted here). An
  // unsaved draft has no `ir_seq` to file the SAP workflow under, so it's excluded too, as is a
  // saved-but-incomplete record (missing a field the schema itself marks required).
  protected readonly canRequestApproval = computed(
    () =>
      this.ir().irSeq != null &&
      wwellIrHasRequiredSubmitFields(this.ir()) &&
      WWELL_IR_SUBMITTABLE_STATUSES.includes(this.ir().status) &&
      this.ir().sapWfId == null &&
      !this.isLegacy(),
  );

  protected readonly isLegacy = computed(() => isIrLegacy(this.ir().sapWfStatusText));

  protected requestApproval(): void {
    this.store.submitIrForReview(this.ir());
  }
}
