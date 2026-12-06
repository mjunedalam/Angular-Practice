import { ChangeDetectionStrategy, Component, HostListener, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { WldaLetter, WldaLetterView } from '@models/wwell-planning/wlda.model';
import { ComponentCanDeactivate } from '@guards/unsaved-changes.guard';
import { NotificationService } from '@shared/components/notification/notification.service';
import { ActionConfirmDialogService } from '@shared/components/action-confirm-dialog/action-confirm-dialog.service';
import { WwellApprovalWorkflowCardComponent } from '../shared/wwell-approvals/wwell-approval-workflow-card/wwell-approval-workflow-card.component';
import { WWELL_IR_LIST_BUCKETS, WWELL_IR_LIST_BUCKET_LABEL, WwellIrListBucket, isSapWorkflowTerminal } from '../wwell-ir/wwell-ir.config';
import { WldaStore } from './store/wlda.store';
import { WldaUploadDialogComponent } from './wlda-upload-dialog/wlda-upload-dialog.component';
import { WldaFormComponent } from './wlda-form/wlda-form.component';
import { WldaSheetComponent } from './wlda-sheet/wlda-sheet.component';
import { WLDA_STATUS_META } from './wlda.config';
import { downloadWldaPdf } from './wlda-pdf.util';
import { WLDA_EMPTY_DRAFT, draftOfLetter, statusOfLetter, viewOfDraft, viewOfLetter, isWldaLocked, hasLiveWldaWorkflow, wldaBadgeMeta, wldaCode, wldaLinkLabel, wldaKey, wldaListBucket, wldaWellName } from './wlda.util';
import { WWELL_SAP_PROGRESS, wwellSapActivity } from '../shared/wwell-sap-progress.config';

@Component({
  selector: 'app-wlda',
  standalone: true,
  imports: [FormsModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule, MatTooltipModule, WldaFormComponent, WldaSheetComponent, WwellApprovalWorkflowCardComponent],
  templateUrl: './wlda.component.html',
  styleUrl: './wlda.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WldaComponent implements ComponentCanDeactivate {
  protected readonly store = inject(WldaStore);
  private readonly confirmDialog = inject(ActionConfirmDialogService);
  private readonly notify = inject(NotificationService);
  private readonly dialog = inject(MatDialog);

  protected readonly searchTerm = signal('');
  /** The one status filter showing; a letter lives in exactly one (see wldaListBucket). */
  protected readonly bucketFilter = signal<WwellIrListBucket>('draft');
  protected readonly statusChips = WWELL_IR_LIST_BUCKETS;
  protected readonly statusChipLabels = WWELL_IR_LIST_BUCKET_LABEL;
  protected readonly downloading = signal(false);
  protected readonly statusMeta = WLDA_STATUS_META;
  /** Sticky like the IR page: rows open in 'edit' until a row's eye icon (or the View toggle) switches to read-only. */
  protected readonly detailMode = signal<'view' | 'edit'>('edit');
  protected readonly viewTab = signal<'details' | 'letter' | 'attachments'>('details');

  protected readonly bucketCounts = computed(() => {
    const buckets = this.store.letters().map(wldaListBucket);
    return new Map(this.statusChips.map(chip => [chip, buckets.filter(bucket => bucket === chip).length]));
  });

  /** The letters of the showing filter, before the search narrows them. */
  protected readonly bucketLetters = computed(() => this.store.letters().filter(letter => wldaListBucket(letter) === this.bucketFilter()));

  protected readonly rows = computed(() => {
    const term = this.searchTerm().trim().toLowerCase();
    const letters = this.bucketLetters();
    if (!term) return letters;
    return letters.filter(letter => [wldaCode(letter.ltrId), wldaWellName(letter)].some(value => value.toLowerCase().includes(term)));
  });

  /** What the sheet shows: the draft while creating, the saved letter (with draft overrides) otherwise. */
  protected readonly view = computed<WldaLetterView | null>(() => {
    const draft = this.store.draft();
    const letter = this.store.selectedLetter();
    if (letter) return viewOfLetter(letter, this.store.storedAttachments(), draft, this.store.approvalChain(), this.store.distribution());
    return draft ? viewOfDraft(draft, this.store.draftPlan(), this.store.distribution()) : null;
  });

  /** What "changed" is measured against: the saved letter while editing, a blank draft while creating. */
  protected readonly baseline = computed(() => {
    const letter = this.store.selectedLetter();
    return letter ? draftOfLetter(letter) : WLDA_EMPTY_DRAFT;
  });

  /** Options of the "Link to Water Well" dropdown: every pre-well plan, labelled w_prim_hid_w_num. */
  protected readonly linkOptions = computed(() =>
    this.store.prewaps().map(plan => ({ prewapSeq: plan.prewapSeq, label: wldaLinkLabel(plan) || `Plan #${plan.prewapSeq}` })),
  );

  /** Known plans' field codes / well numbers, offered as suggestions so a typo can't leave Create disabled. */
  protected readonly fieldOptions = computed(() => [...new Set(this.store.prewaps().map(plan => (plan.wPrimHid ?? '').trim()).filter(Boolean))]);
  protected readonly wellNumberOptions = computed(() => {
    const field = this.store.draft()?.field.trim().toLowerCase() ?? '';
    return this.store
      .prewaps()
      .filter(plan => !field || (plan.wPrimHid ?? '').trim().toLowerCase() === field)
      .map(plan => (plan.wNum ?? '').trim())
      .filter(Boolean);
  });

  /** Set by the Back arrow so the auto-select below doesn't immediately reopen what was just closed. */
  private readonly deselected = signal(false);

  protected readonly isSapBusy = computed(() => this.store.sapProgress() !== null);
  protected readonly isReopening = computed(() => this.store.sapProgress() === WWELL_SAP_PROGRESS.reopening);
  protected readonly isSubmitting = computed(() => {
    const progress = this.store.sapProgress();
    return progress === WWELL_SAP_PROGRESS.submitting || progress === WWELL_SAP_PROGRESS.updating;
  });

  /** The status badge of the open letter, named with SAP's own text. */
  protected readonly selectedBadge = computed(() => {
    const view = this.view();
    if (!view) return null;
    const letter = this.store.selectedLetter();
    return letter ? this.status(letter) : this.statusMeta[view.status];
  });

  /** A letter that was never submitted has no SAP workflow, so no approval panel. */
  protected readonly showsApproval = computed(() => !this.store.draft() && (this.store.selectedLetter()?.sapWfId ?? null) !== null);

  /** Nothing else may be opened while an SAP workflow action is running. */
  canDeactivate(): boolean {
    const progress = this.store.sapProgress();
    if (progress === null) return true;
    this.notify.info(`Please wait until this finishes: ${progress}`);
    return false;
  }

  @HostListener('window:beforeunload', ['$event'])
  protected onBeforeUnload(event: BeforeUnloadEvent): void {
    if (!this.isSapBusy()) return;
    event.preventDefault();
    event.returnValue = '';
  }

  constructor() {
    // Like the IR page, opening WLDA lands on the first letter instead of an empty detail pane.
    effect(() => {
      if (this.deselected() || this.store.draft() || this.store.selectedKey() !== null) return;
      const first = this.rows()[0];
      if (first) untracked(() => this.open(wldaKey(first)));
    });
  }

  protected readonly canSave = computed(() => this.store.draftErrors().length === 0 && !this.store.saving());

  protected code(letter: WldaLetter): string {
    return wldaCode(letter.ltrId);
  }

  protected detailRows(view: WldaLetterView): readonly { label: string; value: string }[] {
    return [
      { label: 'Letter', value: view.code },
      { label: 'Status', value: (this.selectedBadge() ?? this.statusMeta[view.status]).label },
      { label: 'Field', value: view.field },
      { label: 'Well Number', value: view.wellNumber },
      { label: 'Well Type', value: view.wellType },
      { label: 'Reservoir', value: view.reservoir },
      { label: 'Total Depth', value: view.totalDepth },
      { label: 'GOSP / Area Plant', value: view.gosp },
      { label: 'Northing', value: view.north },
      { label: 'Easting', value: view.east },
      { label: 'UTM Zone', value: view.zone },
      { label: 'Remarks', value: view.remarks },
      { label: 'Attachments', value: view.attachments.map(file => file.name).join(', ') },
    ];
  }

  /** Muted line under the view title: field and well type, whichever exist. */
  protected ledgerSub(view: WldaLetterView): string {
    return [view.field, view.wellType].filter(Boolean).join(' · ');
  }

  /** Title of the detail header: the typed well name while creating, the plan's well name for a saved letter. */
  protected readonly headline = computed(() => {
    const letter = this.store.selectedLetter();
    const typed = this.store.draft()?.waterWellName.trim() ?? '';
    return (letter ? wldaWellName(letter) : typed) || 'Untitled well';
  });

  protected wellLabel(letter: WldaLetter): string {
    return wldaWellName(letter) || 'Unnamed well';
  }

  protected status(letter: WldaLetter) {
    // Only the open letter's approval steps are loaded.
    return wldaBadgeMeta(letter, wldaKey(letter) === this.store.selectedKey() ? this.store.approvalChain() : []);
  }

  protected isRecalling(letter: WldaLetter): boolean {
    return this.store.recallRequestingKeys().includes(wldaKey(letter));
  }

  protected isActive(letter: WldaLetter): boolean {
    return wldaKey(letter) === this.store.selectedKey();
  }

  /** Switches the filter and opens the first letter of the new list, as the IR page does. */
  protected selectChip(bucket: WwellIrListBucket): void {
    if (bucket === this.bucketFilter()) return;
    this.guardUnsaved(() => {
      this.bucketFilter.set(bucket);
      this.deselected.set(false);
      const first = this.rows()[0];
      if (first) this.open(wldaKey(first));
      else this.store.select(null);
    });
  }

  protected select(letter: WldaLetter): void {
    this.guardUnsaved(() => {
      this.deselected.set(false);
      this.open(wldaKey(letter));
    });
  }

  /** The row's eye icon: opens the letter read-only (Details / WLDA Letter tabs) and stays read-only for the next rows. */
  protected viewLetter(letter: WldaLetter): void {
    this.guardUnsaved(() => {
      this.deselected.set(false);
      this.detailMode.set('view');
      this.store.select(wldaKey(letter));
    });
  }

  /** The toolbar's View toggle: drop the draft and show the saved letter read-only. */
  protected showView(): void {
    this.guardUnsaved(() => {
      this.detailMode.set('view');
      this.store.discardDraft();
    });
  }

  protected showEdit(): void {
    const letter = this.store.selectedLetter();
    if (!letter || !isWldaLocked(letter)) {
      this.detailMode.set('edit');
      this.store.startEdit();
      return;
    }
    // A live workflow can't just lose its id — it would stay pending in SAP — so it is recalled first.
    const isLive = letter.sapWfId != null && !isSapWorkflowTerminal(letter.sapWfStatus);
    this.confirmDialog
      .open({
        title: 'Open this WLDA letter for editing?',
        subtitle: `You are opening the WLDA letter for water well ${wldaWellName(letter) || 'Unnamed well'} for editing. ${
          isLive ? 'Its approval is still in progress and must be recalled first; you can edit it once SAP confirms. ' : ''
        }It will return to Draft, its SAP workflow will be removed, and it must be routed for approval again.`,
        rows: [
          { label: 'Letter', value: wldaCode(letter.ltrId) },
          { label: 'Current status', value: this.status(letter).label },
        ],
        confirmLabel: isLive ? 'Recall' : 'Open for Editing',
        severity: 'warning',
        hint: 'The current approval will no longer apply.',
      })
      .subscribe(confirmed => {
        if (!confirmed) return;
        if (isLive) {
          // The recall runs in the background, so the letter stays on the read-only view.
          this.store.recallLetter();
          return;
        }
        // The panel stays read-only until the reset is saved, then switches to the editor.
        this.detailMode.set('edit');
        this.store.reopenLetter();
      });
  }

  private open(key: string): void {
    this.store.select(key);
    if (this.detailMode() === 'edit') this.store.startEdit();
  }

  protected newDraft(): void {
    this.guardUnsaved(() => {
      this.deselected.set(false);
      // The new letter is a Draft: show the list it will land in.
      this.bucketFilter.set('draft');
      this.store.startDraft();
    });
  }

  /** Toolbar arrow: discards a new draft, otherwise closes the open letter (IR-style Back) without auto-reopening it. */
  protected goBack(): void {
    this.guardUnsaved(() => {
      if (this.store.mode() === 'create') {
        this.store.discardDraft();
        return;
      }
      this.deselected.set(true);
      this.detailMode.set('view');
      this.store.discardDraft();
      this.store.select(null);
    });
  }

  /** Discard (create): leaves the draft, confirming first if it changed. */
  protected leaveDraft(): void {
    this.guardUnsaved(() => this.store.discardDraft());
  }

  /** Only an unlocked Draft can be submitted (a closed workflow is reopened first), and only once its edits are saved. */
  protected readonly canSubmit = computed(() => {
    const letter = this.store.selectedLetter();
    if (!letter || isWldaLocked(letter) || this.store.saving() || this.store.isDirty()) return false;
    const status = statusOfLetter(letter);
    return status === 'draft' || status === 'rejected';
  });

  /** A letter saved without remarks (before they became mandatory) needs them before it can be submitted. */
  protected readonly lacksRemarks = computed(() => !String(this.store.selectedLetter()?.ltrRmks ?? '').trim());

  /** Recall replaces Submit once SAP has the workflow, but only while it is still live (nothing left to pull back otherwise). */
  protected readonly canRecall = computed(() => {
    const letter = this.store.selectedLetter();
    return !!letter && letter.sapWfId != null && statusOfLetter(letter) === 'submitted' && !isSapWorkflowTerminal(letter.sapWfStatus);
  });

  /** What the shared Approval Workflow card renders: the live chain plus the workflow id (null = never submitted). */
  protected readonly approval = computed(() => ({ chain: this.store.approvalChain(), sapWfId: this.store.selectedLetter()?.sapWfId ?? null }));

  /** What the approval workflow panel should show as still running for the open letter. */
  protected readonly approvalActivity = computed(() =>
    wwellSapActivity({
      progress: this.store.sapProgress(),
      isRecalling: this.store.selectedRecallBusy(),
      isLoading: this.store.approvalLoading(),
    }),
  );

  protected refreshApproval(): void {
    this.store.refreshApproval();
  }

  protected recall(): void {
    const letter = this.store.selectedLetter();
    if (!letter) return;
    this.confirmDialog
      .open({
        title: 'Recall this WLDA letter?',
        rows: [
          { label: 'Letter', value: wldaCode(letter.ltrId) },
          { label: 'Well', value: wldaWellName(letter) || '—' },
        ],
        confirmLabel: 'Recall',
        severity: 'warning',
        hint: 'Only this letter is locked until SAP confirms. You can keep working elsewhere.',
      })
      .subscribe(confirmed => {
        if (!confirmed) return;
        // Recalling alone is not a request to edit.
        this.detailMode.set('view');
        this.store.recallLetter();
      });
  }

  protected submit(): void {
    this.store.submitLetter();
  }

  protected save(): void {
    // The location is only written on create; an edit cannot change it, so there is nothing to confirm.
    if (this.store.mode() === 'create') this.confirmLocationThenCreate();
    else this.store.updateLetter();
  }

  private confirmLocationThenCreate(): void {
    const draft = this.store.draft();
    if (!draft) return;
    this.confirmDialog
      .open({
        title: 'Confirm the approved location',
        subtitle: 'Please check these coordinates carefully. Are they correct?',
        rows: [
          { label: 'Well', value: draft.waterWellName.trim() || '—' },
          { label: 'North (Y)', value: draft.svYutmCord.trim() || '—' },
          { label: 'East (X)', value: draft.svXutmCord.trim() || '—' },
          { label: 'UTM Zone', value: draft.svUtmZn.trim() || '—' },
        ],
        confirmLabel: 'Confirm & Save',
        cancelLabel: 'Go Back',
        severity: 'warning',
        hint: 'The location cannot be changed after the letter is created.',
      })
      .subscribe(confirmed => {
        if (confirmed) this.store.createLetter();
      });
  }

  /** Downloads the letter as the sheet shows it (an unsaved draft downloads as a draft), after reading SAP's latest
   *  status for a submitted one. */
  protected async download(view: WldaLetterView): Promise<void> {
    if (this.downloading()) return;
    this.downloading.set(true);
    try {
      const printed = await this.latestView(view);
      await downloadWldaPdf(printed, `${printed.status === 'draft' ? 'WLDA-draft' : printed.code}.pdf`);
    } catch {
      this.notify.error('Could not generate the WLDA PDF.');
    } finally {
      this.downloading.set(false);
    }
  }

  private async latestView(view: WldaLetterView): Promise<WldaLetterView> {
    const letter = this.store.selectedLetter();
    if (!letter || letter.sapWfId == null) return view;
    // Taken before the wait: the user may open another letter meanwhile.
    const attachments = this.store.storedAttachments();
    const draft = this.store.draft();
    const latest = await this.store.syncApprovalStatus(letter);
    return viewOfLetter(latest.letter, attachments, draft, latest.chain, this.store.distribution());
  }

  /** Each picked file gets its own upload dialog, one after another: a saved letter uploads now, a new one stages the file for Create. */
  protected uploadPicked(files: readonly File[]): void {
    const [file, ...rest] = files;
    if (!file) return;
    const canUpload = this.store.mode() === 'edit';
    this.store.resetUpload();
    this.dialog
      .open<WldaUploadDialogComponent, unknown, boolean>(WldaUploadDialogComponent, {
        data: { store: this.store, file, canUpload },
        panelClass: 'ir-upload-panel',
        autoFocus: false,
      })
      .afterClosed()
      .subscribe(accepted => {
        if (accepted && !canUpload) {
          const draft = this.store.draft();
          if (draft) this.store.patchDraft({ files: [...draft.files, file] });
        }
        this.uploadPicked(rest);
      });
  }

  protected confirmDelete(): void {
    const letter = this.store.selectedLetter();
    if (!letter) return;
    if (hasLiveWldaWorkflow(letter)) {
      this.notify.warn(`Recall ${wldaCode(letter.ltrId)} before deleting it. It can be deleted once SAP closes its approval.`);
      return;
    }
    this.confirmDialog
      .open({
        title: 'Delete this WLDA letter?',
        rows: [
          { label: 'Letter', value: wldaCode(letter.ltrId) },
          { label: 'Well', value: wldaWellName(letter) || '—' },
        ],
        confirmLabel: 'Delete',
        severity: 'danger',
      })
      .subscribe(confirmed => {
        if (confirmed) this.store.deleteLetter();
      });
  }

  /** Runs `proceed` straight away unless an open draft has unsaved changes, which need a Discard first. */
  private guardUnsaved(proceed: () => void): void {
    if (!this.canDeactivate()) return;
    if (!this.store.draft() || !this.store.isDirty()) {
      proceed();
      return;
    }
    this.confirmDialog
      .open({
        title: 'Discard unsaved changes?',
        confirmLabel: 'Discard',
        severity: 'warning',
        hint: 'Your changes to this letter have not been saved.',
      })
      .subscribe(confirmed => {
        if (confirmed) proceed();
      });
  }
}
