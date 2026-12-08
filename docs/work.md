# Work Log

Running log of what was actually done, session by session. Newest entry at the bottom — append, don't rewrite history.

---

## 2026-09-03 (Thursday)

**IR editor — loading states, unsaved-changes guard, rich remarks fields**

- Added `unsaved-changes.guard.ts` (`CanDeactivateFn`) so navigating away from the wwell-ir
  master-detail page with unsaved edits (an open section, an unsaved "New IR" draft) prompts
  Save / Discard / Stay instead of silently discarding — `WwellIrComponent.canDeactivate()` is the
  reference implementation.
- Added `wwell-ir-editor-loading` (skeleton component) and a `wwell-detail-loading` cleanup, plus
  new loading-delay constants (`wwell-planning-loading.constants.ts`) so save/update/delete round
  trips show a deliberate skeleton instead of a layout jump.
- Added `WwellRichTextareaComponent` — a "dropdown + big textarea" control for the IR Program
  Details remarks fields (Acidization, Transmission, Logging, Mud Logging, Sampling, Flow Test,
  Development/Testing), which carry long multi-line legacy remarks that a plain `<select>` can't
  hold.
- Reworked `wwell-ir.store.ts`, `wwell-ir-editor.component.ts`, `wwell-ir-section-edit.util.ts`,
  and `wwell-ir-detail-response.mapper.ts` around per-section edit/save state.
- First cut of the geologist name→id stopgap in `wwell-planning-reference-data.config.ts`
  (`WWELL_GEOLOGIST_ID_BY_NAME`) — later replaced entirely, see 2026-09-06.
- Captured several real backend proc signatures under `docs/ir/` (`get_gwd_ops_member_prc.sql`,
  `get_wf_next_id_fnc.sql`, `update_ir_sap_wf_prc.sql`, `error.sql`) and a large `update_ir_data_prc.sql`
  refresh.

**Later the same day:** extended `wwell-ir-view-well-design` with an editable view, adjusted
`wwell-ir-form.schema.ts`/`wwell-ir-payload.mapper.ts`/`wwell-ir-payload.model.ts` for the header
row's fuller field set, and expanded `wwell-ir-payload.mapper.spec.ts` coverage.

Also asked (no code change): how to bump a package's pinned version given `npm dist-tags` showing
a newer release than package.json has, and why an `overrides` entry (e.g. `js-yaml: 4.3.0`) might
be pinned below the latest dist-tag rather than just tracking `latest`.

---

## 2026-09-06

**GWD ops members → Geologist Contact dropdown, end to end**

- Backend (`~/Downloads/Misc/agwa-planning`, not the `code-with-quarkus 3` scaffold):
  `04-agwa-queries-package.sql`'s local dev mock for `get_gwd_ops_member_prc` returned only 3 fake
  rows (`emp_id`/`emp_name`/`job_title`). Replaced it with two real rows (Meshari Abu Rashid, Nawaf
  Alansari) using the full production column set (`FULL_NAME`, `EMPNUM`, `EMP_EMAIL`, `TELEPHONE`,
  etc.), captured from an actual `/planning/api/v1/gwd-ops-members` response. Applied live via
  `sqlplus` against the already-running Oracle container (no volume recreation needed) and verified
  by invoking the procedure directly.
- Frontend — wired the Geologist Contact "Primary"/"Secondary" pickers to that endpoint, following
  the existing "Link to Request" live-Signal pattern instead of a new one:
  - `wwell-ir-payload.model.ts` — added `GwdOpsMember`/`GwdOpsMemberRaw` + mapper.
  - `wwell-ir.service.ts` — `getGwdOpsMembers()`.
  - `wwell-ir.state.ts` / `wwell-ir.store.ts` — state, `loadGwdOpsMembers()`, and a
    `geologistOptions` computed (FULL_NAME list) shared by both dropdowns.
  - `wwell-ir-form.schema.ts` / `wwell-ir-editor.component.ts` / `wwell-ir.component.ts` — schema
    wiring and load-once-at-init.
  - Removed the now-dead static `WWELL_GEOLOGIST_OPTIONS` list.
- **Bug found and fixed while wiring the save path:** the existing "TEMPORARY stopgap"
  (`WWELL_GEOLOGIST_ID_BY_NAME`, added 2026-09-03) claimed
  `exad_gwd_ir_header.cont_geologist`/`sub_cont_geologist` were `NUMBER(3)`, too small for a real
  employee number, and mapped display names to small fabricated ids instead. Checked the actual
  schema (`01-schema.sql`) and the authoritative `docs/ir/EXAD_GWD_IR_HEADER.md` — the column is
  really `NUMBER(8)`, which fits a real `EMPNUM` fine. Removed the stopgap map entirely and replaced
  it with a live `FULL_NAME → EMPNUM` map (`WwellIrStore.geologistEmpNumByName`, sourced from the
  same GWD ops members fetch) threaded through `WwellIrSaveContext` into
  `buildWwellIrBulkSavePayload`, so a save now persists the geologist's real EMPNUM.
- Verified throughout: `tsc --noEmit` clean, ESLint clean, all 37 `wwell-ir` Jest tests passing
  (fixed 2 that broke from the store-mock missing the new signals).

**Later the same day: IR letter → PDF, rendered server-side (Qute + openhtmltopdf)**

User shared screenshots of the legacy JasperReports "Integrated Requirements" letter template
(GWD letterhead, Well Location table, Area Water Well table, approval sign-off table, CC/Letterbook
footer) and asked for a matching downloadable PDF, backend-driven, built in
`~/Downloads/Misc/agwa-planning` (chosen over `code-with-quarkus 3` since agwa-planning already
owns the full IR REST API/DB — `code-with-quarkus 3` has no IR domain classes at all, only an
untyped JSON passthrough in its unrelated morning-report feature).

- **Backend** (agwa-planning): new `GET /planning/api/v1/integrated-requirements/{irSeq}/letter-pdf`
  on `IntegratedRequirementResource`, backed by:
  - `service/IrLetterService.java` — reuses the existing `getByIrSeq()` detail call (same
    `{table,data}` blocks the JSON detail endpoint already returns) rather than a new mapper/proc.
    Resolves the geologist name via the existing GWD ops-members lookup, the approver name/title
    via `publish_by`/`publish_flg`/`publish_dt` matched against ops-members by `NETWORK_ID`, and
    "generated by" via the requesting user's own JWT identity.
  - `template/IrLetterTemplate.java` + `templates/irLetter.html` — a Qute HTML template (first one
    in this project; mirrors `code-with-quarkus 3`'s `mr.html` convention). CSS lives inside a
    Qute `{| ... |}` unparsed block — plain `<style>{...}</style>` breaks Qute's parser, which
    otherwise tries to read literal CSS curly braces as expressions.
  - `pdf/HtmlToPdfRenderer.java` — new `openhtmltopdf-core`/`openhtmltopdf-pdfbox:1.0.10`
    dependency (nothing pre-existing did HTML→PDF in either backend). **Real bug hit and fixed:**
    those artifacts need `pdfbox`+`fontbox` on the same version (2.0.24), but something deeper in
    the Quarkus/Camel dependency graph pulls in `fontbox:3.0.4`, which Maven's nearest-wins
    mediation picked over the matching 2.0.24 — threw
    `NoSuchMethodError: TTFParser.parse(InputStream)` at PDF-render time. Fixed with an explicit
    `fontbox:2.0.24` entry in `<dependencyManagement>`.
  - `util/LegacyIrTextUtil.java` — Java port of the Angular `stripLegacyIrHtml` (regex-based, not a
    DOMParser port) for the header's legacy `<HTML>...</HTML>`-dump remarks columns.
  - `planning.letter.division-head-name` config property — no "division head" sign-off column
    exists anywhere in this schema, so that one field is a configurable placeholder rather than
    invented data, consistent with how this project has always flagged genuine gaps.
  - Adding the new dependency killed the running `quarkus:dev` process (a pom.xml dependency change
    can't hot-swap into a live JVM's classpath, only a full restart can) — restarted it, then
    verified the endpoint live via `curl` with the shared mock JWT: real 2-page PDF,
    `application/pdf`, correct data pulled from IR-9006.
- **Frontend**: `wwell-ir.service.ts` gained `downloadLetterPdf(irSeq)` (blob GET); the existing
  `WwellIrViewLetterComponent` (the client-side-only "Letter" tab) got a "Download PDF" toolbar
  button that calls it and saves the blob via a synthetic `<a download>` click.
- Verified live end-to-end via gstack browse (mock JWT injected into `localStorage['agwa_token']`
  to get past the SSO login wall): clicked into IR-9006 → Letter tab → Download PDF, confirmed a
  real `GET .../9006/letter-pdf → 200` network call and zero console errors. Also confirmed
  `tsc --noEmit`, `ng lint`, and all 37 `wwell-ir` Jest tests clean (no new tests added, per the
  standing "skip new tests during wwell-ir redesign" direction).

**Later still: rich test IR + wellbore diagram, Casing Program table, and an APPROVED/REJECTED/PENDING
status stamp on the letter PDF (backend-only, agwa-planning)**

User asked for one new, richly-populated IR test record (3+ formation tops, 5 casing rows, full
Program Details/Hydrogeology), then — after sharing a real production-rendered example of this
letter (an Outlook email stamped "APPROVED") — pointed out the wellbore/casing diagram was entirely
missing from the downloaded PDF, and asked for the letter's look to be brought in line with that
reference: bigger sans-serif font, bold in more places, and a visible APPROVED/REJECTED/PENDING
status indicator.

- Created IR-9022 via the bulk-save POST. Hit `ORA-01400` on `st_long_cd` — Oracle's `JSON_TABLE`
  silently returns `NULL` (not an error) when a JSON string value overflows a declared
  `VARCHAR2(10)` column, so a full aquifer name ("Umm Er Radhuma") got silently dropped and then
  failed the NOT NULL check downstream. Fixed by using the short formation codes from
  `WWELL_IR_FORMATION_OPTIONS` instead of full names.
- `sap_wf_id`/`sap_wf_status` (added 2026-09-03 for the SAP workflow PATCH) were being written but
  never read back — added both to `get_ir_data_prc`'s header projection and reapplied live.
  Stamped IR-9022 → APPROVED, IR-9006 → REJECTED, left IR-9004 unstamped to exercise the
  `publish_flg`-derived PENDING fallback.
- New `pdf/WellboreDiagramBuilder.java` — pure Java geometry (parses casing sizes like `12 5/8"`,
  depth-scales everything into a fixed-size box) producing plain data records that
  `IrLetterData`/`irLetter.html` render as absolutely-positioned CSS div rectangles/dashed
  lines/labels — deliberately not embedded SVG, to avoid a second Batik-dependency version-conflict
  risk on top of the one already hit with pdfbox/fontbox. Casing rows are emitted widest-first so
  normal DOM paint order alone produces the correct telescoping-pipe look (no z-index needed).
- Added a real "Casing Program:" table (Type/Size/Depth/Remarks) — the reference photo showed this
  section actually renders as a table in production, correcting an earlier read of the original
  cropped JRXML screenshot. Casing rows are now sorted by depth ascending for a top-down read.
- Restyled `irLetter.html`: sans-serif font stack at a larger base size (was Times New Roman
  10.5pt), section headings now italic/underlined/navy (were plain bold black), table headers now
  navy with white text (were light grey). Bolded the well name once in a reworded intro sentence,
  rather than string-matching/re-injecting markup into the free-text `gen_remarks` field.
- **Real bug caught by actually rendering and viewing the PDF pages, not just checking HTTP 200:**
  the wellbore diagram was getting split mid-box across a page break on first render. Fixed with
  `page-break-inside: avoid` on its container — works even with absolutely-positioned children,
  since the container's own box is still subject to normal page-break flow-fitting.
- Verified live across all three status paths (IR-9022 APPROVED, IR-9006 REJECTED, IR-9004 PENDING
  fallback) by actually reading the rendered PDF pages — installed `pypdf` to split multi-page PDFs
  since no PDF/image CLI tool (poppler, ImageMagick, pdftk, qpdf) is installed on this Mac; macOS's
  built-in `sips -s format png` rasterizes whichever single page it's given. Confirmed correct stamp
  color/label, correct diagram geometry on both a 5-casing and a 2-casing record, and the page-break
  fix holding in all three.

**Later still: swapped PDF engine to iText, and the wellbore diagram is now a real UI snapshot**

User feedback: the CSS-div wellbore schematic "not look good"; asked to switch the backend's PDF
library to iText for "more features", and pointed out the app already has a much richer D3/SVG
wellbore diagram (the same one on the Well Design tab, already shown in the Letter tab's own
"3. Well Bore Diagram" section) that should be rendered in the UI and snapshotted into the report
instead of a server-side redraw. Also asked that tables and the diagram never split across a page.

- **Backend** (agwa-planning): swapped `openhtmltopdf` for iText's pdfHTML add-on
  (`com.itextpdf:html2pdf:6.3.3` — confirmed via research before implementing, including that it
  supports the CSS Fragmentation `break-inside`/`page-break-inside: avoid` properties more reliably
  than openhtmltopdf did). User was told upfront that iText defaults to AGPL v3 licensing (vs.
  openhtmltopdf's more permissive one) and chose to proceed; also chose an engine-only swap (keep
  the existing Qute+CSS template) over a full native iText rewrite. `WellboreDiagramBuilder.java`
  (the CSS-div geometry builder) is deleted entirely — the diagram is now a client-captured PNG
  embedded via a plain `<img>` tag. The letter endpoint changed from `GET` to `POST` since the
  image now rides along in the request body.
  - Real bug: with no custom font config, pdfHTML doesn't reliably fall back to a sans-serif look
    from generic CSS keywords the way a browser does — it silently rendered everything in a serif
    face. Fixed by leading every font stack with the literal name `Helvetica` (one of iText's
    built-in standard fonts, always available).
- **Frontend**: added a `wwell-ir-wellbore-snapshot.util.ts` that captures the Letter tab's already
  -rendered depth-scale + wellbore SVGs into one PNG (canvas composite), sent as base64 in the
  Download PDF request. Two real bugs found via live testing, not just type-checking: (1) a nested
  icon `<svg>` inside the diagram was wrongly captured as a third panel — fixed by only capturing
  SVGs with no `<svg>` ancestor; (2) the D3-rendered "TOTAL DEPTH: 0 FT" label (meant to stay hidden
  when there's no target depth) was leaking into the capture because the CSS property that hides it
  (`display: none`) wasn't in the snapshot's inlined-style property list — fixed by adding it.
  Documented, accepted limitation: a capture taken within ~1-2s of the tab first mounting can catch
  the diagram's one-time entrance animation mid-flight; not fixed (would touch every renderer file
  for an edge case unlikely to matter in practice).
- Verified live end-to-end via gstack browse: real Download PDF click → network log confirmed a
  ~236KB POST response (vs. ~6-7KB before, proving a real image rode along); since gstack can't
  retrieve a browser-triggered blob download directly, closed the loop by running the identical
  capture-then-POST logic inside the live page's own JS context and writing the PDF response
  straight to disk — byte-identical size to the real click. Read the resulting PDF pages directly:
  the actual live-rendered wellbore diagram (gradient casing pipes, static water level, geologic
  horizon ticks, leader-line labels) appears exactly as shown on-screen, ghost label gone. Backend
  `test-compile` and frontend `tsc`/`eslint`/all 37 `wwell-ir` Jest tests clean throughout.

## 2026-09-08

### IR attachments: two real, uploadable slots that become letter PDF pages

Split the IR editor's `7.0 Attachments` section into two named sub-sections — **7.1 Location Map**
(icon `map`, optional) and **7.2 Initiation Request** (icon `assignment`, required) — and made them
real stored files that get appended to the downloaded letter PDF as trailing pages.

- **The gap this closed**: `attachmentNames` was filename-only *everywhere* in the app — the shared
  `WwellAttachmentDropzoneComponent` (also used by wwell-requests / land-affairs / wlda) only ever
  held `File` objects in browser memory, and `wwell-ir.service.ts` documented that the backend has
  no column for them and would 415 if sent. Nothing was ever persisted, so nothing survived a
  reload and the letter PDF could only ever print names. The form schema had *always* described the
  two slots (`wwell-ir-form.schema.ts`, with a comment naming "7.0 Location Map / 8.0 Initiation
  Request"), but the rail merged them into one entry because there was no persisted way to tell
  which name came from which slot. Per-slot storage is what finally made that split real.
- **Backend (agwa-planning)**: new `IrAttachmentStorageService` stores files at
  `<root>/ir-<irSeq>/<slot>/<sanitized-name>`, root from `planning.ir.attachments.dir` defaulting to
  `<user.home>/.agwa-planning/ir-attachments`. Built with `java.nio.Path` throughout so separators
  are correct on macOS and Windows with no branching. The config property is `Optional<String>`, not
  a defaulted String — SmallRye *fails* the conversion on a blank value rather than treating it as
  absent (found by the dev server refusing to restart). Slot is an enum, never a raw path segment.
  Validation: extension allowlist (pdf/jpg/png), **magic-byte sniff** (extension alone is trivially
  spoofed and these bytes are fed straight to iText), 25 MB cap, filename reduced to its basename
  with separators/`:`/control chars stripped. Writes land in the destination dir first, then
  `ATOMIC_MOVE`, so a reader sees the old file or the new one, never a partial copy.
  Four endpoints on `IntegratedRequirementResource` (upload/list/download/delete).
- **PDF**: new `IrAttachmentPdfAppender` merges via the iText kernel that `html2pdf` already pulls
  in — **no new dependency**. PDF attachments contribute their pages verbatim; images get one
  captioned A4 page. A corrupt attachment is logged and skipped rather than failing the whole
  download — the same tolerance the wellbore snapshot already gets. (`Paragraph.setBold()` doesn't
  exist in this iText version; used `StandardFonts.HELVETICA_BOLD` instead.)
- **Frontend**: `attachmentNames: string[]` removed from the domain model in favour of
  `attachments: IrAttachment[]`, loaded per ir_seq by its own endpoint alongside the approval
  timeline (it can't ride in the detail blocks). Deliberately not optimistic — only the server knows
  whether the format passed validation. `busyAttachmentSlot` is a slot, not a boolean, so one slot
  uploading doesn't freeze the other. Uploads need a persisted ir_seq, so a never-saved draft shows
  "Save the integrated requirement before attaching files." The rail's single 7.0 leaf became two
  children; the existing "one section anchor per leaf" test is what guards that alignment.
- **Verified live, not just statically**: real upload through the browser UI → `POST .../attachments/
  location-map` 200 → slot re-rendered with name/size/actions → `POST .../letter-pdf` returned
  **4 pages** (3 letter + 1 appended) with `pdftotext` confirming the "Location Map" caption on page
  4; delete through the UI returned 200 and reverted the slot to its dropzone. Also confirmed by
  curl that a `.txt`, a text file renamed `.pdf`, and a `../../../evil.png` filename are all
  rejected or sanitized (the traversal name landed as `evil.png` *inside* its slot dir). Build,
  `eslint`, and all 434 Jest tests clean. Test uploads cleaned off disk afterward.

## 2026-09-10

### IR letter PDF: Horizons / Formation Tops was silently dropped

Traced a "the formation tops are missing from the downloaded PDF" report to the gap: `get_ir_data_prc`
already fetches `exad_gwd_ir_tops` (per-horizon name + TVD depth + sub-sea depth, saved by the
Angular form's `formationTops` section into `exad_gwd_ir_tops` via `buildTopsRows` in
`wwell-ir-payload.mapper.ts`), but `IrLetterDataAssembler` (agwa-planning) never read that block —
only the header's free-text `tops_remarks` note surfaced, buried as one row inside "Program Details"
well after Casing Program.

- **Backend (agwa-planning)**: added `IrLetterData.TopsRow(name, tvdDepthFt, ssDepthFt)` +
  `topsRows` field/builder wiring, and `IrLetterDataAssembler.buildTopsRows` — reads
  `exad_gwd_ir_tops`, sorts by `plan_tvd_dpth` (shallowest first, mirroring how casing rows sort by
  `csg_depth`), maps `st_long_cd`/`plan_tvd_dpth`/`plan_ss_dpth` straight through `orDash`.
- **Template (`irLetter.html`)**: new "Horizons / Formation Tops:" section (`data-table
  keep-together`, same pattern as Casing Program including the `{#else}` "No formation tops
  recorded." fallback) inserted between Well Location and Casing Program per the user's explicit
  placement request, with the existing `tops_remarks` rendered as a `Remarks:` line under the table.
  Removed the now-redundant "Formation Tops" row from the Program Details spec-table (user confirmed
  dedup) and renumbered the trailing `Table N.` captions (Casing Program 2→3, Area Water Wells 3→4,
  Approval 4→5).
- Scoped as a bounded fix via the brainstorming skill — user explicitly declined broader "enterprise
  ready" polish for this pass (letterhead/stamp/pagination were already judged sufficient) and asked
  to scope future asks with concrete pain points instead.
- No existing Java tests cover `IrLetterDataAssembler`/`IrLetterData` (not even the `CasingRow`
  pattern this mirrors), so none were added — verified via `mvn -q -o compile` only (clean build,
  agwa-planning's `quarkus:dev` was live so `clean` was avoided per prior incident).

## 2026-09-15

### IR "Submit for Review" → SAP AAE workflow trigger, end to end

Wired the wwell-ir Submit for Review button to SAP AAE's workflow engine, in the exact order the
flow requires: **mint workflow id → call SAP /trigger → only on SAP success, stamp the IR header.**

- **`SapService`** (`core/services/sap/`) posts `POST {sapServiceUrl}/trigger?native_response=false`.
  The three `HttpContext` opt-outs on that call are load-bearing, each for a failure reproduced
  live: `SKIP_AUTH` (authInterceptor was attaching AGWA's own JWT to an external host — captured on
  the wire), `SKIP_AUTO_LOGOUT` (errorInterceptor treats any 401 as session expiry, so one SAP 401
  signed the user out of AGWA mid-submit *and*, returning `EMPTY`, stopped the store's own error
  handler from ever running — spinner stuck, id unrecorded), and `SUPPRESS_GLOBAL_ERROR` (the store
  raises its own toast). Regression test in `sap.service.spec.ts` asserts all three.
- **`WwellIrStore.submitIrForReview`** runs the three steps. A SAP failure surfaces
  `sapTriggerError` and leaves the header untouched — the PATCH is never reached. Removed the old
  `submitIrForReview()` service call: it POSTed to an endpoint that never existed (404) behind a
  `catchError` that fabricated success, so the status was never actually persisted.
- **agwa-planning**: `GET /planning/api/v1/sap-workflow/next-id` (new — wraps `get_wf_next_id_fnc`,
  added to `EXAD_AGWA_QUERIES_PKG`). The `PATCH .../integrated-requirements/{irSeq}/sap-workflow`
  already existed and wraps `update_ir_sap_wf_prc`.
- **New standalone service `sap-service`** (`~/Downloads/Misc/sap-service`, Quarkus 3 / Java 21,
  port 9090) mocks SAP's `/trigger` contract: 200 `{"message":"Agents were successfully resolved"}`
  and pydantic-shaped 422 `detail[]`. Deliberately separate from agwa-planning — it is a test
  double, not part of the product — and deliberately unauthenticated, because the real call carries
  no AGWA token either. 4 tests green. Point `sapServiceUrl` back at the real host when on the
  corporate network; no code change needed.

**Why the mock exists:** `sap-dev.apps.ocpb.enp.aramco.com.sa` is NXDOMAIN off the Aramco network
(so is `eccenterprisegis...`), so the reported "error on Submit for Review" was environmental. That
investigation is what surfaced the two interceptor bugs above.

**Verified live through the UI**, not just statically: `next-id` 200 → `POST :9090/trigger` 200 →
`PATCH .../9006/sap-workflow` 200, with `exad_gwd_ir_header` confirming `sap_wf_id=9053`,
`sap_wf_status=SUBMITTED` and the mock's log confirming it received `ALAMMX1O_IRA_9053`. The failure
path was proved by pointing `sapServiceUrl` at a dead port: SAP call refused → **no PATCH fired**,
session survived, button re-enabled, error toast raised. Config restored byte-identical after.

**Known gaps (not fixed):**
- The list read still derives IR status from `publish_flg` alone (`wwell-ir-summary.mapper.ts`);
  nothing reads `sap_wf_status`, so the submitted status reverts on refresh.
- `sap_wf_id` is a `NUMBER` column and `update_ir_sap_wf_prc` takes `p_wf_id IN NUMBER`, so only the
  sequence (`9053`) is stored — the composite `ALAMMX1O_IRA_9053` sent to SAP is reconstructed from
  network id + scenario + seq, never persisted whole.
- `get_wf_next_id_fnc` shares `exad_gwd_sq01` with `ir_seq`, so ids come out as `..._9053`, not the
  short `..._0006` in the spec screenshot. Matches the proc as supplied.
- A network-level SAP failure toasts the browser's raw "Failed to fetch" rather than the store's
  "Failed to trigger the SAP review workflow" default.

### Submit for Review gave no feedback on success

Follow-up on the same flow: clicking Submit for Review looked like it did nothing. The whole
three-step flow completes in ~200ms locally, and its only visible trace was the button quietly
disappearing (status leaves `WWELL_IR_SUBMITTABLE_STATUSES`, so `canSubmitForReview` drops it).

- **Success toast** (`wwell-ir.component.ts`) — new settled-edge effect on `updatingIrStatus`,
  mirroring the existing `creatingIr` save effect exactly, including its "skip when the error slot
  is set" guard so a failure never double-reports. Toasts `"IR-9006 submitted for review."`.
- **Loader**: the editor footer's button spinner was already correct — measured live at 11ms→221ms
  before the button is removed, so it works and is simply too fast to notice against a local mock.
  Left as-is rather than adding an artificial minimum duration. The *read-only view's* "Request
  Approval" button, however, only swapped its label to "Submitting…" with no spinner — brought in
  line with the editor (`mat-spinner` replacing the `send` icon, `MatProgressSpinnerModule` added).
- **`errorMessage` fallback bug** (`wwell-ir.store.ts`): a refused connection arrives as an
  `HttpErrorResponse` with `status: 0` whose `error` is the transport's own `TypeError`, so the
  helper's "prefer the backend's `{ message }`" branch surfaced `"Failed to fetch"` verbatim as if
  it were a server message. Now returns the caller's own copy for `status === 0`. Affects every
  toast this store raises, not just SAP. Covered by a new store test (TDD: RED then GREEN).

**Method note:** my first measurement said the spinner was stuck on for 4s+ after a fully successful
submit. That was a false positive — I had captured the button node before clicking, and it is
*detached* on success (`document.contains(...) === false`), freezing its last state. A second
attempt then reported the button vanishing at 16ms, also wrong: the live-query selector matched on
the `send` icon's text, which the spinner *replaces*. Only the third measurement (live query on
`footer.ire__footer button`, matching the label alone) was sound. Worth remembering — a captured
node and a text selector that overlaps the state being measured both lie confidently.

Verified live end to end after the change: spinner visible, `"IR-9006 submitted for review."` on
success with all three calls 200; against a dead port, only `"Failed to trigger the SAP review
workflow"` and **no PATCH**. Config restored byte-identical. Lint clean, 452/452 Jest tests pass.

### `workflow_id` stopped carrying the network id/scenario suffix

Per request, `SapTriggerRequest.workflow_id` now sends the raw minted seq as-is (`String(seq)`,
e.g. `"6"`) instead of the composite `{NETWORK_ID}_IRA_{seq}` string. Removed
`buildSapWorkflowId`/`WWELL_IR_SAP_WF_SEQ_PAD_LENGTH` from `wwell-ir-sap.config.ts` entirely —
`triggerSapWorkflow` (`wwell-ir.store.ts`) just passes `workflow_id: String(seq)`.
`initiator_network_id`/`requester_network_id` are unaffected, still the plain network id.

### Approval Workflow sidebar wired to real SAP `GET /display`, mock chain removed

The IR "Approval Workflow" sidebar (`wwell-ir.component.html`) previously rendered a client-side
mock chain (`wwell-ir-chain.mock.ts`, picked deterministically off `irSeq`) behind a "Mocked" chip.
Replaced end to end with SAP AAE's real `GET /display?process_id=1406&wf_obj_id={sap_wf_id}`.

- **`sap-service` mock** (`~/Downloads/Misc/sap-service`): new `SapDisplayResource` (`GET /display`)
  alongside the existing `/trigger`. Deterministic per `wf_obj_id` (hashed mod 4, same "stable
  across re-fetches" reasoning as the mock chain it replaces) across a fixed three-level
  "Geological Operations" chain (Initiator → Lead Geologist → Manager Ground Water); missing
  `process_id`/`wf_obj_id` → 422 in the same `SapValidationError` shape `/trigger` already uses.
  New DTOs `SapWorkflowHeader`/`SapRemark`/`SapApprovalStep`/`SapWorkflowStatusResponse`. 5 new
  tests (9/9 green), README updated with the new contract.
- **`SapService.getWorkflowStatus(processId, wfObjId)`** (Angular) — same three cross-origin
  `HttpContext` opt-outs as `trigger()` (SKIP_AUTH/SKIP_AUTO_LOGOUT/SUPPRESS_GLOBAL_ERROR), now
  shared via a `sapContext` getter. New model `sap-workflow-status.model.ts`.
- **`IntegratedRequirement.sapWfId`** (new field) — the detail GET's `exad_gwd_ir_header` block
  already carried `sap_wf_id`/`sap_wf_status` in its JSON (`get_ir_data_prc`); only the Angular side
  was never reading it. Now flows through `IrHeaderRow` → `mergeIrDetailBlocksIntoIntegratedRequirement`.
  The list endpoint doesn't have it (`sapWfId: null` default in `wwell-ir-summary.mapper.ts`), so
  it's only known after a selection's detail fetch resolves one.
- **`WwellIrStore.loadIrApprovalTimeline`** reshaped from `rxMethod<number>` (irSeq) to
  `rxMethod<{irSeq, sapWfId}>`, called internally — from `loadIrDetail`'s and `createIr`'s success
  handlers once `sapWfId` is known, and again from `triggerSapWorkflow`'s success so the sidebar
  updates immediately after a submit instead of waiting for a reselect. No longer a public store
  method. `sapWfId === null` short-circuits (no SAP call, chain left untouched — it still backs
  `chainBorderColor`'s accent strip in edit mode, not only the view-mode sidebar).
- **`wwell-ir-approval.mapper.ts`** (new) maps SAP's `approval_chain` onto the existing
  `ApprovalChainStep[]` shape the shared `app-wwell-approval-timeline` renderer already knows how to
  draw. Status heuristic (SAP's exact semantics aren't documented to us): a level with a real
  `response` is approved/rejected (rejection = case-insensitive "reject" match); the *last* level
  with a real `received_date` but no response is `in-progress` (currently awaiting action); earlier
  such levels (e.g. the Initiator's own receipt) read as `approved` (already passed); unreached
  levels are `pending`. 7 mapper tests cover just-initiated / mid-chain / fully-approved / rejected /
  date-fallback cases.
- Removed `wwell-ir-chain.mock.ts` and the "Mocked" chip entirely. Sidebar now shows "Not yet
  submitted for review." (timeline hidden) when `sapWfId` is null, "Loading status…" while the SAP
  call is in flight, and the real per-level chain otherwise.

16 new/updated store tests, 60 wwell-ir + sap tests green, 465/465 full Jest suite green, lint
clean, production build clean.

## 2026-09-20

### wwell-ir editor — Attachments card showed the old doc name after Replace

- **Symptom:** on 7.1/7.2, picking a replacement via the swap icon left the row showing the *old*
  file's name, size and type icon (with the "not uploaded yet" note), while View opened the new file.
- **Root cause:** `wwell-ir-editor.component.html` resolved name/size/icon with
  `stored ? stored.X : pending!.X`. On Replace both exist until the upload lands, so the stored
  (old) record always won — the reverse of `viewAttachment`/`removeAttachment`, which prefer the
  staged file. Backend was fine (`IrAttachmentStorageService.store` clears the slot and returns the
  new name); the post-upload path was fine too (`withAttachment` swaps the slot's record).
- **Fix:** the three expressions now prefer `pending` over `stored`. Template-only change.
- Existing wwell-ir Jest suites green (63 tests); `ngc --noEmit` on the app config clean. No new
  specs, per the standing "defer spec coverage during the wwell-ir redesign" call. Not reproduced in
  a live browser (dev server/backend weren't running).

### wwell-ir 1.0 Wellbore Details — Target Aquifer is now a read-only field

- `wwell-ir-form.schema.ts`: `targetAquifer` changed from a required `select` (formation options) to a
  read-only `text` field with the same `placeholder: 'auto'` + hint as Target Depth. `required` dropped
  — a permanently-disabled control is excluded from validity, so it would be dead weight.
- `wwell-ir-editor.component.ts` (`applyLinkedRequestWell`): removed the `setLinkedFieldLock(...,
  'targetAquifer', ...)` call (it `.enable()`d the control whenever the linked well had no aquifer,
  which would have made the read-only field editable again), and the field is now blanked when the
  newly-linked well supplies none, so a previous link's value can't linger un-clearable.
- Known limit, unchanged: the value only comes from the eligible-wells list (`target_form`), which
  can't resolve an already-saved IR's link, and `exad_gwd_ir_header` has no column for it — so a saved
  IR reloads with Target Aquifer blank. Previously a hand-picked value reverted after save anyway.
- `ngc --noEmit`, eslint on both files, and the wwell-planning Jest suites (67 tests) all pass. Not
  checked in a live browser.

### Comment cleanup

- Removed every comment (170 in `wwell-ir-editor.component.ts`, 55 in `wwell-ir-form.schema.ts`) using the
  TypeScript parser, so nothing inside strings was touched; code is identical modulo comments (checked by
  printing both ASTs with comments off). `ngc --noEmit`, eslint on both files and the wwell-planning Jest
  suites (67 tests) pass. `console.log` calls were left as-is — they aren't comments.

### wwell-ir — first `eligible-for-ir` red in Network tab + Target Aquifer not populating

- **Red first `eligible-for-ir` row:** not a backend failure (endpoint 200s every time, ~40 ms). `loadLinkedRequestWells`
  is triggered in `ngOnInit` and again by the first-selection effect; as a `switchMap` rxMethod, the second trigger
  aborted the first in-flight request, which Chrome draws red as "(canceled)". Proved with a forced race (delay that URL,
  re-enter the route: two loads 2 ms apart, first aborted after 3 ms). Fixed: `switchMap` → `exhaustMap` in
  `wwell-ir.store.ts`; the same race now sends one request that completes. (The red `permissions` :8080 and SAP `display`
  :9090 rows are just services that aren't running.)
- **Target Aquifer empty, two independent causes:**
  1. *New IR (link picker):* the live local Oracle was stale — `exad_rcd_prewap` had no `target_form`/`expl_wb_name` and the
     old `get_ir_wells_prc` body (init scripts only run on a fresh volume), so the API returned `targetAquifer: null`. Applied
     `ALTER TABLE` + `target_form` seeds + re-ran `04-agwa-queries-package.sql` on the live container. `expl_wb_name` left NULL
     on purpose (seed values don't match the Supporting Business dropdown options — open decision).
  2. *Saved IR (what a reload shows):* the eligible list can't resolve an already-linked well, and the detail's
     `EXAD_RCD_PREWAP` block (prod returns `p.*`) carried `target_form` but Angular never read it. Added `target_form` to
     `IrLinkedWellRow` and `targetAquifer: linkedWell?.target_form ?? existing…` in
     `mergeIrDetailBlocksIntoIntegratedRequirement`; the local `get_ir_data_prc` stand-in now emits `target_form` too.
- Also refreshed the stale `IrEligibleWell` doc comment (Target Aquifer is now always read-only).
- **Verified live (headless browser + curl):** saved IR-9006 shows `Target Aquifer: Umm Er Radhuma`; picking HAIL_500 → `Biyadh`,
  HAIL_615 → `Wasia`, field disabled; 40 concurrent API calls all 200; one `eligible-for-ir` request per reload. ESLint clean,
  full Jest 84 suites / 470 tests green, `ngc --noEmit` clean. Did not save a new IR end to end (would create/delete a row in
  the dev DB); the saved-IR read path it would use is the one verified on IR-9006.

### wwell-ir 1.0 Wellbore Details — BI Number and Supporting Business are now read-only fields

- `wwell-ir-form.schema.ts`: `client` (BI Number) and `supportingBusiness` changed from required `select`s to read-only `text`
  fields (same treatment as Target Aquifer/Target Depth); dropped their option-list imports and `required` validators.
- **Supporting Business** is sourced from the linked well's `expl_wb_name` (`supportings` in the prod `get_ir_wells_prc`):
  `applyLinkedRequestWell` now patches it (blank when the well has none) and no longer passes it through `setLinkedFieldLock`,
  which would have re-enabled it. For a saved IR, `IrLinkedWellRow.expl_wb_name` is read in
  `mergeIrDetailBlocksIntoIntegratedRequirement` (prod's `p.*` block already carries it); the local `get_ir_data_prc` stand-in
  in agwa-planning now emits it too and was re-applied to the live container. `expl_wb_name` seeds restored — a text field can
  show `Exploration`/`Producing`, which the old dropdown couldn't.
- **BI Number has no data source anywhere** (prod `get_ir_wells_prc` returns no BI column; `exad_rcd_prewap` has none; Active
  Well takes BI from a rig block), so it is read-only and blank until the proc/table supplies one — left unwired on purpose
  rather than guessing a column name.
- Verified live: saved IR-9006 shows `Supporting Business: Exploration`; HAIL_500 → `Producing`, RXYD_140 → `Exploration`; a
  well with no value blanks the fields and they stay disabled (tested by temporarily nulling one row, then restored and
  checked against the 03 seed script). ESLint clean, `ngc --noEmit` clean, full Jest 84 suites / 470 tests green.

### Comment cleanup (git-staged files)

- Stripped every comment from the staged Angular files with the TypeScript parser (`wwell-ir-detail-response.mapper.ts` 70
  comments, `wwell-ir-payload.model.ts` 24; the editor and schema were already clean), then re-staged those two paths so the
  index itself is comment-free. AST-equality check (comments off), eslint, `ngc --noEmit` and full Jest (470 tests) pass.
  The agwa-planning repo's staged SQL/Java files were deliberately left alone.

### wwell-ir 1.0 Wellbore Details — bold, readable text on read-only (disabled) fields

- Root cause (measured live): Material paints disabled fields at 38% alpha, so read-only values/labels (BI Number, Supporting
  Business, Water Well Name, Target Aquifer/Depth, Surface Elevation, Coordinates) were ~2:1 contrast at weight 400 on the
  grey field fill.
- Added `ire__section--wellbore` to the section root and a scoped rule in `wwell-ir-editor.component.scss`: every field value
  in the section is semibold (600); disabled values/suffixes are `$navy`, disabled labels `$muted` — same look as the view-mode
  `dt`/`dd`. Other sections and the shared dynamic-form styles are untouched.
- Verified live: disabled value contrast 16.7:1, label 5.06:1 (AA needs 4.5:1); editable fields now semibold too. ESLint,
  `ngc --noEmit` and the wwell-ir Jest suites pass.

### wwell-ir editor — New IR opens Wellbore Details in edit; header title follows Link to Request live

- **Header title** (`ire__title`) read `ir().requestReference.wellName`, i.e. the saved/draft record, so picking a Link to
  Request filled Water Well Name in the form but the title stayed "Untitled Well" until Save. New `headerTitle` computed reads
  `requestReferenceEdit.liveValue()` while the section is open (falls back to `ir()` otherwise, then "Untitled Well"), so it
  updates the instant `applyLinkedRequestWell` patches `wellName`. `requestReferenceEdit` is now typed
  `SectionEditState<FormGroup, WwellIrRawReference>` so `liveValue()` is not `unknown`.
- **New IR opens 1.0 Wellbore Details in edit** — a constructor effect (declared after the `ir().id` one, whose
  `closeAllSections()` would otherwise undo it) calls `requestReferenceEdit.open()` when `ir().irSeq == null`. It tracks the
  whole `ir()` rather than the id because a draft's id is always `'draft'`: its object only changes on a fresh New IR or after
  Discard. `open()` is a no-op when already open, so typed input is never overwritten. The pencil is hidden while editing.
- **Unsaved-changes prompt** — step 1 being open on a draft would have made `hasUnsavedChanges` true for an untouched New IR
  and popped the "Unsaved changes" dialog on every row switch. New `hasUnsavedReferenceEdits` counts it only once the form is
  `dirty` (reads `liveValue()` so it re-evaluates per edit, since `dirty` is not a signal). Other sections unchanged.
- Specs: the two editor specs that assumed a draft opens read-only behind a pencil were rewritten for the new behaviour; no
  new specs added (deferred during the redesign). No dedicated test covers the dirty-gating.
- Verified live (dev server + mock :7070): New IR → step 1 open, title "Untitled Well"; pick HAIL_615 → title "HAIL_615"
  with nothing saved, matching Water Well Name; dirty draft + row click → "Unsaved changes" dialog; untouched draft + row
  click → switches silently; dirty draft → New IR → Discard → step 1 reopens clean with "Untitled Well"; saved IR-9004/9029
  still show step 1 read-only. ESLint, `tsc --noEmit -p tsconfig.app.json` and the wwell-ir Jest suites (63 tests) pass.

### wwell-ir 1.0 Wellbore Details — Coordinates read-only

- `coordinates` in `wwell-ir-form.schema.ts` is now `readonly: true` (placeholder `auto` + the same "From the linked well" hint as
  Target Depth/Aquifer/Supporting Business). `required` and the coordinates `pattern` were dropped — a disabled control is
  never validated, and a `*` on a field the author can't type in was misleading. The now-unused
  `WWELL_APPROVAL_COORDINATES_PATTERN` import was removed from the IR schema (the Requests/WLDA forms still use it).
- Why read-only is correct: `wwell-ir-payload.mapper.ts` never sends `coordinates`, and on read they come only from the linked
  well (`surfacen`/`surfacee`), so a hand-typed value was silently lost after Save.
- `applyLinkedRequestWell` no longer routes `coordinates` through `setLinkedFieldLock` (its `enable()` branch, for a well with no
  coordinates, would have re-enabled the field) and always patches it — blank when the well has none, like Target Aquifer /
  Supporting Business, so switching links can't leave a stale value the author can't edit. Surface Elevation still locks/unlocks.
- Verified live: New IR → Coordinates disabled, no `*`, placeholder `auto`; pick RXYD_140 → `25.4023°N, 43.8871°E`, still
  disabled, header title `RXYD_140`. No mock well lacks coordinates, so the blank-for-no-coordinates branch is by reading only.
  ESLint, `tsc --noEmit -p tsconfig.app.json`, wwell-planning Jest (67 tests) pass.

### wwell-ir editor — Sections/Timeline choice now survives editor rebuilds

- Symptom: after switching to Sections (or back to Timeline) the view snapped back to Timeline. Root cause: `viewMode` was a
  per-instance signal on `WwellIrEditorComponent` and `ngOnInit` forced `'timeline'`; the list page destroys and rebuilds the
  editor on a row switch (`isSelecting()` loading skeleton) and on the view→edit toggle, so every rebuild restarted at the default.
- Reproduced live first, with an editor-element identity probe, before changing anything (Sections selected): existing-IR Save →
  kept (same editor instance, `createIr` never touches `irDetailLoading`/selection); New IR from an open editor → kept;
  **row switch → reset**; **eye icon → Edit → reset**.
- Fix: `viewMode` is now a public `model<WwellIrEditorViewMode>('timeline')` on the editor, two-way bound from
  `WwellIrComponent.editorViewMode` (`[(viewMode)]`), a sticky signal next to `detailMode` for the same reason. `ngOnInit` removed;
  `expandedTimelineSteps` starts with every step expanded so a rebuilt editor in Timeline still opens fully expanded.
  Lives for the route's lifetime only — a full page reload or leaving the page returns to the Timeline default.
- Verified live after the fix: Sections survives row switch, eye→Edit and New IR; Timeline survives a row switch with all 7
  steps still expanded; default on a fresh load is still Timeline. The live checks did two no-change saves (open a section, Save,
  identical data) on IR-9006 and IR-9007 in the local mock, so their "updated" stamps moved. No new specs (deferred); the
  existing default-Timeline spec still covers the default. ESLint, `ngc --noEmit` and wwell-planning Jest (67 tests) pass.

### wwell-ir editor loading shimmer — follows the Sections/Timeline view

- The load shimmer (`app-wwell-ir-editor-loading`) was always the Sections layout (left rail + stacked cards), even with Timeline
  selected, so Timeline users saw a layout that vanished on load. It now takes a `viewMode` input, fed from the sticky
  `WwellIrComponent.editorViewMode` (`[viewMode]="editorViewMode()"` in the `isSelecting()` branch), so it matches the layout that
  is about to render.
- Timeline shimmer mirrors the real one: 4 header icon chips, the dot-and-line stepper (`.irel__step` / `.irel__step-rail` /
  `.irel__dot`, the same `display: contents` vs flex trick the editor uses so one card loop serves both modes), a status-pill bar
  on each card head, and the Wellbore Preview panel (320px, 260px ≤1100px, full width ≤900px). Sections shimmer is unchanged.
- The cards now come from one `@for` over `CARD_FIELD_COUNTS` (was hand-copied blocks), and the shimmer gradient is a `shimmer`
  mixin (was repeated). `.irel__preview` is `border-box`: without it the panel measured 351px at desktop and overflowed the body
  by ~31px when stacked (caught by measuring live at 1440 and 820 wide).
- Verified live by delaying the detail GET in the page and screenshotting: Timeline selected → timeline shimmer (dots, preview,
  no rail); Sections selected → rail + cards (no dots/preview); preview 320px at 1440, equal to the body at 820, no horizontal
  overflow. ESLint, `ngc --noEmit` and wwell-planning Jest pass. No new specs (deferred).

### wwell-planning — light/dark theme, Geist typography, wellbore + depth scale

- **Direction ("Instrument"):** Geist + Geist Mono (self-hosted via `@fontsource-variable/geist` and `geist-mono`, added to
  `package.json`), cool neutrals, hairline borders, a monochrome ink primary button, cobalt kept for signals only. The toggle lives
  inside the module (`app-wwell-theme-toggle` in the header of the 4 pages), defaults to the OS theme and remembers the choice.
- **Token architecture:** `shared/_wwell-theme.scss` is the single source of truth — `--wp-*` custom properties declared by
  `light-tokens` / `dark-tokens` mixins on `:root` and switched by `data-wp-theme` on `<html>` (overlays render on `<body>`, so the
  attribute has to live on the root; the `wp-` prefix keeps other features from reading them). `wwell-design-tokens.scss` keeps its
  Sass names but every value is now `var(--wp-*)`; Sass colour functions can't act on `var()`, so `tokens.alpha($c, n%)` compiles to
  `color-mix(in srgb, …, transparent)`. Status colours (`WWELL_STATUS_COLORS`, the IR/requests configs) are `--wp-st-*` trios.
- **Runtime:** `WwellThemeService` (root-provided, signals, `localStorage` key `wwell-theme` in try/catch, 260ms cross-fade guarded
  by `prefers-reduced-motion`). Material 20.2 `mat.theme(theme-type: color-scheme)` follows `color-scheme: var(--wp-scheme)`; the app
  only calls `mat.core()`, so unthemed Material buttons rendered transparent with a black label on dark — new `_wwell-material.scss`
  (`buttons`, `form-fields`) sets them from tokens on each page/dialog/editor/view root. Select panels (portalled) read the same tokens.
- **Wellbore, depth scale, letter:** the shared `features/presentation/well-bore-view` is untouched — `_wwell-wellbore.scss` re-points
  its variables and recolours its hardcoded SVG presentation attributes only under wwell-planning wrappers, so Presentation renders as
  before. Depth scale rewritten (hairline axis, muted ticks, tabular Geist Mono labels with a surface halo). The printed letter is
  `.wp-paper`, which re-declares the LIGHT token set, so the letter and the wellbore PNG snapshot embedded in the PDF stay
  paper-white in both themes (the snapshot inlines computed colours onto a white canvas); it sits on a sunken tray in dark.
- **Typography retune:** weights 800→650 and 700→600 across the module's component stylesheets (36 + 50 declarations), heavy-title
  tracking −0.01em→−0.018em, and row codes/eyebrows (`*__row-code`, `*__eyebrow` — every one shows an ID like `REQ-00231` /
  `IR-9006`) now use Geist Mono with tabular numerals. Ad-hoc radii (7/10/18px) were left as-is rather than remapped to the 6/8/12
  `--wp-radius-*` tokens.
- **Verified:** WCAG AA on sampled states in both themes (token-level script + an in-page sweep of the rendered text; 0 real
  failures after tuning the subtle/danger/tint tokens); all 29 entry stylesheets compile with `sass`; ESLint and `ngc --noEmit`
  clean; wwell-planning Jest 67 passing. Live at 768/1024/1440 × light/dark on all 4 pages: no horizontal overflow, no clipped row
  codes. No new specs, per the standing "defer spec coverage" call.
- **Known, not fixed (pre-existing, in the shared renderer):** casing / ground / water labels can overlap on some wells (e.g. the
  `18" Intermediate` and `7" Liner` labels on IR-9006); fixing it means editing the Presentation renderer, out of scope here.

### wwell-ir read display — no pills/ovals around picked options; 2.0 General reformatted

- **Symptom (light and dark):** in 2.0 General (and 1.0 Target Aquifer, Hydrogeology Aquifer/Test Type, and the view page's cards) every
  option-type value sat in a bordered 999px pill. A multi-select's picks are one newline-joined string, so the pill wrapped the whole
  block — Transmission became a large oval. Each 2.1/2.2 sub-section also drew a faint box edge.
- **Cause 1:** `.ire__view-value--badge` (editor) / `.kv-card__value--badge` (view) — removed. **Cause 2:** `.ire__group
  .ire__section--sub` reset border and radius but kept `.ire__section`'s `box-shadow`/background — now `none`/`transparent`.
- **Format:** new `app-wwell-ir-kv-value` (`wwell-ir/wwell-ir-kv-value/`) is the value half of every read row (4 sites in the editor, 1 in
  `wwell-ir-view-kv-card`). Plain values stay text; picks are listed one per line with a small dot and hanging indent once there is
  more than one (so a wrapped "Aquifer Performance Test (APT)" can't read as two picks), and a single pick is plain text.
- `KvRow.badge` renamed `options` (it no longer means "render as a badge"); only the util's 10 rows and the 5 templates used it.
- Verified live in light and dark (editor timeline + view page). ESLint, `ngc --noEmit` and wwell-planning Jest (67 tests) pass. No new
  specs, per the standing "defer spec coverage" call.

### wwell-ir wellbore view — premium panel, complete dark/light theme, legible Expand view

Scope was `wwell-ir/` only: the shared Presentation renderer (`features/presentation/well-bore-view`) is untouched, and the theme
partial moved from `wwell-planning/shared/_wwell-wellbore.scss` to `wwell-ir/_wwell-ir-wellbore-theme.scss` (only wwell-ir uses it).

- **Bug found while checking dark:** Sections view never included the wellbore theme, and even where it was included the diagram's own
  `[_nghost] .geo-axis { stroke: #000 }` (0,2,0) tied the override's specificity, so stylesheet order decided. Result: geologic labels,
  axis, WASI/UMER codes and "TOTAL DEPTH" were near-black on the dark surface. The theme now compiles to (0,3,0) under `.wbp .wbp__stage`
  (`wellbore-theme($ng-deep: false)` for the `ViewEncapsulation.None` panel; the letter and others keep the `::ng-deep` form).
- **`app-wwell-ir-wellbore-panel`** (new, `wwell-ir/wwell-ir-wellbore-panel/`) replaces three hand-rolled copies of the card (editor
  Sections + Timeline sidebar share one template; view page Well Design). Header (title, well name), readouts (total depth, static WL,
  casing strings, formation tops — only those with data), a stage with depth gridlines drawn in the diagram's own coordinates from the
  same scale/tick interval as the axis (`buildDepthTicks`/`pickTickInterval`), a legend of only the elements actually drawn (from the
  casing types and `ohFlg/gpFlg/lsFlg/perforatedFlg`), and a designed empty state. Figure size comes from the layout (aspect ratio and
  depth-scale share computed), sized with container-query units so the SVGs (`preserveAspectRatio="none"`) never stretch.
- **Expand** opens the same panel in a dialog with `FULLSCREEN_DIAGRAM_LAYOUT` + `isFullscreen` — the layout Presentation uses — so
  labels are actually readable (the inline preview is ~6–12px text by design). The panel renders itself in the `ng-template`, so there is
  one implementation. **While it is open the inline diagram is unmounted**: the shared renderer gives casing clip-paths/gradients fixed SVG
  ids and `url(#id)` resolves to the first match, so two diagrams mounted together made the dialog's casing vanish (seen live).
- **Layouts** (`wwell-ir-preview-diagram-layout.ts`): preview is taller (1000 vs 650) so shoes a few hundred feet apart get more px/ft,
  and `wellboreViewWidth` 780→870 stops the right-hand casing labels clipping at the viewBox edge (`casingCenterX` stays — left-anchored
  labels like "Flowing — SIWHP" need it to clear the "Geologic Horizons" heading; tried 385, it collided). New sidebar layout (520 wide)
  gives the drawing ~50% more pixels; in that form the leader labels are hidden (`wbp--compact`) because they render at ~6px and collide —
  hover tooltips still work and every label is in Expand.
- Depth scale: no own gradient/rounded tray any more (it sits on the stage), hairline edge only. The letter/PDF path is unchanged; the
  paper scope still resolves the light tokens (checked in dark: axis `rgb(10,13,20)` on white).
- Verified live in light and dark on IR-9006/9004/9019 + empty-state IRs: Timeline sidebar, Sections, view Well Design, Expand dialog;
  1440/1024/768 widths, no overflow, figure always inside the stage. In-page contrast sweep 0 failures in both themes; SVG label
  colours on the stage ≥ 4.9:1 (light) / ≥ 7:1 (dark). Sass (all sheets), ESLint, `ngc --noEmit`, wwell-planning Jest (67) pass. No new
  specs, per the standing "defer spec coverage" call.
- **Known, not fixed (shared renderer):** labels that land on the same depth still overlap — e.g. IR-9006's `PS @ 344` pump label on
  the `18" Intermediate @ 320` casing label, and the `SIWHP` arrow over the `GROUND LEVEL` label on IR-9019. Fixing needs collision
  avoidance in Presentation's renderer.

### wwell-ir depth scale — always runs to the target depth

- **Ask:** the depth scale must be drawn to the target depth, always. It was fed `displayDepth`, which `wwell-ir-wellbore-diagram.mapper.ts`
  computed as the deepest of target / casing rows / formation-top rows with a 500 ft floor — so a deeper row or a shallow target stretched
  or padded the scale — and the ruler's last label stopped at the last regular tick (a 3,200 ft well ended its labels at 3,000).
- **Fix at the source:** `displayDepth` is now the resolved target depth (`computeDisplayDepthFt` and `MIN_SCALE_DEPTH_FT` removed). The shared
  diagram's own vertical domain is `max(totalDepth, displayDepth)`, so it moves with the ruler and they stay aligned. The depth scale, the
  panel's gridlines and the letter now all read `targetDepth` explicitly.
- **Ruler ends on the target:** new `buildScaleTicks` (`wwell-ir-depth-scale/wwell-ir-depth-ticks.util.ts`) = the regular ticks plus the target
  depth as the final tick; a regular tick too close to print beside it (26 viewBox units) is dropped, and one that lands exactly on it isn't
  repeated. The last tick is drawn in the accent colour (neutral when no real target depth exists and the scale ends at the 1,000 ft
  placeholder). Depth axis and panel gridlines share the util, so a gridline always continues a tick.
- **Found while checking:** in the Expand dialog the new last tick and the "TOTAL DEPTH" label were cut off — Presentation's fullscreen layout
  ends the drawing exactly at the SVG's bottom edge (`80 + 860 = 940`). `WWELL_IR_EXPANDED_DIAGRAM_LAYOUT` adds 60 units under the drawing;
  the drawing itself is unchanged. (The label was silently missing there before this.)
- **Behaviour change to know about:** a casing or formation-top row deeper than the target depth now runs off the end of the scale instead of
  stretching it. There is no warning for that yet (the editor only warns on inverted casing sizes).
- Verified live on IR-9006 / 9004 / 9019: ticks end `…3,000, 3,200` / `…2,800, 2,950` / `…3,500, 4,100`, in the editor sidebar, Expand
  dialog, and the Letter tab. Sass (all sheets), ESLint, `ngc --noEmit`, wwell-planning Jest (67) pass; no new specs (standing call).

### wwell-planning theme — dark contrast dial + Appearance popover

- **Ask:** dark mode had too much contrast; wanted a custom way / slider to control it.
- **Dial, not a second palette:** the dark neutrals in `shared/_wwell-theme.scss` (page/surface steps, lines, ink/text/muted/subtle, CTA,
  tooltip, shimmer, wellbore outline/pad) are now `dial(HIGH, SOFT)` = `color-mix(in srgb, HIGH var(--wp-contrast, 50%), SOFT)`. HIGH is the
  previous dark palette (100% is byte-identical to before — verified page/surface/ink/text/CTA rgb); SOFT lifts surfaces to a lighter
  charcoal and eases text down. Accent, semantic, status and wellbore domain colours are untouched. Light theme is untouched.
- **AA holds across the range:** anchors were checked with a script at 0/25/50/75/100% — every text tier ≥ 4.6:1 on every surface (the first
  SOFT `subtle` was 4.4 and had to be brightened), control borders ≥ 3.3:1, CTA label ≥ 12:1. Live in-page sweep at 0% (worst case) on all
  four pages + the Expand dialog: 0 failing text nodes; tooltip 12.1:1.
- **Default is 50%**, softer than the old dark (ink-on-surface 13.1:1 vs 17.1:1). See the light-dial entry below for the per-theme
  variables (`--wp-contrast-dark` / `--wp-contrast-light`) that replaced the single `--wp-contrast` first written here.
- **`WwellThemeService`:** adds `mode` (`light | dark | system`) / `setMode`, and `contrast` / `setContrast` / `resetContrast`. Contrast is
  written to `<html>` as `--wp-contrast`, persisted under `wwell-contrast` (cleared when equal to the default); choosing System clears
  `wwell-theme`. Storage failures still only cost persistence.
- **`app-wwell-theme-toggle`:** keeps the one-press sun/moon switch and adds a joined `tune` button opening an Appearance popover
  (CDK connected overlay, focus-trapped, ESC/backdrop close, focus returns to the trigger): Light / Dark / System segmented radios and a native
  range slider (Soft ↔ High, live %), Reset.
- Verified live: keyboard (Home/End on the slider), persistence across reload, Reset, Light/System/Dark switching, ESC focus restore,
  popover on-screen at 375px (`cdkConnectedOverlayPush`). Sass (30 sheets + styles.scss), ESLint, `ngc --noEmit`, wwell-planning Jest (67)
  pass; no new specs (standing call).
- **Gotcha:** `viewChild.required<ElementRef<HTMLElement>>('x', { read: ElementRef })` doesn't type-check (explicit generic drops the `read`
  overload) — use `viewChild.required('x', { read: ElementRef<HTMLElement> })`. And `#ref` on a `mat-icon-button` is the Material component,
  not the element, so `read: ElementRef` is required to focus it.
- **Also fixed (UX):** the wwell-ir master-column search placeholder was 266px of text in a 159px input (40% cut off: "Search by code, well,").
  Now "Search code, well…" (132px); the full "by code, well, request or client" wording moved to `aria-label` + `title`.
  **Found, not fixed (needs a design call):** the status-chip strip is 436px of chips in a 182px window with no scroll cue, so
  "Submit for Review" / "In Review" and most of "In Progress" are invisible until you scroll a strip with a hidden scrollbar.

### wwell-planning theme — contrast dial for light too

- **Ask:** allow the contrast slider in the light theme as well (a dimmed, lower-glare look, like dark's Soft end).
- **Per-theme dials:** `_wwell-theme.scss` now has `dark-tone()` / `light-tone()`; each dialed token is `color-mix(in srgb, HIGH <dial>, SOFT)`
  reading `--wp-contrast-dark` (fallback 50%) or `--wp-contrast-light` (fallback 100%). Light's High end is the unchanged standard palette and
  is the default (a fresh light theme looks exactly as before); Soft (0%) dims page/surface/lines to a cool grey (surface `#ebeef2`, page
  `#dde1e8`) and darkens ink/text and the fixed-colour text (accent, danger, success, warning, wellbore ground/target/actual/water) so they
  keep pace with the darker grounds. 34 light tokens are dialed (55 in total with dark's 21).
- **`.wp-paper` never follows the dial:** `light-tokens($dialed: false)` returns the High values untouched — the compiled `.wp-paper` block is
  byte-identical to before, and a live probe at light 0% still resolves paper to white / ink `rgb(10,13,20)`. The IR letter and the wellbore
  PNG that ships in the PDF are unaffected.
- **Service:** `WwellThemeService` keeps a dial per theme (`DEFAULT_CONTRASTS = { dark: 50, light: 100 }`); `contrast` / `setContrast` /
  `resetContrast` / `isContrastDefault` act on the theme that is showing. Both CSS variables are always written to `<html>`, so a theme
  switch repaints at the right contrast in one step. Storage: dark keeps `wwell-contrast` (an already-saved value still applies), light
  uses `wwell-contrast-light`; a value equal to its default clears its key.
- **Popover:** the slider is always enabled; label/aria-label/hint follow the theme ("Light contrast", "Lower it to cut glare in bright rooms.").
- **AA check:** scripted at 0/25/50/75/100% — the bar is "no pairing worse than it is at High today" (the all-grounds metric is stricter than
  real usage, so current values already sit at 4.3–4.5 on it): every fixed-colour token at Soft is ≥ its High-end value; ink ≥ 9.6, text ≥
  7.5, muted ≥ 5.4, subtle ≥ 5.0, control border ≥ 4.8. Live in-page sweep at light 0% on all four pages + the Expand dialog: 0 failures.
- Verified live: default 100% (Reset disabled), Home → 0% moves only the light variable/key, dark stays at 50%, Light↔Dark keeps each theme's
  value, Reset in light clears `wwell-contrast-light`. Sass (30 sheets + styles.scss), ESLint, `ngc --noEmit` pass; no new specs (standing call).

### wwell-planning UX audit pass (requests / WLDA / land-affairs pages, both themes)

- **Search placeholders** on Requests, WLDA Approvals and Land Affairs Approvals were cut off in the 159px input ("Search by req #, clier").
  Now "Search req #, client…" (143px, measured live); the full "by req #, client or well name" wording moved to `aria-label` + `title`
  (same fix as the IR page).
- **Approval Chain header** (`wwell-approval-timeline`): "Approval Chain — REQ-\n00252" broke mid-code in the narrow column. The title is one
  flex item now with the code in a `white-space: nowrap` span, so it wraps at the space ("APPROVAL CHAIN —" / "REQ-00252"). First attempt
  made the code its own flex item (it jumped to the far right) — caught only by looking at the screenshot, not by the geometry checks.
- Checked and clean: no horizontal overflow on any of the four pages at 1024 / 768 / 375.
- **Found, not fixed (needs a call):** status-chip strip on IR (3 of 5 chips hidden, no scroll cue); every page load shows stacked red
  "Failed to fetch" / "HTTP 404 Not Found" toasts that overlap the detail header's status pill; "New Request" primary button also appears on
  the two approvals queues; Land Affairs' two-line title pushes its list ~22px lower than the other pages; selected record / view / filters
  are not in the URL; broken AGWA logo in the app shell (outside the module).
- Sass (30 sheets + styles.scss), ESLint, `ngc --noEmit`, wwell-planning Jest (67) pass; no new specs (standing call).

### sap-service, New IR button, wellbore statistics, timeline dots, themed Letter

- **sap-service started:** `~/Downloads/Misc/sap-service` is a standalone Quarkus mock of SAP AAE's `/trigger` and `/display` (port 9090, matches
  `sapServiceUrl` in `external-config.json`). Started with `./mvnw quarkus:dev -Dquarkus.console.enabled=false` (no `clean`). Health `UP`; the IR
  page's "Approval Workflow" sidebar now loads and the "Failed to load the SAP approval workflow status" toast is gone. The remaining "Failed to
  fetch" on the other pages is the daily-operations/email service on 8080, which is not running (planning on 7070 is).
- **Incident:** `shared/wwell-theme-toggle/wwell-theme-toggle.component.scss` was found truncated to 0 bytes (mtime 17:32, after my last edit) — the
  toggle rendered unstyled (icons stacked, no border, 40px). Cause unknown (not one of my commands; the file was open in the IDE). Restored from
  the staged copy, which held every edit; re-verified live (32×32, joined border).
- **New IR button** (`wwell-ir.component.{html,scss}`): was 40px tall beside the 32px toggle group, its "+" stranded left, and `box-shadow: none`
  stripped the CTA's own depth token. Now a full-width primary action row (`.wwell-ir__actions`) sharing the toggle's 32px height, plus icon in a
  tinted chip that turns a quarter on hover, `var(--wp-cta-shadow)` depth, press/focus states, and a real busy state (CSS ring + "Creating…",
  `aria-busy`) instead of just greying. Reduced-motion respected. Checked light/dark; busy state checked by cloning its markup (a real click would
  create a record).
- **Wellbore statistics** (`wwell-ir-wellbore-panel/`): new pure util `wwell-ir-wellbore-facts.util.ts` derives everything from data the diagram
  already draws — stat tiles (total depth, static water level, water column, deepest shoe with size/type, pump setting), a well-profile bar
  (surface→TD: cased vs open/below-shoe share, water and pump markers), a casing program table and formation tops table. A shoe deeper than the
  target depth is flagged (tile + row + "below TD" text) — closes the "deeper than target depth" gap noted earlier. In the Expand dialog the
  extras sit in a right-hand rail beside the diagram (grid; stacks under 900px); compact sidebar gets the tables the hidden leader labels lose.
  Added `$radius-pill` to the design tokens. No new specs (standing call) — the util is pure and easy to spec when that pause ends.
- **Timeline circles:** `.ire__tl-dot--done.ire__tl-dot--active` — Timeline view opens every step, so a completed circle was also "active" and the
  later `--active` rule repainted its ring/halo cobalt. Done now wins: green fill, green ring, green halo (checked computed styles: all six done
  circles green, the pending one keeps cobalt).
- **Letter follows the theme:** the sheet no longer carries a permanent `.wp-paper` (it is themed, and follows the contrast dials). Two safeguards so
  paper stays paper: (1) `captureWellboreSnapshot` now rasterizes an off-screen copy of the diagram row inside a `.wp-paper` wrapper, so the PNG sent to
  the PDF is ink-on-white whatever the screen theme — verified: capture in dark vs light gives an identical pixel hash (3468×2520, 96.06% white);
  (2) `beforeprint`/`afterprint` pin the sheet back to `.wp-paper` while the browser prints (checked while in dark). The server-side PDF is unaffected.
  Sweep on the Letter tab: 0 failing text nodes at dark 0/50/100% and light 0/100%.
- **Test-harness note:** zsh doesn't word-split `set -- $combo`, so an empty value wrote `--wp-contrast-dark: %`, which invalidates every dark token
  (black on navy). The app never writes that (the service clamps and always emits `N%`), but an *invalid* value bypasses the `var(--x, 50%)` fallback.
- Sass (30 sheets + styles.scss), ESLint, `ngc --noEmit`, wwell-planning Jest (67) pass.

### Full test IR (IR-9065) — HAIL_500, every section populated

- **What:** one IR created through the real API (`POST /planning/api/v1/integrated-requirements`, all six table blocks INSERT, the same shape
  `buildWwellIrBulkSavePayload` produces) linked to HAIL_500 (prewap 5009 — one of the two wells with no IR yet). Read back and checked against the
  payload row by row, then checked in the app (all sections "Completed" except Attachments; Wellbore Preview + Expand verified).
- **Contents:** 5 casings per the user's program — Conductor 30" @ 120, Surface 24" @ 400, Intermediate 18" @ 1,500 ("a8" read as 18), Production
  13" @ 2,000, Liner 9" @ 3,300; well design flags Open Hole (6 1/2"), Screened, Screened + Gravel Pack, pump at 800 ft; 5 tops (DMM 120, RUS 480,
  UMER 760, ARUM 1,450, WASI 2,150); 3 offset wells (EP A 1187 / 1203 / 1266); Estimated Hydrology pump-test with all six visible fields (WASI, 185 ft
  water level, 800 ft pump depth, 2,100 ppm TDS, 1,500 GPM, 3 ppm H2S); Program Details every group filled; both geologists; letter no.
  LTR-2026-0500. Draft — not submitted to SAP. (First insert used a 24/18 5/8/13 3/8/9 5/8/7 5/8 program; replaced by the one above.)
- **Local mock data changed:** `exad_rcd_prewap` 5009 (HAIL_500) `target_dpth` **3,100 → 3,800** (dev DB only; the 03 seed file still says 3,100 and
  would revert on a rebuild). The 3,300 ft liner shoe sat below the old target depth, where the depth scale ends, so the open hole / screen / gravel
  pack had no interval to draw in. With 3,800 they get 500 ft below the shoe (cased 87% / open hole 13%). Revert: `UPDATE exad_rcd_prewap SET
  target_dpth = 3100 WHERE prewap_seq = 5009`.
- **Two things learned the hard way (both changed the data after first insert):**
  - `csg_size` holds the bare number (`24`, `18 5/8`) — the shared renderer appends the `"` itself, so `24"` drew as `24""`. The form placeholder
    (`e.g., 20"`) is misleading; UI-created IRs store bare numbers. Size is part of the PK (`ir_seq, csg_size`), so fixing it was DELETE + INSERT.
  - A **7"** liner is the app's "screen liner" (Rule 2/3): open hole, gravel pack and screen all end at its shoe and their labels collide with the
    liner label. Any non-7" liner (7 5/8" tried, then the user's 9") puts them below the shoe down to TD, each labelled cleanly.
  - Casing save order matters: `05-agwa-iud-package.sql` runs the MERGE (INSERT/UPDATE) **before** the DELETE, both keyed on `(ir_seq, csg_size)`
    only. To re-use a size with a different type/depth, send it as an UPDATE (a DELETE + INSERT of the same size ends with the row deleted). By
    reading the proc, the editor's own diff (`casingKey` = type + size) looks like it hits this when a row's Type is changed but its Size kept —
    not tested in the UI.
- **Finding, not changed:** production's `update_ir_data_prc` declares `distanct`, `spec_capacity`, `plan_ss_dpth` (and every other measured
  column) as `NUMBER(22)` — scale 0 — so decimals are rounded on save (2.4 km → 2, 7.81 GPM/ft → 8, sub-sea 485.2 → 485). The local
  `05-agwa-iud-package.sql` copies it. Only `est_sta_water_lvl`, `est_water_quality`, `est_productivity`, `siwhp` are bare `NUMBER`.
- **Not populated (no column / no UI path):** BI Number (no source on the link record), Offset Wells remarks (`water_remarks` is always sent null and
  never read back), attachments (separate upload API). `gen_remarks` left null — the UI never writes it.
- Creating an IR removes its well from `GET /wells/eligible-for-ir` (eligibility = no IR yet), so only RXYD_140 is left to try the New IR flow on.

### wwell-ir depth scale — redraws when a formation top goes past the target depth

- **Ask:** keep Presentation's scale rule — draw around whichever is deeper, the deepest formation top or the target depth — but in the IR base
  it on the target depth and redraw only once a top is added below it. Presentation's `selectDisplayDepth` (`core/store/shared/well-data.selectors.ts`)
  is `max(target/current depth, deepest planned top, deepest actual top) + 500 ft`; `presentation/` and the shared renderer are untouched.
- **Mapper** (`wwell-ir-wellbore-diagram.mapper.ts`): `displayDepth = max(resolved target depth, deepest renderable formation top)`; `totalDepth` /
  `targetDepth` stay the target, so the "TOTAL DEPTH" label and the open hole / screen / gravel pack interval stay on the target. The shared diagram's
  domain is `max(totalDepth, displayDepth)`, so the drawing follows. No padding (the ruler still ends exactly on what it is drawn to). It reacts to
  live editing too — the editor feeds the mapper the Formation Tops FormArray while a row is being edited.
- **Ruler / gridlines / Letter:** new `resolveScaleDepthFt` (the same `max(totalDepth, displayDepth)`) in `wwell-ir-depth-ticks.util.ts`;
  `buildScaleTicks(scaleDepth, drawingHeight, targetDepth)` now marks the target as its own accent tick and, when the scale runs past it, ends
  on the scale's end as a neutral tick (dropped if it is too close to the target to print beside it). `app-wwell-ir-depth-scale` got a
  `targetDepth` input; the panel (ruler + gridlines) and the Letter bind `scaleDepth()` + `targetDepth`.
- **Unchanged on purpose:** only tops extend the scale, as in Presentation — a casing shoe deeper than the target still runs off the end (and is
  still flagged "below TD" in the panel). Default case (no top past the target) is identical: ruler `… 3,500 [3,800]`.
- **Verified live on IR-9065 (target 3,800):** typing 4,300 into the WASI depth in the editor (unsaved) → ruler `… 3,500 [3,800] 4,000 4,300`,
  10 gridlines, WASI label at the bottom edge unclipped, TOTAL DEPTH still 3,800, in the sidebar and the Expand dialog; cancelling the row edit
  returns it to `… [3,800]`. Then saved WASI at 4,300 temporarily: the Letter draws the same extended ruler; restored to 2,150 afterwards
  (DB re-read). `ngc --noEmit`, ESLint, Jest (wwell-planning + core selectors + presentation, 160) pass; no new specs (standing call).
- **Seen while checking, not changed:** the Formation Tops "Sub-sea" column (editor table and Letter) shows floating-point noise —
  `485.20000000000005`, `-154.79999999999995` — because sub-sea is recomputed as elevation − depth on the client instead of using the stored
  (rounded) value or rounding the result. Also, cancelling an inline row edit left the editor's unsaved-changes guard armed (it prompted when
  opening the view page).

### wwell-ir wellbore panel — profile first, then the diagram, then the figures

- **Ask:** re-order the Wellbore Preview panel to Well profile → wellbore diagram → the readout tiles (Total depth / Static water level / Water
  column / Deepest shoe / Pump setting), and improve the diagram's UX. Panel-local only (`wwell-ir-wellbore-panel/`); the shared renderer and
  `presentation/` are untouched.
- **Order:** template is now header → profile → diagram (`.wbp__stage`) → legend → tiles → casing program / formation tops. Expand dialog: the
  profile takes a full-width row under the header (`grid-template-areas: head / profile / stage+stats / stage+facts / legend+facts`); below 900px
  it stacks in DOM order.
- **Well profile redesigned (user: "better design of well profile, skinny, more informative, items reflected"):** the single 10px bar + four
  key lines became one strip carrying every item, in a card ~119px tall in the sidebar (was ~135px).
  Lanes on one shared width: formation tops (tick + code) above; the **track** below — one segment per string where it runs (shoe to shoe), the liner
  in its own tone, the open stretch hatched — then **pins** for static water (round head) and pump (diamond head) with their values. Under it,
  Cased / Open hole as range + share. Header right: `0 – 3,800 ft`. Wider forms (view page, Expand) put each figure on one line and the
  segments say more ("18″ Intermediate", "Open hole" chip); the open segment's screen / gravel pack are named only when there is room (≥13rem),
  not drawn over the hatch (tried — noise at sidebar width).
  New files: `wwell-ir-wellbore-profile.util.ts` (model: segments/tops/markers/facts/aria description; equal-depth strings resolve to the narrower;
  gravel-pack rows are not strings; tops past TD are off the strip) and `wwell-ir-wellbore-labels.util.ts` (greedy label placement at the strip's
  *measured* width — a `ResizeObserver` on the strip feeds a signal — trying longer text first: `Water 185 ft` → `185 ft` → `185`; a label never
  crosses another pin; a top whose code doesn't fit stays a tick). Segment text visibility is pure CSS (container queries on each segment). The
  facts util lost its profile code (`profile` moved out of `WellboreFacts`).
  Two things found while building it: (1) a pins box overlapping the track's grid cell was auto-placed into a second, zero-width column — all
  three lanes now say `grid-column: 1`; (2) a full-height pin line struck through the segment labels, so pins are a short tick into the track's foot
  plus a head below. The strip is one `role="img"` with a generated sentence (no hover, per the earlier call).
- **Profile polish (user: "use some other shape for water/pump, and more design improvement"):** water is now a drop and the pump a submersible
  pump (discharge pipe, motor body, intake) — inline SVGs hanging from the pin tick, label beside them (label offset 6→9px in the placer). Also:
  strings shade top-to-bottom like the diagram's pipe (`--wbp-a/--wbp-b`; the dark theme runs the same stops the other way up via
  `[data-wp-theme='dark']`), a small wedge at each string's shoe (a real child element, because a container can't query its own pseudo-element),
  and a 2px water-blue line along the track's foot from the static water level to TD — the water column on the strip itself (a line, not a wash).
  Card ~121px in the sidebar. Checked sidebar + Expand, light + dark.
- **Real pump + shared pictograms + tile gauges (user: "use a real pump shape", "statics must use the same icon, and on the line show how much
  below — the dot was showing from the beginning"):** new `wwell-ir-wellbore-glyph.component.ts` — one tiny inline-SVG component used by the profile
  pins *and* the readout tiles: drop (water), pump (volute with impeller ring, motor block with ribs, outlet pipe on the centre line so it hangs from
  its pin by the pipe; the earlier capsule/submersible read as a bottle/spark plug at large scale), guide shoe, and ground-bar-plus-down-arrow
  for total depth. Previewed large on light/dark before wiring. The tile's old dot/bar `locator` is now a `gauge` (`WellboreStat.glyph` + `gauge`):
  the well as a hairline, **filled from the surface down to the depth** (that is "how much below ground"), the glyph on the fill's end; the water
  column fills its own stretch (water level → TD) with the drop where it starts. Glyphs centre themselves with `translate(-50%)` so the wider
  pump needs no special-casing; pin labels stand 12px off the pin. Card ~124px in the sidebar.
  Slip caught by diffing the compiled selectors: a slice edit deleted `.wbp__pin--water` (the water pin fell back to the accent colour) — restored.
- **Tiles:** each got a locator hairline (dot = a depth, blue bar = the water column) on its foot, aligned across a row (`margin-top:auto`), so
  where each figure sits along the well is visible at a glance. `WellboreStat` gained `locator`.
- **Tried and removed (user: "some part of the well bore shows a different grey-blue background, I want it the same"):** a 7% water-blue wash
  from the static water level down (a rect in the grid SVG, behind the drawing). It read as a second background over the plot only — the axis
  column and everything above the water level stayed the stage's own tone. Gone (rect, `waterZone`, SCSS); the stage is `surface-alt` edge to
  edge, and the water level is shown only by the shared diagram's own dashed line/label and the profile bar's marker. Checked: no SVG element in
  the diagram paints a large fill (only the transparent `g.wellbore-root`).
- **Motion:** entrance only, compositor properties, once — bar draws in (`scaleX`), markers drop on, tiles rise in turn.
  `prefers-reduced-motion: reduce` turns all panel animation/transition off.
- **Tried and removed (user: "remove the reading on hover, that line causing the issues"):** a hover depth probe — crosshair line over the
  diagram, depth tag on the ruler, needle + readout on the profile, an invisible range scrubber on the bar, tile-hover linking. All of it is
  gone (component signals/handlers, template, SCSS, `wwell-ir-wellbore-probe.util.ts`, `WellboreStat.depthFt`); nothing on the panel reacts to
  hover any more except what the shared diagram already did (its own casing/label tooltips).
- **Slip caught while removing it:** the first SCSS cut ran to the wrong marker and also deleted the legend, casing/tops tables, empty state and
  the wellbore-theme include. Gates stayed green (Sass still compiled) — only a screenshot showed an unstyled legend. Restored verbatim and
  checked by diffing the compiled selector set against the pre-removal compile: only probe selectors differ.
- **Verified live (IR-9065, sidebar, dark):** order `head > profile > stage > legend > stats > facts`; hovering the diagram shows no line, tag
  or readout (DOM has none of them); tiles show their locators; legend and tables styled. `ngc --noEmit`, ESLint, Sass, Jest (wwell-planning +
  core selectors + presentation, 160) pass; no new specs (standing call).
- **Seen, not changed:** IR-9065 is no longer a draft — `SAP_WF_ID` 9067, `SAP_WF_STATUS` "In Progress" (submitted from the UI outside my
  runs). In Expand the shared diagram's own casing hover tooltip's "Cemented; shoe above Wasia top" line overlaps its "est bottom depth" row —
  that's inside the shared renderer.

## 2026-09-21

### wwell-ir wellbore panel — glass profile and a depth-reading slider

- **Ask ("still improvement, and glass effect with a custom controller slider"):** the slider's purpose was never pinned
  down (both clarifying answers came back as "UI glass effect"), so it is a **depth reader** — the one control the panel was missing.
  - *Glass:* theme tokens `--wp-glass-fill/rim/sheen/shadow` in `_wwell-theme.scss` (light + dark; overlays, so the contrast dial leaves them).
    The profile card is the backdrop — two soft pools of the water and accent colours, `isolation`+`overflow:hidden`, so the page and the plot
    stay one flat colour (the earlier grey-blue complaint). On it a frosted plate (`backdrop-filter: blur(14px) saturate(1.6)`, top rim, soft
    shadow) holds the strip and the readout; the track gets a glass-tube sheen; the reading chips and the tiles catch the same light.
  - *Slider:* a native `<input type="range">` (keyboard/touch/AT for free) laid on the strip's track, widened by one bead and pulled out half a
    bead each side so the bead's centre travels exactly the track's width (measured: slider 946.6–1213.4 over track 956.6–1203.4). A glass bead,
    focus ring, snaps to 10 ft (1 ft when TD is not a multiple of 10). It reads `readWellboreAt(profile, depth)` — string there, formation
    ("In UMER"), "N ft below water" — as chips under the strip, and lights the stretch it names with an accent ring. Not hover: the slider is
    dragged/clicked/keyed, nothing is drawn over the diagram, and nothing shows until it is first used (thumb at the surface, a hint line).
    Chips reserve two rows in the sidebar so a reading never shifts what is below; the open hole's "Screen · Gravel pack" is left to the wider
    forms (with it the string alone would take a row). `aria-valuetext` carries the same sentence; the strip is a `group` (was `img`, which
    would have hidden the input from AT), its lanes stay `aria-hidden`.
  - *Height:* a first cut with a separate rail row made the sidebar card 216px (was ~124) — against "skinny" — so the slider moved onto the track:
    186px, stable across depths. Profile/marker/top types gained `depthFt`; `readWellboreAt` lives in the profile util.
  - *Verified live (IR-9065; sidebar, Expand, view-page Well Design; light + dark):* readings at 0/185/1,250/3,300/3,800 ft (185 = "At water
    level"; 3,300 = open hole, 3,800 also shows the completion in the wide forms); Home/End/arrows/Tab focus ring; no console errors.
    `ngc --noEmit`, ESLint, Sass (compiled selectors only added, none removed), full Jest (84 suites, 470) pass; no new specs (standing call).

### wwell-ir page + wellbore panel — hairline gutters, a real type scale, an aligned bottom part

- **Ask:** "the bottom part is unaligned and random … make the fonts a little bigger, not easily readable" and "there is a lot of free space at the
  bottom, top and left of the page — fill it, leave only a line".
- **Gutters:** the page had ~40px of dead space per side (`.wwell-ir` padding 1.5rem + `.wwell-ir__detail-panel` .25rem + `.ire` .75rem) and
  20/10/11px gaps between cards. One `--wwell-gutter: 0.375rem` on `.wwell-ir` now drives the page padding and the master/detail gap
  (`wwell-ir.component.scss`), the editor's `.ire` gap and `.ire__body` gap (its padding is 0), the view page's `.irv` gap and view-layout gap
  (custom property, so it inherits). The Timeline preview sidebar is `--ire-preview-w: clamp(20rem, 27vw, 27rem)` (was fixed 320px; 389px at
  1440) — the diagram and its figures scale with its width. Sibling pages (requests / WLDA / land affairs) keep their own 1.5rem; not touched.
- **Type scale:** `--wbp-fs-micro/small/body/figure` = 11 / 12 / 13 / 17px on `.wbp`; nothing on the panel is under 11px now (it was 9.6–10.6px: eyebrows,
  strip labels, tile labels, legend, chips). Strip track 16→18px, lanes 14/18→17/21; `LABEL_FONT_PX` in the label placer 9.6→11 (it measures
  the labels it places — keep it equal to `--wbp-fs-micro`), `PIN_OFFSET_PX` 12→14 (the pump icon is 19px wide); container-query thresholds scaled.
- **Bottom part as one system** (it was a ragged flex-wrap legend, a pile of tiles with an odd fifth tile spanning the full row at twice the gauge
  length, and tables whose columns sized per row): every block is now an eyebrow + one bordered card, one rhythm (`--wbp-block-gap`).
  Legend = auto-fill grid with a fixed swatch column (labels shortened: "Water level", "Perforated" so two columns fit). Key depths = one list card:
  label left, figure right-aligned in mono, gauge under at one length for every row, the qualifier ("9″ Liner") beside the label (`WellboreStat`
  unchanged). Casing program / Formation tops share columns through `subgrid`. Wide forms (view page, Sections) lay the three cards side by side
  (`.wbp__data`); the Expand rail keeps its grid areas (`.wbp__data { display: contents }`).
- **The drawing's own type:** SVG text is set in viewBox units, so it printed at 9–10px in the sidebar and 6–9px in Expand (its figure is
  height-limited, scale 0.42). Sidebar: overrides in the panel SCSS (ruler/geologic 22 units, titles 18–19, total depth 23) and
  `WWELL_IR_SIDEBAR_DIAGRAM_LAYOUT` depth axis 105→124 wide (`depthAxisX` 72→91) so "3,800" at 22 units (66 wide, mono) is not clipped.
  Expand: the profile's header row now carries Cased / Open hole (−36px), the legend loses its eyebrow, the dialog is `min(96vh, 960px)` — scale
  0.42→0.52 — and the type is lifted a third (ruler 24, geologic 26, leader labels 26/21, in-bore sizes 28). Caps: the two-line titles ("Geologic
  Horizons", "DEPTH (FT BGL)") stay ≤19 units because the renderer's line spacing is fixed at 19–20 units — 23 made the lines overlap (seen, fixed).
- **Also fixed:** the view page uses `DIAGRAM_LAYOUT` (1040 units), where the casing remarks ("(Driven, cemented to surface)") ran ~25 units past the
  right edge and were cut mid-word; it now uses a copy 60 units wider (`LEADER_LABEL_ROOM`, local to `wwell-ir-view-well-design`).
- **Verified live (IR-9065; sidebar, Sections view, view-page Well Design, Expand; light + dark):** gaps measured 6px on all four sides; eyebrows and
  card tops line up across the three wide columns (identical `top`); readout reserves two rows so nothing shifts; tick labels clear of the viewBox edge
  (x-min 18 in Expand, 3+ in the sidebar before the extra axis room, now more). `ngc --noEmit`, ESLint, Sass (selectors removed vs the glass build: only the
  old tile/`:has`/`--top` rules, all replaced), full Jest (84 suites, 470) pass; no new specs (standing call).
- **Seen, not changed:** in the wide forms the shared renderer's "Static WL: 185 ft" label sits on the top geologic code ("DMM") — renderer-internal.

### wwell-ir wellbore panel — maximised view: no scrolling, one-line legend under the drawing, a calmer window

- **Ask:** "once we maximise the well bore view … it must not have any scrolling, everything visible, and the legends (Ground level, Water level,
  Casing, Liner, Open hole, Gravel pack, Liner screen, Formation top) must fit in one single line" — then, mid-work: "legends must be in the area
  of the wellbore view, minimize the gap in between, and reduce some size of the window".
- **Window:** `expand()` opens `min(max(92vw, 1240px), 98vw, 1760px)` × `min(max(92vh, 700px), 98vh, 1100px)` (was `min(96vh, 960px)`, then briefly
  98% / 2000×1240). The floors keep a small window whole (the figures need ~700px of height); the caps stop a 4K monitor adding only margin. The panel
  host inside the dialog is a size container (`.wp-wellbore-dialog app-wwell-ir-wellbore-panel { container: wbp-dialog / size }`), so
  `.wbp--expanded` re-grids by the dialog's own size.
- **Legend:** directly under the drawing, in the drawing's own column (`grid-area: legend`; the rail — `.wbp__data`, now a real grid item spanning
  the stage and legend rows — stands beside both). Eight entries in one non-wrapping flex row, centered, 18px between them (was spread over the
  whole dialog width); no eyebrow. Narrower dialogs (≤1190px) step the key down to 12px / 10px gaps (811 → 716px natural width); ≤1087px it wraps.
- **No scroll, by tier:** dense rail (gauge 12px, rows .22rem) fits a ≥816px-high dialog beside the drawing; `@container wbp-dialog (min-height:
  980px)` gives the rail its room back. Under 816px high (a 768–813px browser window) the three cards cannot stack (~570px), so
  `(max-height: 815px) and (min-width: 1140px)` puts them in two columns (Key depths 15rem | Casing program + Formation tops 13.5rem) beside the
  drawing and lets the key run under the drawing *and* the key depths (the drawing's column alone is ~690px, the key needs 811).
- **Drawing type:** SVG text is in viewBox units, so its on-screen size follows the drawing's scale. Stage ≤680px high lifts it a third (tick 24,
  geologic 26, leader 26/21 units); ≤600px lifts it once more (tick 28, geologic 29, leader 30, total depth 31). The casing remarks stay at 21
  units — at 24 they ran past the drawing's right edge and were cut mid-word (seen, reverted).
- **Verified live (IR-9065, dark + light):** dialog share, panel / rail scroll, legend rows and gaps, on-screen tick size — all no scroll, one legend
  row, 18px gaps, zero SVG text outside the drawing (probe in screen space): 1180×768 (tick 10.9px), 1240×768, 1280×720 (10.9), 1353×813 (12.3, the
  window in the user's last screenshot), 1366×768 (11.1), 1440×900 (14.5), 1512×982 (16.6), 1536×864 (13.6), 1920×1080 (12.3), 2560×1440 (14.2; dialog
  1760×1100). `ngc --noEmit`, ESLint, Sass, full Jest (84 suites, 470) pass; no new specs (standing call).
- **Limit (chosen):** a dialog narrower than ~1140px *and* shorter than 816px (a small browser window) keeps the single rail, which scrolls (315/208 at
  1090×768, where the key also wraps to two rows); three columns there shrink the drawing until its figures are 8–9px (scale 0.28–0.34), so the scroll is the lesser evil.
- **Seen, not changed:** the shared renderer's hover popover ("PLANNED DMM 120 ft") appears over the top geologic row when the pointer rests there.

### App shell — "Monolith" top bar + left nav, Light/Dark, Legacy switch (and an agwa-planning restart)

- **Ask:** put the Theme / Appearance control in the main top bar; redesign the left nav and top bar (logo image, icons, item order preserved); the shell
  follows Light/Dark; one toggle switches to the legacy (navy) shell; the dark shell must **not** be blue. Four mockups were shown; the user chose
  **B — "Monolith"** (pure black/white, Geist + Geist Mono, hairlines, 4px radii, active item = inverted block, red only for the bell badge and the lock chip).
- **Mechanism:** `WwellThemeService` gained `shell` (`'mono' | 'legacy'`, persisted as `wwell-shell`, written to `<html data-shell>`; `setLegacyShell()`,
  `isLegacyShell`). Component SCSS is split into partials scoped by `:host-context([data-shell=…])` — `_top-navbar-{mono,legacy}.scss`,
  `_left-sidenav-{mono,legacy}.scss` — so there is no template branching. **Legacy is the old SCSS verbatim, only re-scoped** (compiled output diffed:
  identical rule bodies apart from the scoping). `layout/_shell-theme.scss` holds the `--shell-*` tokens (light "Paper"; dark `#050505`-family neutrals)
  and `--shell-bar-h` (56px mono / 62px legacy), which `layout.component.scss`, the morning-report loading bar and the presentation canvas height now
  read instead of a hardcoded 62px.
- **Top bar:** flat 56px hairline; the 244px brand cell lines its hairline up with the rail edge; `<app-wwell-theme-toggle />` sits between the bell and the
  user menu (removed from the header of Requests, WLDA Approvals, Land Affairs Approvals and Integrated Requirements). The Appearance popover carries the
  Legacy switch (`role="switch"`).
- **Left nav:** 244 / 64px rail. A `li.sidenav__hl` glides behind the active item — `offsetLeft/Top/Width/Height` of `.sidenav__btn--active` are measured in a
  `requestAnimationFrame` (from an `effect` on `activeRoute`/`collapsed`, plus a `ResizeObserver`) into `--hl-x/-y/-w/-h`; `sidenav--glide` turns the
  transition on after the first placement, so the initial paint doesn't slide in from the corner.
- **Fixed after verifying live:** the mono bar was `content-box`, so 56px + the 1px hairline = 57px against `--shell-bar-h` and bar + content overflowed the
  viewport by 1px (814 vs 813) → `box-sizing: border-box` on the mono bar (legacy keeps its own 62 + 1, untouched by design). The username rendered in
  Arial because buttons don't inherit `font-family` → `button { font-family: inherit }` inside `.top-navbar`.
- **Verified:** full Jest 85 suites / 481 tests (new: theme-service spec ×6, top-navbar child-order test, sidenav order / single `aria-current` / highlight
  tests); `ng build` and ESLint clean on the changed files. Live (gstack browse, real mock-SSO login against the real backends): light, dark, legacy on/off,
  collapsed rail, user dropdown, Requests, Integrated Requirements at 1353×813 and 820×~800 — bar 56px, bar + content = viewport, no horizontal scroll,
  all eight nav items in the original order.
- **Left as is, by the user's call:** the broken footer logo (`assets/images/agwa-logo.svg`, 404) and the blue-tinted dark tokens of the planning pages
  (`#0f131a` family — they read slightly navy beside the true-black shell). No new tests beyond the above; nothing committed.
- **agwa-planning backend (checked and restarted at the user's request):** it was *listening* on 7070 but wedged — unauthenticated calls answered 401
  instantly, every authenticated call hung. Thread dump: all `executor-thread-*` parked on the `ReentrantLock` in `WriterHandler.doPublish`, reached from
  `RequestLoggingFilter.filter` (the first thing an authenticated request does; the 401 path never gets there). `lsof` showed stdin/stdout/stderr of both the
  `mvn quarkus:dev` launcher and the app JVM as `(revoked)` — the terminal that started them was gone, so console writes blocked while holding the log lock.
  Oracle was healthy, so not a database problem. Stopped exactly launcher 70814 + app 70898 (SIGTERM ignored → SIGKILL), restarted with
  `nohup ./mvnw -o quarkus:dev > <log> 2>&1 < /dev/null` so stdio is a file and `/dev/null` (log: the session scratchpad's `agwa-planning-dev.log`).
  Up in ~7s; `wells/eligible-for-ir`, `integrated-requirements`, `gwd-ops-members` → 200 in milliseconds, no token → 401.

### wwell-ir editor — a "+" button adds a row directly (Horizons, Casing, Area Water Wells)

- **Ask:** "to add a new record/row in Horizons, Casing, Area Well give a plus icon button — it opens one form — instead of click Edit and then click Add new; it is duplication."
- **Change:** each of the three sections' heads now has a `+` (`add`) icon button beside the pencil, grouped in the existing `.ire__section-actions`. It opens a
  **one-row form** — a card above the table (`.ire__add-block`) — built from the section's own schema `rowFields` as a flat section (`singleRowSection()` in
  `wwell-ir-editor.component.ts`). So Area Water Wells shows all 14 fields, not the table's 4, and Casing's Top-of-Liner appears when Type = Liner. The key
  fields are required in this form only (horizon: formation + depth; casing: type + size + depth; well: EP A Num + aquifer, already required). State is three
  `SectionEditState<FormGroup>` instances (`formationTopAdd` / `casingAdd` / `offsetWellAdd`) — the existing class, no new files.
  "Add" (`commitNewRow`) opens the section's own `SectionEditState` *silently* and appends the row to its live FormArray — the same array inline edits and deletes
  write to — then toasts "… added — click Save to apply." The section never flips into its big edit form. The pencil closes an open add form and opens the full one;
  the full form keeps its own "+ Add …" button (the New IR wizard still uses the repeatable group).
- **Duplicate guard:** Save matches rows on a natural key (horizon: formation; casing: type + size; well: EP A Num), so a "new" row whose key is already taken would
  silently overwrite that row as an UPDATE. `commitNewRow` refuses it with a warning and keeps the form open. `casingKey` / `topKey` / `waterKey` are now exported
  from `wwell-ir-payload.mapper.ts` and shared, so the guard can't drift from what Save does.
- **Deliberately not "unsaved":** an open, uncommitted add form is not part of `hasUnsavedChanges` — only rows already in the live arrays are (otherwise the
  Save / Discard / Stay prompt's "Save" would silently drop the half-typed row). `closeAllSections()` closes the add forms on record switch and after Save.
- **Verified live** (real mock-SSO login against the real backends; light and dark): each form opens in one click; required fields gate "Add"; the new row lands in the
  table; a second DMM horizon is refused with the form kept open; "+" on Casing doesn't collapse its step (click stopped from reaching the toggle); the pencil swaps
  the add form for the full form; inline row edit is unaffected. Save payload captured with `fetch` intercepted so **nothing was persisted** (the backend log shows zero
  writes): existing rows `action: ""`, new rows `INSERT`, and the well's TD / RPM / SWL — fields the inline row can't reach — made it into the water row.
- `ngc`, ESLint and the 7 wwell-planning Jest suites (73 tests) pass; no new specs (standing call for the wwell-ir redesign).
- **Seen, not changed:** the Horizons Sub-sea column shows floating-point noise (`212.29999999999995`) — `subSeaFt()` isn't rounded.

### wwell-ir — legacy HTML in General (Program Details) is parsed on load and saved back as plain text

- **Ask:** some legacy records hold HTML (`<p>`, `<br>`) in the General section's fields; "as soon as it's encountered, parse it, and once the user hits Save,
  update it — no HTML tags saved."
- **Root cause:** `stripLegacyIrHtml` (`wwell-ir-legacy-html.util.ts`) — which `mergeIrDetailBlocksIntoIntegratedRequirement` already applies to the eight Program
  Details columns (`completion`/`cmpl_type`, `acidization`, `dt_rmks`, `logging`, `mud_rmks`, `sampling`, `flow_rmks`, `dev_pump_test`) — only recognised the old
  `<HTML>…</HTML>` "Save As HTML" dumps (`/<html[\s>]/i`). These records hold bare rich-text fragments — `<p>…</p><p><br></p>` followed by plain option lines
  (`Open Hole`, `Screened`) — so they passed through with their tags.
- **Parser:** detection is now a whitelist of real tag names (html, body, p, br, div, span, font, b, i, u, s, strong, em, ul, ol, li, h1–6, a, sub, sup, hr, pre,
  blockquote, table, tr, td, th), so plain text with a stray `<` (`PWL < SWL`, `<5000 ppm`) is never rewritten. `<br>` and the closing `</p> </div> </li>
  </h1-6> </tr>` become line breaks; `DOMParser` decodes entities (`&nbsp;`, `&amp;`, `&quot;`); blank paragraphs (`<p><br></p>`) are dropped.
- **Save on an untouched record:** `saveAll()` answered "No changes to save." unless something had been edited, so opening a legacy record and pressing Save would never
  write the cleaned text back. The detail mapper now stamps `hasLegacyMarkup` (new optional `IntegratedRequirement` field) from the *raw* header values, and
  `saveAll()` lets a flagged record through — the header `UPDATE` then carries the cleaned text. It is deliberately not part of `hasUnsavedChanges` (that would
  raise the unsaved-changes prompt every time the user leaves a legacy record). It clears itself: every detail fetch, including the post-save refetch, recomputes it.
- **Verified:** parser against the exact strings from the user's screenshot plus edge cases (throwaway spec, deleted — no new specs, standing call): paragraphs →
  separate lines, option lines kept, `<HTML>` dumps still work, stray `<` untouched, idempotent. Live, with the detail response intercepted to inject those strings
  and writes blocked: the read view and all eight edit-form fields show no tags; Save with **no edits** now sends the record with clean text (no tags, no entities
  anywhere in the payload), while a clean record with no edits still answers "No changes to save." `ngc`, ESLint, full Jest (85 suites / 481 tests). One existing
  expectation (`wwell-ir.store.spec.ts`, "inserts the confirmed record") gained `hasLegacyMarkup: false`.
- **Not covered, for follow-up:** other remarks columns (`tops_remarks`, offset-well remarks, casing remarks, well-design flag remarks) don't go through the parser; and
  the backend letter's `LegacyIrTextUtil` (agwa-planning) has the same `<html`-only detection, so the PDF of a not-yet-re-saved record would still show raw `<p>` tags.
- **Seen in the data:** `;590`, `7;;`, `didn;t`, `9-5/8;` look like `&nbsp;` / `&quot;` / `&#39;` whose `&…` part was stripped before the value reached us — the quote
  characters are already gone from the stored text, so the parser can't restore them (entities still present in a value are decoded).
- **Dev backend log note:** it shows one write at 15:29 — an INSERT of an Area Water Well (EP A Num 3454, aquifer "test") on IR-9065. Not from my sessions (they block
  writes and hadn't opened 9065); it is a test row from another client, left alone.

### wwell-ir wellbore panel — Well Profile redesigned as a reusable component set ("Log tracks", Strata palette)

- **Ask:** replace the profile strip with direction B — log tracks on one depth axis — no design checks, a water drop at the static level, and select-a-block
  (highlight the span on the scale, and a coverage lane above the formations); Strata colours; and the profile "must be separate components so we can
  re-use, enable or disable easily any time".
- **Components** (`features/wwell-planning/shared/wwell-profile/`, all standalone / OnPush, barrel `index.ts`): `app-wwell-profile` (the strip: Covered /
  Formation / Casing / Water lanes on one axis, depth-reader slider, `selection = model()`), `app-wwell-profile-selection` (idle how-to, or what the
  selection covers with % bars; same `selection` model), `app-wwell-profile-hydrology` (yield hero + TDS / H₂S; `compact` for a rail short on height).
  Pure logic beside them: `wwell-profile.builder.ts` (diagram data → `WwellProfile`; structural `sameWwellProfile` so an unrelated edit doesn't drop the
  selection), `-coverage.util` (`coverageOf`), `-reading.util` (`readWellboreAt`), `-format.util`, `wwell-profile.model.ts`. No store — selection is a
  `model()` the host binds, which is also what lights the matching casing-program / formation-tops row (`wbp__row--lit`).
- **One switch:** `WWELL_IR_WELL_PROFILE_ENABLED` (`wwell-ir.config.ts`) is the default of the panel's `profileEnabled` input, so any place can override it.
  Off = the panel as it was before the strip (Key depths card back, no profile, no hydrology). Checked both ways live.
- **Hydrology path:** the IR diagram mapper deliberately leaves `hydrogeology: null` (`well-bore-view` marks the target top from it), so the hydrology
  travels on its own `hydrology` input — `buildWellboreHydrologyFromIntegratedRequirement(ir, liveHydrology?)`; the editor passes the live draft, so the card
  and the aquifer band follow an unsaved edit.
- **Colours:** `--wp-profile-*` tokens in `_wwell-theme.scss` (sandstone rock ramp, emerald aquifer, indigo selection, water wash, steel), light + dark,
  contrast-checked; nothing under 12px.
- **Removed:** the old strip / plate / pins / slider CSS (~630 lines of the panel's SCSS), `wwell-ir-wellbore-profile.util.ts`,
  `wwell-ir-wellbore-labels.util.ts`. The format helpers the facts util needed moved down into `wwell-profile-format.util.ts` (shared no longer depends on the feature).
- **Layout calls:** ≥1140px container (Expand dialog, wide view): left rail = Hydrology + Selection, right = tables. Narrower: the **Selection card is hidden**
  (the strip's chip and the lit table rows carry the selection) rather than stacked over the tables, and in the inline Well Design view the hydrology card
  is `compact` so all five Formation Tops rows still fit at 1353×813.
- **Found live and fixed:** (1) `.wprof button {background:none…}` beat every component class (steel bars, water column invisible) → a `bare-button` mixin;
  (2) the head readout wrapped in narrow views → single row, ellipsis, hint hidden; (3) no aquifer / hydrology → the `hydrology` input above;
  (4) **Escape cleared the selection and also closed the Expand dialog** → the strip now consumes Escape while something is selected; a second Escape closes.
- **Verified** (real SSO login, IR-9065 / HAIL_500, 1353×813, light + dark): idle, casing / formation / water selections (coverage lane, range bar + chip,
  Selection card, lit rows), Escape / Clear, slider readout, Expand from the view and from the editor preview, switch off. Edge data pushed through the editor
  *without saving*: liner shoe 4,000 ft > TD 3,800 (bar runs to TD + amber "shoe 200 ft below TD" flag) and pump 120 ft above the 185 ft water level (pin folds
  beside the drop; water label moves into the column). Builder / coverage / reader also run against 10 edge inputs (duplicate-depth strings, tops at one depth,
  no tops, no casings, water / pump outside the well, gravel-pack rows, TD 0). Dev build, `tsc`, ESLint and full Jest (85 suites / 481 tests) pass; no new specs (standing call).
- **Seen, not changed:** in the shoe-below-TD case the shared diagram's own "TOTAL DEPTH" label overlaps the liner — that is `well-bore-view`, not this panel.

### wwell-ir wellbore panel — a real 3D cutaway (Section ⇄ 3D)

- **Ask ("the current well bore view looks good but it is 2D — give proper 3D, use the best skill, look on the web / download / setup / refer"):** nothing
  was installed — Three.js 0.185 was already a dependency; cutaway technique and three docs were researched. Scope (asked): **all three panel forms** —
  compact sidebar, Expand dialog, View → Well Design "fit" form. The Presentation page stays 2D.
- **What it is:** a half-section cutaway — the back half of concentric cylinders, flat section planes on z≈0, half-ring caps (analytic, no stencil buffer).
  PBR (`RoomEnvironment` via PMREM, ACES); render-on-demand (IntersectionObserver / ResizeObserver, damped `OrbitControls`); a camera flight from face-on to
  the angled home view (skipped under reduced motion). Depth is to scale; widths follow the real casing sizes but are nested strictly, so strings never
  overlap (schematic). Strata use the profile strip's rock ramp (`bandRockSteps`, moved to `wwell-profile-rock.util.ts` — the strip's colours are unchanged).
  Colours are read from the `--wp-profile-*` tokens at runtime and a MutationObserver on `<html>` re-themes, so **any future theme flows through**.
  Selecting a casing / formation / the water column in the strip dims everything outside that span in 3D. Depth chips are stacked in depth order with SVG
  leader lines (12px, hidden in the compact sidebar). Orbit / zoom / pan, arrow keys, double-click and the Reset button.
- **Where:** `features/presentation/well-bore-view/real-3d/cutaway/` (new): `cutaway-plan.builder` (pure: data → slabs / bands / markers), `-labels.util`,
  `-palette`, `-textures`, `-materials`, `-scene`, `-engine`, `app-wellbore-cutaway`. Panel: Section/3D toggle, Reset, and a fallback to Section when WebGL
  is missing or lost (`webglUnavailable`). Only change to the old `real-3d` code: `CasingEntry` / `resolveCasingEntries` in `casing-3d.builder.ts` are exported.
- **Lazy, and a gotcha:** `@defer (on immediate)`; the 3D chunk is ~610 kB min / ~157 kB gzip (three 556 kB, new code 16 kB; esbuild measure) and is fetched
  only on first 3D. `viewChild(WellboreCutawayComponent)` in the panel's TS **silently stopped Angular splitting it** — three.js landed in the `WwellIrComponent`
  route chunk. Now a `#cutaway` template ref typed `CutawayViewHandle` (in the three-free `cutaway.types.ts`); the class is named only in `imports`.
  Checked in a dev build: the three chunk is referenced only by a dynamic `import()` and `main.js` never reaches it.
- **Jest:** `jest.config.js` `transformIgnorePatterns` allow-list gains `three/examples/jsm` (ESM addons). jsdom has no WebGL, so the engine has no unit
  test; the plan builder (18) and label layout (8) were written test-first. No more specs (standing call — said again this session; three specs started
  for the palette / scene / component were deleted).
- **Verified** (a CDP-driven software-WebGL Chrome — the gstack browser cannot create a WebGL context; IR-9065 / HAIL_500, 1353×813, dark + light):
  sidebar, Expand dialog (opens in 3D when the inline panel was), fit form (no page scroll, strip head clear of the tools), selection dimming, orbit drag →
  Reset, theme flip, and the no-WebGL fallback (seen in the gstack browser). `tsc` (app + spec), ESLint and full Jest (87 suites / 507 tests) pass; no console
  errors beyond the existing broken-logo 404.
- **Seen, not changed:** (1) `ng build` (production) **fails on the `anyComponentStyle` budget** — `wwell-ir-editor.component.scss` is 34.35 kB against 32 kB;
  that file and everything it `@use`s are identical to HEAD, so it predates this work. (2) The old `real-3d` engine / builders (`wellbore-3d-view` …) are still
  unused. (3) The 2D legend still shows under the 3D view. (4) The premium light / dark theme redesign (directions A–D) still waits on a pick; nothing of it is in the repo.

## 2026-09-22

### wwell-ir wellbore panel — the 3D is now a front cut section (a solid block, seen nearly face-on)

- **Ask ("i dont like the 3d … use ur own best decision … see attached, it looks front cut section"):** the reference is a wide, near face-on block
  with a patterned cut face, a round bore through it and pill labels on the right — not an orbiting pipe. The first 3D (a narrow half-cylinder shell seen at
  ~30° / 11°) was replaced; the engine, plan, scene and panel wiring are the same modules, reworked.
- **Composition:** the block is a real box (`plan.shellRadius` = its half-width 13.6, `plan.blockDepth` 9 — about 2/3 as wide as tall) with the well slimmed
  (widest string 4.4) so it reads as a channel through ground. Home view is near face-on: azimuth −0.26 rad, elevation 0.12, so the left side and the top (with
  the bore's half-round rim) show. The room for the chips is a **projection offset** (`camera.setViewOffset`), not a shifted orbit target, so orbiting spins
  the block in place. The top / bottom faces are the block less the bore (`ShapeGeometry` with an `absarc` notch); sides and back are flat planes.
- **Cut face:** lithology-style hatch by depth order (stipple → brick → bedding lines → coarse blocks → cross, zigzag for the target aquifer), coarser tiles
  (`ROCK_TILE` 6.4 units), drawn nine times per tile so repeats have no seam, and registered to the world (`tileToWorld`) so a pattern runs on across depth
  slabs. A hairline (`LineSegments`) outlines the face and marks each formation top. **The patterns tell layers apart; the well design carries no lithology, so
  they are not a claim about the rock.**
- **Labels:** pills (glass fill, 12px Geist Mono, a lit dot for water and TD) in one aligned column; each leader starts on the block's silhouette edge
  (front or back edge, whichever is further right on screen). `--wp-font-mono` / `--wp-font-ui` / `--wp-font-display` now exist as custom properties.
- **Verified live** (CDP software-WebGL Chrome, dark + light): fit form, compact sidebar, Expand dialog; orbit → Reset still works. `tsc` (app + spec), ESLint
  and full Jest (87 suites / 507 tests) pass. No new specs (standing call); the plan builder's existing specs pass unchanged.

### App theme — "Aurora Glass" (direction A) replaces the monochrome "Instrument" / "Monolith" look

- **Ask:** implement the Aurora Glass A theme from the direction previews (the user's earlier complaint: white buttons on dark, black buttons on light, plain type).
- **Palette:** `_wwell-theme.scss` re-mapped, both themes, still riding the contrast dials (`dark-tone` / `light-tone`): deep navy / cool paper grounds, sky
  (`#7dd3fc` dark, `#0b62c4` light) as the signal colour, rounder radii (8 / 12 / 18, buttons 12). Scripted check across the dial at 0/25/50/75/100%: every text
  tier ≥ 4.5:1, control outlines ≥ 3:1, gradient-button text ≥ 4.6:1 at every stop, shell text ≥ 4.5:1 on the frosted bar / rail over the worst aurora pool.
- **Primary action:** an aurora gradient (`--wp-cta-bg`: cyan→blue with navy ink in dark, sky→cobalt with white ink in light), glow lifting on hover. Written once in
  `styles.scss` (`.mat-mdc-unelevated-button`) and **switched on per module by `wmat.buttons`**, which sets inherited `--wp-btn-*` custom properties; anywhere they
  are unset every declaration falls back to Material's own value, so buttons in other features are unchanged. (Doing it with per-component `::ng-deep` blocks put
  ~1.5 kB into each of ten component styles and pushed the editor further past its error budget.)
- **Shell:** `_shell-theme.scss` rewritten — bar and rail are frosted (`backdrop-filter`), the current page is a tinted, ringed pane (never an inverted block),
  the avatar is a gradient circle, Outfit for the brand. The layout paints the aurora (`--wp-atmosphere`) and grain once on `.dashboard`; pages are transparent over
  it in the mono shell (`--wp-page-bg`), opaque in Legacy. Legacy still works (checked).
- **Glass:** `glass-panel` mixin (`--wp-panel-bg` / `-shadow` / `-blur`) on the IR list, detail header, tabs, approval card, editor header / sections / footer, and
  the Requests / WLDA / Land Affairs masters, detail headers and cards. Flat surfaces stay flat for controls and tables.
- **Type:** Outfit (new dependency `@fontsource-variable/outfit`, self-hosted like Geist) for page and panel headings; Geist and Geist Mono as before.
- **Verified live** (dark + light): IR editor, Well Design (fit form), compact sidebar, Expand dialog, Requests page, Appearance popover, Legacy shell.
- **Seen, not changed:** (1) `ng build` production still fails on the `anyComponentStyle` error budget — `wwell-ir-editor.component.scss` is 35.23 kB against 32 kB
  (34.35 before this theme; it was already over); the request forms sit ~80 bytes over the 20 kB warning. (2) Pages outside wwell-planning (dashboard, active-wells,
  presentations, morning report) keep their own styles — only the shell chrome and the transparent layout background reach them. (3) Dialog surfaces stay opaque
  (`--wp-surface-raised`); frosting them would need a blur on the overlay. (4) ~~The old `real-3d` builders are still unused~~ — wrong: the Presentation page's 3D toggle uses them (see the removal entry below). (5) The broken-logo 404 and its toast.

### wwell-ir — the 3D is removed; the view screen gets a type step-up

- **Ask:** "i dont like 3d lets remove it and also improve the view screen … same fonts typography, font size a little bigger etc".
- **3D removed:** `real-3d/cutaway/` deleted; the wellbore panel's Section/3D toggle, Reset and `@defer` block gone (panel restored to its pre-3D form, keeping only
  the Outfit `.wbp__heading`); `bandRockSteps` / `wwell-profile-rock.util.ts` gone (the strip computes its steps locally again); the `three/examples/jsm` Jest
  allow-list and the `casing-3d.builder.ts` exports reverted. **Left alone:** the Presentation page's own 3D toggle (`wellbore-view-toggle` →
  `real-3d/wellbore-3d-view`) — it is used and has a spec — so `three` stays installed. Say the word to remove that too.
- **View screen** (`wwell-ir-view/*`): header title 17.6 → 20.8px (Outfit), eyebrow / progress / status pill 12 → 13px, tabs 14 → 15px with a ringed active pane,
  card titles Outfit 15px (they were Geist 13px on the KV and Well Design cards), field labels 12 → 13px, values 14 → 15px / weight 500, table heads 13px and cells
  15px. Cards are glass panes like the rest of the app (`view-card` / `view-card-title` mixins in `wwell-design-tokens.scss`). Identifiers and measurements
  (IR #, Letter Number, depths, coordinates, TDS / rate / H2S, numeric table cells) are Geist Mono via a new optional `KvRow.mono`. The Letter's masthead and section
  headings are Outfit and its Date / IR # / Letter # are mono (body stays 14px). The approval card's title and its timeline text are a step up, through
  `--wtl-fs` / `--wtl-name-fs` on the shared vertical timeline (unset elsewhere, so WLDA / Land Affairs approvals are unchanged).
- **Editor header** given the same metrics as the view header (both 68px) so switching Edit ⇄ View doesn't shift.
- **Two of my own regressions caught live and backed out:** widening the approval sidebar 200 → 232px squeezed the Well Design panel until its profile strip clipped
  "Water level"; a 15px Letter body made the Coordinates / Surface Elevation pairs wrap. Both stay at their old values. The Offset Water Wells table (14 columns)
  overflowed its card at the larger type — its headings now wrap and cell padding is 0.5rem, so all 14 columns fit at 1353px.
- **Checked:** `tsc` (app + spec), ESLint on `wwell-planning`, full Jest (85 suites / 481 tests — the two cutaway specs went with the folder); Details / Well Design /
  Letter and the editor screenshotted live in dark and light. No new specs (standing call).
- **Seen, not changed:** `ng build` production still fails on `wwell-ir-editor.component.scss` (≈35.2 kB vs the 32 kB error budget; it was over before this work).

## 2026-09-28

### wwell-ir wellbore — even ground line, steady Total Depth gap, live casing / formation rows

- **Ask:** the red ground-level line looked uneven wherever the IR draws a wellbore; "TOTAL DEPTH" sometimes overlapped the completion labels; casing and formation rows
  must show in the diagram as they are typed (no Save / Add), and vanish as they are removed.
- **IR-only, by instruction:** nothing under `features/presentation/well-bore-view/` was touched (an earlier attempt that did was reverted). The renderer's own ground line is
  hidden (`.wbp__stage .ground-line`) and the panel draws one in its grid layer, centred on the bore (`groundLine` in the component, from the widest casing / open hole);
  it is crisp-edged and identical in every form. The Total Depth label is moved by an em-based `translateY` so the gap under the drawing is constant at any type size, and
  the layouts got the extra bottom room (`wwell-ir-preview-diagram-layout.ts`: preview svgHeight 1020, expanded bottom margin 68).
- **Live rows:** the editor's `wellboreDiagramData` now reads `casingPreviewRows` / `formationTopsPreviewRows` (saved rows + the row being edited or added, skipping duplicate-key
  drafts). Row delete reads the row from the list, so deleting no longer crashes on a stale index.

### App theme — neutral light / dark, one Legacy button (replaces Aurora Glass)

- **Ask:** no blue tint in either theme, a proper light and dark, a better light/dark icon, and the Appearance control removed in favour of one toggle back to the legacy layout.
- Fixed neutral palettes and solid panels with a hairline and a soft shadow; blue only on actions and the current page. The header carries a sun/moon button (one morphing glyph)
  and a Legacy (history) button; the Appearance popover and contrast dial are gone. `--wp-*` tokens in `_wwell-theme.scss`, `--shell-*` in `layout/_shell-theme.scss`.
  Contrast was scripted across both themes.

### wwell-ir wellbore panel — quieter small view, more metrics in the maximised view

- **Ask:** the small wellbore (Timeline sidebar) prints its type too big and wants refining; the bigger view should show more statistics / metrics.
- **Small view (`.wbp--compact`):** depth numerals, geologic labels and the total-depth label 11.1 → 9.6px on screen (28 → 24 viewBox units), ground label 10 → 8.4, casing sizes
  10.7 → 9.2; axis / ticks / geologic line set lighter (stroke 1.5, opacity .7, tick weight 500) so the bore leads. Card chrome one step down (title 22 → 18px, the four figures
  18 → 15px, caption 12px). This goes below the 12px floor **for the small drawing's labels only** — the user asked for it; the maximised views and the panel's text stay ≥ 12px.
- **Maximised view** (`buildWellboreFacts` gains `metrics`, `locations`, `holeSections`; topRows gain `interval`): left rail "Well metrics" — Submergence (pump − static WL; warns when the pump is
  above the water) and Uncased (TD − deepest shoe), each on the key depths' tile with a gauge. Right rail: formation tops gain a "Thick ft" column (interval to the next top; the last runs to TD). Everything
  shows only when its inputs exist and only when the dialog is ≥ 1140px wide (the wide two-rail layout); metric gauges drop below 720px of dialog height; the rails never shrink their content
  (they scroll instead of clipping). The Well Design page (fit form, ~824px) gets the thickness column only. The record's IR number sits in the dialog header (below), and the foot of the right rail is a lit
  "Location" card: the coordinates split into Latitude and Longitude **as written** (`wwell-ir-wellbore-coordinates.util.ts` parses "27.489°N, 41.698°E" or a plain decimal pair, S / W or negative
  values included; no degrees-minutes-seconds conversion — the user asked for none), each row with a solid accent badge (`swap_vert` / `swap_horiz`), the degrees large and the hemisphere as a chip, a
  wireframe globe rising from the card's right edge, and an accent rule down the left. Text that does not read as a coordinate pair is shown whole as "Coordinates". The rail's `.wbp__facts` is a flex
  column in the dialog so the card sits at the foot (`margin-top: auto`). New `irCode` / `coordinates` inputs on the panel, fed by the editor (coordinates follow the live edit) and the Well Design
  view, forwarded into the Expand template; dialog only.
- **Dialog header:** the well name is set as it always was (mono 24px with its accent rule) with the record's IR number under it (accent mono), and the "Depths in ft below ground level" caption is gone from the
  dialog (the depth axis already says "FT BGL"; the small and inline forms keep it). The test type sits at the header's right as the one word it is — PUMP (`--wp-accent`, with the panel's pump pictogram) or FLOW (`--wp-wb-water`, with the `water` waves icon), in the mono face,
  nothing round it; both colours follow the theme; `role="img"` with an aria-label and a tooltip. Rejected on the way, as too heavy or not right: a solid gradient pill with a pulsing ring, a two-line
  "TEST TYPE / PUMP" tile, an object header (IR tag above a bigger name, a chip beside it, a hairline), and a read-only PUMP | FLOW two-way switch (the user did not want both shown at once). Test type comes from the IR's `testProgram.testType` (`pump-test` / `flow-test`); anything else prints nothing. New `testType`
  input; the editor feeds the live Estimated Hydrology toggle (flipping it to Flow changes the word before Save), the Well Design view the saved value. The installed Material Icons font predates
  `water_pump` (it prints waves for it), hence the custom pictogram for PUMP. The form defaults Test Type to flow-test, so a record that never chose one reads FLOW.
- **Changed along the way:** "Strings" (count + size run) was dropped as redundant with the casing program's count badge. A "Design checks" card, a "Water column" tile (TD − static WL) and a
  "Hole sections" table (footage per string + open hole) were built and then removed at the user's request. "Into <top>" was a tile, then folded into a "Where it sits" list (formation of the water level / pump / TD), which the user then removed too. Candidates not built: elevation view (needs surface
  elevation → water / pump / TD in ft ASL; tops already carry sub-sea depth), completion summary from the well-design flags, hydrogeology estimates (units unverified).
- **Checked:** `tsc`, `ngc --noEmit`, ESLint on the panel folder, full Jest (88 / 89 suites — the one failure is the old left-sidenav "Well Profile" order spec); live at 1280×720 and 1353×813
  in light and dark (Expand dialog: no rail overflow; compact sidebar; Well Design tab); scripted contrast ≥ 5.3:1 on every new text; failing-check and dry-pump paths exercised with a
  throwaway spec (deleted, before the checks card was removed). No new specs (standing call).

## 2026-09-29 (Tuesday)

**Coordinates split into Latitude/Longitude everywhere in IR**

- User: every place in the IR shows lat and long jammed into one combined box; wanted them split
  wherever they appear. Scoped to `wwell-ir` only (not the WLDA/Land Affairs/Requests forms, which
  have their own separate coordinate fields untouched here).
- `toCoordinateAxes` (the "27.489°N, 41.698°E" → Latitude/Longitude parser already built for the
  wellbore panel's Location card) moved from `wwell-ir-wellbore-panel/wwell-ir-wellbore-coordinates.util.ts`
  to `wwell-ir/wwell-ir-coordinates.util.ts` — feature root, since four places import it now.
- **Request Reference view** (`wwell-ir-detail-rows.util.ts`, `buildRequestReferenceRows`): the one
  "Coordinates" `KvRow` is now two rows, Latitude / Longitude, each `"27.489° N"` style; falls back
  to a single "Coordinates" row when the text doesn't parse as a pair (unset or hand-typed), same
  fallback the util already uses.
- **Request Reference edit form + the IR wizard's Coordinates field** (`wwell-ir-form.schema.ts`,
  the shared dynamic-form engine): added a new optional `splitDisplay` hook on `WwellFieldConfig` —
  a field can supply `(value: string) => {label, value}[]` and `DynamicFieldComponent` renders that
  many small read-only boxes side by side (in both edit and review mode) instead of the normal
  one-input `@switch`. Kept the engine itself coordinate-agnostic — the actual lat/long regex stays
  in `wwell-ir-coordinates.util.ts`, wired in only via the schema's `coordinates` field. Still one
  underlying FormControl/model key; this only changes how it's drawn. Verified live by patching the
  control's value through `window.ng.getComponent()` (the New IR draft's Link to Request picker
  wouldn't return options against the flaky local backend at verification time) — rendered as two
  boxes, "Latitude 27.489° N" / "Longitude 41.698° E", same width as the old single field.
- **Letter tab** (`wwell-ir-view-letter.component.html/.ts`): "1. Well Location"'s Coordinates line
  is now two lines, Latitude / Longitude; added `coordinateAxes` computed using the same util.
- Wellbore panel's own Location card (already split, prior session) untouched.
- Checked: `tsc -p tsconfig.app.json --noEmit` clean, ESLint clean on `wwell-ir` + `shared/dynamic-form`,
  full `wwell-planning` Jest (101/101, no new specs). Verified live on IR-9065 (HAIL_500): Details
  tab view mode, the New-IR draft's edit-mode Coordinates field, and the Letter tab all show the
  split. No backend/model change — `coordinates` stays one string field end to end; this is display
  layer only.
- Separately: `agwa-planning`'s dev server was found wedged (see `reference_agwa_planning_dev_server_wedge.md`)
  at the start of this session and restarted (exact-PID kill + `nohup … quarkus:dev < /dev/null`);
  that also brought up its continuous-testing Testcontainers (Redpanda), which briefly made Oracle
  flaky (`ORA-17002`) — resolved on its own by the time of this session's live checks.

**Follow-up same day: Well Design tab was missing the Location card**

- User noticed the Well Design tab's wellbore panel was "out of sync" — no Latitude/Longitude,
  even though that panel already renders at a large size there (`[fit]="true"`).
- Root cause: `wwell-ir-wellbore-panel.component.html`'s Location card gated on the literal
  `expanded()` input (dialog only), while its neighbors — the metrics block and the formation
  tops' "Thick ft" column — already gate on `isFilled()` (`expanded() || fit()`). The doc comment
  ("dialog only — the other forms sit on a page that already shows it") was true for the editor's
  compact sidebar preview (that page's Request Reference rows already show it) but not for the
  Well Design tab, which shows lat/long nowhere else.
- Fix: changed the Location card's gate from `expanded()` to `isFilled()`, matching its neighbors.
  No CSS change needed — `.wbp__table--location`'s "foot of the rail" styling already lived in the
  shared wide-rail container query, not an `.wbp--expanded`-only block. The compact editor preview
  (`compact` input, `isFilled()` false) still correctly has no Location card.
- Checked: `tsc`, ESLint on the panel folder, full `wwell-planning` Jest (101/101). Verified live on
  IR-9065's Well Design tab — Location card now renders at the foot of the right rail exactly as in
  the Expand dialog.

**Same day, third follow-up: coordinates were UTM meters, not decimal degrees — real bug, not just display**

- User reported the real production API returns `surfaceNorth: 3024586.0, surfaceEast: 697244.0`
  for a well's surface location — obviously UTM northing/easting in meters (a latitude of
  3,024,586° is meaningless), not the decimal degrees (`27.489`, `41.698`) every place in this app
  had been assuming.
- Root cause, found in two places, both doing the exact same wrong thing — treating
  `surfaceNorth`/`surfaceEast` as if they were already decimal-degree lat/long and just slapping
  `°N`/`°E` on them as a template literal, with zero actual unit conversion:
  - `wwell-ir-linked-well.util.ts` → `formatLinkedWellCoordinates()` — runs when picking "Link to
    Request" for a new IR.
  - `wwell-ir-detail-response.mapper.ts` (line ~109) — recomputes `requestReference.coordinates`
    fresh on every detail load of an already-saved IR, from the joined `exad_rcd_prewap` block.
    (There is no persisted `coordinates` column anywhere in the backend — confirmed by reading
    agwa-planning's schema/DTOs — this string is synthesized client-side every time.)
  - Both bugs only ever looked right locally because the mock Oracle DB's `exad_rcd_prewap.surfacen`/
    `surfacee` columns had themselves been faked as pre-converted decimal degrees (27.4890/41.6980
    for HAIL_500), specifically so the broken template literal would happen to print something
    plausible — see that table's own schema comment in agwa-planning before this fix.
- Fix: added `wwell-ir-utm.util.ts` (feature root) — a real inverse Transverse Mercator conversion
  (`utmToLatLon`, standard Snyder formulas, WGS84) plus `parseUtmZone` (reads a bare number like `38`
  or a lettered string like `"38N"`, defaulting to `N` — every zone this app has ever seen is Saudi
  Arabia) and `formatUtmAsCoordinates` (ties them together, formats to the same `"27.489°N,
  41.698°E"` shape everything downstream already parses). Sanity-checked against the trivial
  easting=500000/northing=0 case (must decode to exactly the zone's central meridian at the equator)
  and cross-checked round-trip against a hand-rolled forward converter in a throwaway node script
  before wiring it in. Both buggy call sites now go through it instead of a raw template literal.
  `linkedWellHasCoordinates()` now also requires a parseable zone, since northing/easting alone are
  meaningless without one.
- Also reseeded agwa-planning's mock DB to match: `exad_rcd_prewap.surfacen`/`surfacee` widened from
  `NUMBER(9,4)` (max 5 integer digits — can't even hold a 7-digit UTM northing) to `NUMBER(12,4)`,
  and all 10 mock wells' values replaced with genuine UTM meters, each forward-converted from its
  own existing real decimal-degree position at the zone that actually contains it (verified
  round-trip lossless, so nothing moved geographically — including HAIL_500, prewap_seq 5009, which
  stays at its own established 27.489°N/41.698°E, zone 37). RXYD-140/145's zone was corrected 39→38
  in the process — the old value only ever "worked" because zone was never actually used before; a
  real UTM easting at zone 39 for that well's actual position comes out negative, which isn't how
  real UTM data looks. Applied to both the checked-in seed SQL (`03-agwa-queries-schema.sql`, for
  future reseeds) and the already-running container (`ALTER TABLE` + `UPDATE`, via `sqlplus` inside
  `agwa-planning-oracle`), so it's testable immediately without a reseed/restart.
  - **First pass got this wrong**: initially wrote the user's illustrative example numbers
    (surfaceNorth 3024586.0/surfaceEast 697244.0 — a real payload observed for *some* well, given
    purely to show the field format/magnitude) literally into HAIL_500's row, overwriting its own
    established real position with an unrelated well's coordinates. User caught it ("i think u
    hardcode it... i have given the format so look it") — corrected to forward-convert HAIL_500's
    own 27.489/41.698 like every other row, instead of treating the example as a fixture to paste in.
- Checked: `tsc`, ESLint, full `wwell-planning` Jest (101/101, no new specs — standing call for this
  feature). Verified live on IR-9065: Details, Well Design, and Letter tabs all show **27.4890°N /
  41.6980°E** again (HAIL_500's own real position, now genuinely round-tripped through the UTM
  conversion instead of a pre-faked decimal-degree passthrough). Did not verify the "New IR → Link
  to Request" picker's live auto-fill for a *different* well end-to-end in the browser (gstack
  browse couldn't reliably drive that particular mat-select's CDK overlay this session — a tooling
  limitation, not a code issue); relied instead on a node script that round-tripped all 10 reseeded
  wells' forward-conversion through the same inverse formula shipped in `wwell-ir-utm.util.ts` and
  got back their exact original position for every one.

**Same day, reversed: don't convert UTM to lat/long — show Northing/Easting/Zone as-is**

- User: "we no need to convert show as it is and also include the sv_utm_zone it is already in
  table" — the same "don't convert, show it as written" preference already on record for DMS
  strings, now applied to UTM too. The lat/long conversion built earlier in this same session was
  the wrong call — reverted.
- Deleted `wwell-ir-utm.util.ts` entirely (the inverse-Transverse-Mercator math is now dead code —
  nothing converts anymore). Rewrote `wwell-ir-coordinates.util.ts`: `CoordinateAxis`/
  `toCoordinateAxes` (Latitude/Longitude) replaced with `UtmAxis`/`toUtmAxes` (Northing/Easting/UTM
  Zone), plus `parseUtmZone` and `formatUtmCoordinates` (composes the one "coordinates" string this
  app threads everywhere as `"Northing Xm, Easting Ym, Zone Z"` — no rounding, no unit conversion,
  straight from the raw `surfacen`/`surfacee`/`sv_utm_zn` values).
- Rewired every consumer that used to split lat/long to split Northing/Easting/Zone instead:
  `wwell-ir-linked-well.util.ts` (`formatLinkedWellCoordinates`), `wwell-ir-detail-response.mapper.ts`
  (the same per-load derivation as the earlier conversion fix, now composing the raw-value string
  instead), `wwell-ir-detail-rows.util.ts` (Request Reference view rows — now 3 rows, not 2),
  `wwell-ir-form.schema.ts`'s `splitDisplay` (now 3 boxes), `wwell-ir-view-letter.component.ts/html`
  (Letter's "1. Well Location" — now Northing/Easting/UTM Zone/Surface Elevation/Target Aquifer, 5
  items in the existing 2-col grid), and the wellbore panel's Location card (`swap_vert`/
  `swap_horiz`/`public` icons; dropped the now-unused degree-symbol/hemisphere-chip markup and its
  SCSS — `.wbp__geo-deg`/`.wbp__geo-hemi` deleted).
- Caught and fixed a real overflow while verifying: `.wbp__geo-value` was `white-space: nowrap` at
  1.3125rem, sized for a short "27.489°N"-style value — a raw "3043496.7774 m" northing overflowed
  the Location card's fixed-width rail by ~18px. Fixed by dropping the flex/nowrap centering (only
  needed when the value had a separate deg/hemi child span, which it no longer does) and reducing to
  1.0625rem with `overflow-wrap: break-word`, rather than rounding the number to make it fit — "show
  it as-is" means the display adapts to the value, not the other way round.
- No DB changes this time — the raw `surfacen`/`surfacee`/`sv_utm_zn` values from the earlier UTM
  reseed are exactly what's needed; only the client-side formatting/parsing changed.
- Checked: `tsc`, ESLint, full `wwell-planning` Jest (101/101). Verified live on IR-9065: Details tab
  shows "Northing 3043496.7774 m / Easting 766571.9346 m / UTM Zone 37" as three separate boxes; Well
  Design tab's Location card shows the same, no overflow after the SCSS fix; Letter tab's "1. Well
  Location" shows the same 3 lines plus Surface Elevation/Target Aquifer; the dynamic-form edit-mode
  split (verified via a scratch New IR draft, coordinates value patched through
  `window.ng.getComponent()` since the Link-to-Request picker's mat-select still wasn't reliably
  drivable this session) shows three side-by-side read-only boxes, Northing/Easting/UTM Zone, no
  overflow.

**Same day: removed the pictogram from each Key Depths/Well Metrics gauge line**

- User: the small pump/droplet icon marker on each KPI's progress line (Key Depths' TD/Static Water
  Level/Deepest Shoe/Pump Setting, and Well Metrics' Submergence/Uncased, in the maximised dialog and
  Well Design tab) should go — keep the line/fill, drop the icon.
- `wwell-ir-wellbore-panel.component.html`'s `#statTile` template: removed the
  `<app-wwell-ir-wellbore-glyph class="wbp__gauge-mark" ...>` element from each gauge; kept the
  `<i class="wbp__gauge-fill">` bar (still tinted per `stat.glyph` via the `wbp__gauge--water`/
  `wbp__gauge--pump` modifier class, since that also colours the fill, not just the removed glyph).
  Deleted the now-unused `.wbp__gauge-mark` SCSS rule. Left `markPct` untouched in
  `wwell-ir-wellbore-facts.util.ts` — it's still a meaningful, separately-computed position (not
  always equal to `toPct`, e.g. the below-target-depth gauge marks the *start* of its fill, not the
  end) that a future revert or different visual could reuse; removing that data-layer field wasn't
  part of what was asked.
- Checked: `tsc`, ESLint, full `wwell-planning` Jest (101/101). Verified live in the Expand dialog on
  IR-9065 — all six gauge lines (4 Key Depths + 2 Well Metrics) show as plain tinted progress bars,
  no icon.

**Same day: tried swapping the diagram's pump marker for the real pump pictogram — reverted**

- User asked for the diagram's pump marker (next to the casing at the pump-setting depth, labelled
  "PS @ &lt;depth&gt;") to use the same pump icon as the header's "PUMP" word, then recolour it to
  match the header's accent blue too. Built both (new shape via a D3 copy of
  `WwellIrWellboreGlyphComponent`'s `kind="pump"` paths, then `fill: var(--accent)`), verified live on
  IR-9065/HAIL_601 — then asked to keep the old pump icon in the wellbore diagram after all.
  `pump-and-depth.renderer.ts`'s `renderPump()` is back to its original stroke-based crosshair/arrow
  icon in `#1e293b` (confirmed identical to HEAD via `git diff`). No trace of the pump-pictogram swap
  remains in this file; the header's own glyph (`WwellIrWellboreGlyphComponent`) is untouched either
  way. `tsc`/ESLint/`well-bore-view` Jest (51/51) clean after the revert.

**Same day: removed Deepest Shoe (Key Depths) and Submergence (Well Metrics)**

- User: drop both from the wellbore panel's maximised stats. `wwell-ir-wellbore-facts.util.ts`:
  `buildStats()` no longer pushes the "Deepest shoe" stat (and no longer takes a `deepest` param, since
  that was its only use there); `buildMetrics()` no longer pushes "Submergence" (and dropped its now-
  unused `input`/`water`/`pump` — the "Uncased" metric it still builds only ever needed `total` and
  `deepest`, so its signature shrank to `buildMetrics(total, deepest)`). Casing-row "below TD" flags
  and the "Uncased" metric are unaffected — they compute independently of the removed stat/metric.
- Checked: `tsc`, ESLint, full `wwell-planning` Jest (101/101, no test named these two so nothing to
  update). Verified live in the Expand dialog on IR-9065 — Key Depths shows Total Depth/Static Water
  Level/Pump Setting only; Well Metrics shows Uncased only.

---

## 2026-09-30 (Wednesday)

**IR status badge: colour now follows SAP's real workflow text, not just `ir.status`**

- User: SAP's workflow can come back Recalled/Cancelled/Rejected (free text on `wf_status_text`, per
  `SapWorkflowHeader` — SAP's own contract, not a fixed enum we control) and those should show red and
  "more specific" than they currently do. Root cause: the status badge (list row, view header, editor
  header — `wwell-ir.component.html`, `wwell-ir-view.component.html`, `wwell-ir-editor.component.html`)
  always coloured itself off `statusMeta[ir.status]`, and only swapped the *label* text for
  `ir.sapWfStatusText` when SAP returned one. `IntegratedRequirementStatus` has no slot for SAP's own
  terminal states — `WwellIrStore.loadIrApprovalTimeline` never moves `ir.status` off whatever it was
  pre-submission — so a Rejected/Cancelled/Recalled record kept showing its old "In Review"/"Submit for
  Review" colour (purple/blue) with only the text underneath changing to say "Rejected".
- `wwell-ir.config.ts`: new `irBadgeMeta(ir)` returns the badge's full `{label, bg, color, dot}`. When
  `sapWfStatusText` is set, it matches the text case-insensitively — `/reject|cancel|recall/i` → red,
  `/approve/i` → green — the same "match on the word, not a fixed value list" approach
  `wwell-ir-approval.mapper.ts`'s `stepStatus()` already uses per approval-chain step, since SAP's exact
  wording isn't part of the /display contract. Unrecognised SAP text (e.g. "In Process") keeps riding on
  `ir.status`'s own colour, label only — unchanged behaviour for the common case. No SAP text yet →
  `WWELL_IR_STATUS_META[ir.status]`, same as before.
- All three badges now call `badgeMeta(ir)` instead of `statusMeta[ir.status]` + the `??` label
  fallback; `statusMeta` dropped entirely from the view/editor components (no longer referenced) but
  kept in the list component, which still uses it for an unrelated filter-dropdown label.
- Checked: `tsc`, ESLint, full `wwell-planning` Jest (101/101). Verified live: patched a real IR's
  `sapWfStatusText` at runtime via the store's signal (`store.irs.set(...)`, since `patchState` isn't
  reachable from outside the store) to `'Rejected'` and to `'Cancelled by initiator'` — both rendered
  red immediately in the list row and the editor header, with the full SAP text as the label; reloaded
  after to discard the in-memory patch (no DB/backend change involved, this is client-side only).

---

## 2026-09-30 (Wednesday)

**IR "Recall" action — mocked SAP's `DELETE /recall`, wired the editor's Submit ↔ Recall footer button**

- User showed a real DevTools capture of SAP's `DELETE /recall?process_id=...&wf_obj_id=...&
  recalled_by=...&native_response=false` call and asked for: the endpoint mocked in `sap-service`,
  a "Recall" button that replaces "Submit for Review" once an IR has been submitted, and the local
  state updated on success. Two real-response corrections arrived mid-build (a DevTools capture,
  then a live-recall JSON paste) that changed the design from my first pass — both incorporated below.
- **sap-service** (`~/Downloads/Misc/sap-service`, separate repo):
  - New `DELETE /recall` (`SapRecallResource`) — validates `process_id`/`wf_obj_id`/`recalled_by`
    (422 on any missing, same shape as the other two endpoints).
  - **Correction 1**: the response is NOT a bare `{message}` ack — it's the exact same
    `SapWorkflowStatusResponse` shape `GET /display` returns, since SAP reports the workflow's new
    status back immediately. Extracted the chain/hash-building logic out of `SapDisplayResource` into
    a shared `SapWorkflowStatusBuilder` bean, injected by both resources, so recall's response and a
    follow-up display's response are never two different code paths that could drift apart. Deleted
    the now-unused `SapRecallResponse` DTO.
  - New `SapRecallRegistry` (`@ApplicationScoped`, in-memory `Set<wf_obj_id>`) — the one piece of
    state this otherwise-stateless mock needed: once recalled, `GET /display` for that `wf_obj_id`
    must keep reporting it recalled on every later fetch (the sidebar's refresh button re-asks SAP
    directly), not fall back to the deterministic hash status.
  - **Correction 2**: user pasted a real recalled workflow's actual `/display` response —
    `header.wf_status` is `"RCAL"` (not `"RECAL"`, my first guess from the DevTools capture alone),
    and `remarks` is NOT extended with a recall note (stays the single original initiation remark).
    Fixed both in `SapWorkflowStatusBuilder`.
  - CORS gap found live: `application.properties` only allowed `GET,POST,OPTIONS` — a cross-origin
    `DELETE` always preflights, and without `DELETE` in `quarkus.http.cors.methods` the browser
    rejected the preflight before the real request ever left the browser (confirmed via
    `store.sapRecallError()` reading "Failed to recall the SAP review workflow" with nothing in the
    server log). Added `DELETE`; Quarkus's live-coding hot-reloaded it without a restart.
  - Added `SapRecallResourceTest` (4 cases, distinct `wf_obj_id`s from `SapDisplayResourceTest`'s
    `11033` since the registry is shared JVM-wide state for the whole test run) — full suite 13/13.
    README updated with the corrected contract.
- **Angular-Practice**:
  - `SapService.recall(processId, wfObjId, recalledBy)` — `DELETE`, returns
    `Observable<SapWorkflowStatusResponse>` (not a bare-message type — deleted the
    `sap-recall.model.ts` file that first assumed one).
  - `WwellIrStore`: new `recallIr(ir)` method + `recallingIr`/`sapRecallError` state (own slots, not
    reusing `updatingIrStatus`/`sapTriggerError` — Submit and Recall are mutually exclusive actions on
    the same record and each should only spin its own button). Mints no new workflow id — recalls
    under the IR's existing `sapWfId`. Since the recall response already IS a full workflow-status
    payload, `recallIr` reads `status.header.wf_status_text` and
    `mapSapWorkflowStatusToApprovalChain(status)` straight from it (same as
    `loadIrApprovalTimeline` does for a display response) and needs no separate GET /display
    round-trip — simpler than my first draft, which wrote a hardcoded local `'Recalled'` placeholder
    the way `submitIrForReview` does for `'In Progress'` (removed that
    `WWELL_IR_SAP_WF_STATUS_RECALLED` constant and `markRecalled` helper once the real response made
    them unnecessary). Persists via the same `updateIrSapWorkflow` PATCH the trigger flow already
    uses, just with SAP's real text instead of a fixed one.
  - `wwell-ir.config.ts`: new `isSapWorkflowTerminal(sapWfStatusText)`, reusing `irBadgeMeta`'s own
    reject/cancel/recall/approve regexes — an already-terminal workflow has nothing left to recall.
  - `WwellIrEditorComponent`: `canRecallIr` (`sapWfId != null && !isSapWorkflowTerminal(...)`) gates a
    new footer button in the same slot `canSubmitForReview` used to occupy exclusively (`@else if`) —
    `mat-stroked-button color="warn"`, same visual weight as the existing Delete IR button, confirm-
    then-act through the same dialog helper `deleteIr()` uses.
  - Added 4 `WwellIrStore - recallIr` Jest cases (guard with no `sapWfId`, happy path incl. chain
    update, SAP failure, PATCH failure) using a fixture built from the real pasted recall response.
    Added `recallingIr`/`recallIr` to the editor's spec store mock (was missing, broke
    `anyFooterActionPending` in 14 unrelated existing tests until fixed).
- Checked: `tsc`, ESLint, full `wwell-planning` Jest (105/105). Verified live end-to-end on IR-9065
  (already had a real `sapWfId` from an earlier session's submit): clicked Recall → confirm dialog →
  confirmed → list badge and editor header badge both turned red "Recalled" immediately, footer
  buttons dropped to Save-only (workflow now terminal, so neither Submit nor Recall show), store's
  `sapRecallError` stayed `null`. First attempt failed on the CORS gap above; retried after the fix
  and it worked. Also called `DELETE /recall` directly via curl to confirm the exact response shape
  the browser was receiving.

**Follow-up, same day: Recalled brings "Submit for Review" back**

- User: unlike Approved/Rejected/Cancelled, a Recall was the user's own action, not a terminal SAP
  decision — the editor should let them resubmit rather than leaving the footer with no action at all.
- `wwell-ir.config.ts`: new `isSapWorkflowRecalled(sapWfStatusText)` — a narrower sibling of
  `isSapWorkflowTerminal`, matching only `/recall/i` (not reject/cancel/approve too).
  `WwellIrEditorComponent.canSubmitForReview` now also returns true when the record's SAP text is
  Recalled, regardless of `ir.status`/`sapWfId` (previously gated purely on `sapWfId == null`).
  `canRecallIr` is unchanged — still false once terminal (recalled included), so the two conditions
  stay mutually exclusive: Recalled shows Submit, everything else terminal shows neither, anything
  live shows Recall. Resubmitting goes through the exact same `submitIrForReview` as a first-time
  submit — it mints a brand-new SAP workflow id regardless of the old (now-dead) `sapWfId`, so a
  resubmit after recall is a genuinely fresh workflow, not a revival of the recalled one.
- Added 3 editor component tests (Recalled → shows Submit not Recall; In Progress → shows Recall not
  Submit; Rejected → shows neither) — editor suite 17/17, full `wwell-planning` Jest 108/108.
  Verified live on IR-9065: after a real recall, the footer's Recall button was replaced by "Submit
  for Review"; clicking it minted a new `sapWfId` (9067 → 9069) and both badges flipped back to blue
  "In Progress", with the footer correctly showing "Recall" again for the new live workflow.

**Follow-up, same day: back navigation, an in-place View/Edit toggle, and a persistent SAP sidebar**

- User: wanted a way to switch/go back between the main IR screen and the read-only View, and asked
  whether the Approval Workflow panel could show on the main (edit) screen too, not just View —
  "unique and very attractive design". Resolved three open design calls via AskUserQuestion before
  writing anything: (1) both a back arrow *and* a separate View/Edit toggle, not just one; (2) the SAP
  sidebar becomes a persistent right-side card in both modes, same placement View already used; (3)
  visual direction — an elevated glass card with a progress ring, not a plain restyle.
- `WwellIrEditorComponent` / `WwellIrViewComponent`: both gained a `backRequested` output, wired to a
  new `arrow_back` icon button at the head of `.ire__heading`/`.irv__heading`. The editor also gained
  a `viewRequested` output behind a new "View" `mat-stroked-button`, next to (not replacing) the
  existing Sections/Timeline `ire__view-toggle` group — a different concept (that one picks a layout
  within edit mode; this one leaves edit mode entirely). `WwellIrViewComponent`'s own back arrow is
  unguarded (a read-only surface has nothing to lose); the editor's back arrow and View button both go
  through `WwellIrComponent.guardNavigation` since either can discard in-progress section edits.
- `WwellIrComponent`: new `deselect()` (guarded) clears `pendingDraftIr`/`selectedIrSeq` and closes the
  panel back to the list's empty state, and a new `requestViewMode()` (guarded) switches the same
  record to the read-only stepper. Neither is a trivial null-set: the pre-existing "default to first
  visible record" effect re-selects row 1 the instant `selectedIrSeq` goes null (so the panel is never
  empty on load, and after a delete) — that would have silently undone an explicit Back click. Added a
  `deselected` signal the effect now checks and skips; `deselect()` sets it, every other path that
  clears the selection (a real row pick, New IR, a record disappearing from a delete) clears it back to
  `false` so the auto-select behaviour is untouched everywhere else.
- `wwell-ir.component.html`: the Approval Workflow sidebar was previously inside the
  `@if (detailMode() === 'view')` branch only — lifted it out to a shared `.wwell-ir__detail-layout`
  wrapping both the `@if`/`@else` (view/editor) and the sidebar, so it renders unconditionally.
  Renamed `.wwell-ir__view-layout`/`__view-main`/`__view-sidebar` to `__detail-layout`/`__detail-main`/
  `__approval-sidebar` (no longer view-only); sidebar widened 200px → 216px for the new ring header.
- Redesigned `.wwell-ir__approval-card`: kept the existing chain-colour top accent strip, added a
  second shadow tier stacked under the existing glass-panel token (`box-shadow: var(--wp-panel-shadow),
  var(--wp-shadow-3)`) plus a faint diagonal white-sheen `::after` for the "elevated glass" half of the
  direction, and a new SVG progress ring (`pathLength="100"` on both circles normalizes path length so
  `stroke-dasharray`/`stroke-dashoffset` map straight onto a 0–100 percent, no circumference math) for
  the "N of M approved" reading — pulses while `irApprovalTimelineLoading()`, shows an hourglass icon
  instead of a number while `sapWfId === null`. Dropped the old icon-badge header (`verified` icon in a
  tinted chip) in favour of the ring. Added a one-line empty state ("Submit this record for review to
  start a SAP approval workflow.") for the never-submitted case, previously just blank space below the
  header.
- Checked: `tsc`, ESLint, full `wwell-planning` Jest (108/108, unchanged — no new tests per this
  project's standing guidance to skip new unit tests on wwell-ir UI/navigation work and rely on the
  existing suite for regressions). Verified live on IR-9065 via gstack browse: back arrow in both
  modes closes the panel to the list's empty state without the auto-select effect reopening it;
  clicking a row afterwards re-selects normally; the View/Edit toggle switches the same record's
  detail surface with the sidebar staying mounted throughout (ring correctly read 2/3 in both modes,
  offset math confirmed: 2/3 ≈ 67% → `stroke-dashoffset` 33); the unsaved-changes confirm dialog
  correctly intercepted the new back-arrow click while a section was open for edit ("Discard Changes"
  completed the navigation, "Stay Here" would have cancelled it). Checked both light and dark themes —
  the sheen and shadow layering read as intentional in both.

**Follow-up, same day: the persistent sidebar in Edit mode was too cramped — swapped for a header pill**

- User, looking at the live result above: the main IR (edit) page already has the rail + sections +
  compact wellbore-preview columns competing for width, so a fourth, always-open 216px sidebar read
  as cramped there, unlike the View page (only two columns) where it has room to breathe. Asked for a
  better way to show it on the edit page specifically — "no need to touch" the View page.
- Extracted the card's markup/styles (ring header, title, progress line, refresh button, the
  timeline-or-empty-state body, the elevated-glass shell) out of `wwell-ir.component.html`/`.scss`
  into a new standalone `WwellApprovalWorkflowCardComponent`
  (`shared/wwell-approvals/wwell-approval-workflow-card/`), typed to the whole `IntegratedRequirement`
  (both call sites already have it on hand). Moved `countApprovedSteps`/`approvalRingPercent` into
  `shared/wwell-approvals/wwell-approvals.config.ts` alongside the existing `chainCompletionColor` —
  they started in `wwell-ir.config.ts`, but that would have made `shared/` depend on a specific
  feature folder (`wwell-ir/`), backwards from the project's own `shared/` ← `features/` convention;
  caught before commit, not after.
- `wwell-ir.component.html`: the sidebar (`.wwell-ir__approval-sidebar`) now renders only inside
  `@if (detailMode() === 'view')`, using the new component — View mode's markup, styling and behaviour
  are otherwise untouched, per the "no need to touch" ask.
- `WwellIrEditorComponent`: the header's old standalone refresh-icon button is gone, replaced by a
  compact `.ire__approval-pill` (a small ring + "N/M" + chevron, same ring math as the card) sitting
  where that button was. Clicking it opens the *same* `WwellApprovalWorkflowCardComponent` — full
  ring, title, refresh button, vertical stepper — in a CDK `cdkConnectedOverlay` anchored to the pill,
  with a transparent backdrop that closes it on any outside click. Chose CDK Overlay over a hand-rolled
  click-outside directive since it's already structurally available (`mat.core()` is called globally
  in `styles.scss`, confirmed via the app's existing `MatDialog` usage) and gives escape/backdrop/
  positioning for free, the same pattern Material's own `mat-select`/`mat-menu` use internally.
- Gotcha caught while fixing the 2 tests this broke: CDK overlay content renders into a global
  `.cdk-overlay-container` appended to `document.body`, **outside** the component fixture's own DOM
  subtree — `fixture.nativeElement.querySelector(...)` can never find it; tests have to query
  `document` once the pill's been clicked open.
- Checked: `tsc`, ESLint, full `wwell-planning` Jest (108/108 — 2 existing tests updated for the
  popover's `document`-scoped queries above, no net-new test files, consistent with the standing
  no-new-tests guidance since this was fixing tests broken by the refactor, not adding coverage).
  Verified live on IR-9065: Edit mode's wellbore-preview column visibly reclaimed the ~216px the old
  sidebar took; the pill shows the correct ring/count, opens the full card on click, closes on
  backdrop click; the popover's own refresh button calls through correctly; View mode screenshot
  compared side-by-side with the pre-change one — pixel-identical.

**Follow-up, same day: merged the plain status badge into the approval pill**

- User: the header still had two adjacent chips (a plain status badge, then the ring+count pill)
  right next to each other — asked to merge them into one, since both describe the same underlying
  SAP workflow.
- `WwellIrEditorComponent`'s old standalone `<span class="ire__badge">` is gone. `.ire__approval-pill`
  now opens with the badge's own dot + label (`badgeMeta(ir())`, same colours the list row's badge
  uses) when `hasKnownIrStatus(ir())`, then a hairline divider, then the same ring+count it already
  had. The whole button's `background`/`color` are set inline from `badgeMeta(ir()).bg`/`.color` when
  known (falling back to a neutral `--muted` look otherwise), and every element inside — dot aside —
  reads `currentColor` rather than its own hard-coded tone, so a Rejected/Recalled record's pill turns
  fully red as one unit instead of a red badge sitting next to a still-blue ring.
- Real regression caught by the existing suite, not by eye: merging the badge's label text into a
  `<button>` broke `findButtonByText(fixture, 'Recall')` for the "Recalled" status case — the badge
  text "Recalled" itself contains "Recall" as a substring, so the shared fixture-wide button-text
  search started matching the header pill instead of the real footer Recall button. Fixed by adding
  a `findFooterButtonByText` scoped to `.ire__footer button`, used only for the Submit-for-Review/
  Recall assertions (the ones actually about footer buttons); the original `findButtonByText` and its
  other call sites (Save, Add Casing) were left untouched.
- Checked: `tsc`, ESLint, full `wwell-planning` Jest (108/108 — same test-fixing-not-adding scope as
  the pill work above). Verified live on IR-9065: merged pill reads "● In Process | 2/3 ⌄" as one
  blue-tinted control, click still opens the same popover, box-shadow ring shows the expanded state
  instead of the old border-colour change. Checked the muted (`hasKnownIrStatus` false) case on a
  fresh New IR draft — outlined accent-blue pill with just the ring (hourglass, since no `sapWfId`
  yet) and chevron, no dot/label/divider, reads as intentional rather than a missing state.

**Follow-up, same day: moved the refresh action outside the popover**

- User: refreshing shouldn't require opening the pill's dropdown first — wanted the refresh button
  moved outside it.
- `WwellApprovalWorkflowCardComponent` gained a `showRefreshButton` input (default `true`), gating
  its own internal refresh button. The main IR page's sidebar (View mode) passes nothing, so it keeps
  its refresh button exactly where it was. The editor's popover usage passes `[showRefreshButton]="false"`
  and dropped its now-pointless `(refresh)` binding.
- `WwellIrEditorComponent`: reintroduced a standalone `.ire__approval-refresh-btn` icon button, same
  markup/behaviour as the one removed when the badge first got merged into the pill, but now
  positioned right after the pill (outside the `ng-template`/overlay entirely) instead of after the
  old plain badge — same `refreshApprovalStatus()` call, same `sapWfId !== null` gate.
- The 2 tests covering this got rewritten, not just re-pointed: they used to click the pill open and
  query `document` (since the button briefly lived inside the CDK-portaled popover) — now the button
  is an ordinary part of the fixture again, so the click-to-open step and the `document` query are
  both gone, back to a plain `fixture.nativeElement.querySelector(...)`.
- Checked: `tsc`, ESLint, full `wwell-planning` Jest (108/108). Verified live on IR-9065: refresh icon
  sits directly after the merged pill in the header, clicking it calls through without opening the
  popover; opening the popover afterward shows the card with no internal refresh button (title row is
  just ring + title + progress text now); View mode's sidebar card confirmed unchanged — still has its
  own refresh button in the card header, `showRefreshButton` defaulting to `true` there.

**Follow-up, same day: keep the popover's own refresh button too, not instead-of**

- User: keep the card's internal refresh button as well — both should exist, not one replacing the
  other. Removed the just-added `showRefreshButton` input entirely (nothing was ever going to set it
  `false` any more, so keeping it as a toggle would've been speculative — see the project's own YAGNI
  guidance): the card's refresh button is unconditional again (`ir().sapWfId !== null`, same as
  before it ever had a hide switch). The editor's popover usage got its `(refresh)="refreshApprovalStatus()"`
  binding back.
- Net result: two refresh entry points that both call the same `refreshApprovalStatus()` — the
  standalone `.ire__approval-refresh-btn` next to the pill (works without opening anything), and the
  card's own button inside the popover once it's open (convenient when already reviewing the chain).
  Neither conflicts; both trigger the same store call.
- Checked: `tsc`, ESLint, full `wwell-planning` Jest (108/108, no test changes needed — the outside
  button's test from the prior follow-up was already querying `fixture.nativeElement` directly and
  didn't care whether the card had its own button too). Verified live on IR-9065: both buttons present
  with the popover open, each calls through independently.

**Follow-up, same day: fixed a production crash on Recall — the real endpoint returns a bare ack, not a status payload**

- User reported a live crash in "the office application" (their real production/office backend, not
  the sap-service Quarkus mock this feature was built against): clicking Recall threw
  `TypeError: Cannot read properties of undefined (reading 'wf_status_text')` in
  `wwell-ir.store.ts`. Root cause: `recallSapWorkflow` assumed `DELETE /recall`'s response mirrored
  `GET /display`'s full `SapWorkflowStatusResponse` shape (`{ header, remarks, ... }`) — an assumption
  from earlier in this same session, based on what looked like a real recall response at the time.
  The user's fresh live evidence contradicts it: the real endpoint returns a bare acknowledgement,
  `{"message": "Request 11054 recalled successfully"}`, so `status.header` was `undefined`.
- Fixed `SapService.recall()`'s return type to a new `SapRecallResponse` (`{ message: string }`,
  `core/models/sap/sap-workflow-status.model.ts`) instead of `SapWorkflowStatusResponse`, and
  corrected its doc comment (the old one flatly asserted the shapes matched, "confirmed against a
  real recall response" — that confirmation was wrong, or was against a different environment).
- Rewrote `recallSapWorkflow`: on a successful (bare-ack) recall, it now calls
  `sap.getWorkflowStatus(processId, sapWfId)` as a second, separate call to get the real post-recall
  status/chain — the same GET `loadIrApprovalTimeline` already uses — instead of trying to read a
  status out of the recall response itself. Also dropped the `updateIrSapWorkflow` PATCH the old code
  called after recall: recall never mints a new `sapWfId` (unlike the trigger flow), and
  `sapWfStatusText` is always re-fetched live on every selection/reload anyway
  (`loadIrDetail` → `loadIrApprovalTimeline`), so persisting a value here would only ever be a
  redundant placeholder immediately overwritten by that live GET.
- `recallingIr` deliberately stays `true` across *both* calls (recall + the follow-up GET), not just
  the first — this is what the editor's Recall button spinner reads, and flipping it `false` right
  after the recall ack would stop the spinner mid-action just as the status fetch starts.
- Added the success notification the user asked for: `WwellIrComponent` gained a
  `wasRecallingIr`/`recallingIr` settled-edge effect (same shape as the existing Submit for Review
  one) that shows `Workflow for <code> recalled successfully.` once `recallingIr` settles with no
  `sapRecallError` — there was no such effect before; recall's only prior feedback was the header
  pill's colour changing, which read as silent. Also added the missing `sapRecallError` → toast effect
  (every other store error signal already had one; this one had been skipped).
- "Fix the loading … in button beautifully": found a real, separate CSS gap while in there — Save and
  Delete IR's buttons had a `.mdc-button__label { display: inline-flex; align-items: center;
  gap: 0.4rem }` rule so the icon-or-spinner swap never lands flush against the label text, but
  Submit for Review and Recall never got the same treatment (no class hook for it at all). Added a
  shared `.ire__action-btn` class + rule covering both.
- `wwell-ir.store.spec.ts`'s `WwellIrStore - recallIr` block rewritten (not just re-pointed) for the
  new two-call shape: `recall` now mocked to return the bare ack, a new `getWorkflowStatus` mock
  return supplies the chain/status, `updateIrSapWorkflow` assertions flipped to
  `not.toHaveBeenCalled()`, and a new case covers the follow-up GET itself failing (distinct error
  message, record's status left untouched).
- Checked: `tsc`, ESLint (all touched files), full `wwell-planning` Jest (108/108 — same count, all
  4 recall-block tests rewritten in place, no net-new coverage). Not verified live against the user's
  real office backend (no access to it from here) — verification here is unit-test-only.

**Same day, later: sap-service mock updated to match — user asked explicitly ("must be same as office")**

- `~/Downloads/Misc/sap-service` (separate repo) — `SapRecallResource.recall(...)` now returns a new
  `SapRecallResponse` (`{ "message": "Request <wf_obj_id> recalled successfully" }`) instead of the
  full `SapWorkflowStatusBuilder` payload it used to build; the `SapWorkflowStatusBuilder` injection
  was dropped from this class entirely (still used by `SapDisplayResource`). `registry.recall(wfObjId)`
  is still called first, unchanged — that's what makes a follow-up `/display` GET keep reporting
  "Recalled", which the Angular fix's second call now depends on.
- Corrected the Javadoc on `SapRecallResource` and `SapWorkflowStatusBuilder` (both used to claim the
  two endpoints shared one response shape) and rewrote the README's `DELETE /recall` section and its
  example body to match.
- Rewrote `SapRecallResourceTest`'s first test for the bare-ack shape; its sibling
  (`aRecalledWorkflowReportsRecalledOnDisplayToo`) needed no change since it only ever asserted the
  follow-up GET's body, not the recall response's own.
- Checked: confirmed the mock's `quarkus:dev` was already running on :9090 before touching anything
  (`lsof -i :9090`) — never ran `mvn clean` against it. Ran `mvn test-compile` (not the full `mvn
  test`) to confirm both main and test sources compile. Verified live via `curl -X DELETE
  ".../recall?...&wf_obj_id=99999&..."` → hot-reloaded automatically, returned the new bare-ack body;
  an immediate follow-up `curl ".../display?...&wf_obj_id=99999"` still correctly reported
  `wf_status_text: "Recalled"` — confirms the full recall → notify → refetch sequence now works
  end-to-end against the local mock the same way it does against the real office backend.

---

## 2026-10-01

**IR attachments: full migration off agwa-planning's local filesystem onto s3-client-service as the sole storage**

The day's work was one continuous thread that went through several intermediate designs before landing
on the final architecture — each step driven by a specific user correction, not planned up front.

- **Upload-progress fix**: clicking an attachment's Upload icon on a not-yet-saved IR silently did
  nothing until the next global Save; fixed to auto-save-then-upload immediately with a real progress
  bar and a duplicate-click guard (`wwell-ir-editor.component.ts`'s `uploadStagedAttachment`, the
  `awaitingAutoSaveForUpload` signal).
- **`POST /delete` integrated** against the real S3 object-store proxy's documented contract
  (`{object_key, network_id}` → `{object_key, object_deleted, index_deleted}`, plus its 400/403/404/422
  error shapes) — added to both the `s3-client-service` mock and `S3Service.delete()`/
  `WwellIrStore.deleteFromS3()` (best-effort, mirrored the existing upload-mirror philosophy).
- **A reported "delete bug" that wasn't one**: the user said delete "is still calling old url" /
  "it must call directly" twice; extensive live re-verification (gstack, curl, byte-level comparison
  of stored keys) found the delete flow already matched the contract exactly. The real, different ask
  only became clear once the user sent an actual DevTools Network-tab screenshot: the complaint was
  about a `PATCH .../s3-key` call back to agwa-planning on *upload*, not delete. Lesson captured in
  memory (`feedback_ask_for_screenshot_when_bug_unreproducible`) — when live verification keeps saying
  the code is right, stop guessing and ask for the literal screenshot.
- **Removed the `PATCH .../s3-key` backend round-trip**: confirmed via AskUserQuestion (trade-off:
  "indexed in S3" stops surviving a reload) — upload became exactly two calls, agwa-planning's primary
  store + `POST :9091/store` direct from the browser, no round-trip back to persist the key.
- **FINAL architecture, same day**: user asked to stop storing attachments in agwa-planning's primary
  storage at all — "create one service ... s3-client-service ... store the table
  EXAD_S3_OBJECT_STORAGE_INDEX." Three decisions via AskUserQuestion: bytes live on s3-client-service's
  own local disk (table stays metadata-only), agwa-planning's attachment REST endpoints are removed
  entirely, and attachment *listing* also goes straight from Angular to `GET /search`.
  - `s3-client-service`: new `S3ObjectByteStore` writes/reads/deletes real bytes alongside the existing
    DB-backed metadata repo; new local-only `GET /object?key=...` endpoint (not part of the real
    documented contract) to serve bytes back for view/download/PDF-embedding.
  - `agwa-planning`: `IrAttachmentStorageService`, `IrAttachmentInfo`, and all 4 attachment REST
    endpoints deleted outright. The only thing left is a new backend-to-backend `S3AttachmentClient`
    (plain JDK `HttpClient`) that `IrLetterService` uses to fetch attachment bytes server-side for
    letter-PDF generation — the one case that isn't Angular, since PDF rendering has no browser.
  - Angular: `IrAttachment.s3ObjectKey?` → required `objectKey: string` as the sole identity (a slot +
    fileName pair is no longer unique). `WwellIrService` lost all 4 attachment methods. `S3Service`
    gained `search()`/`download()` and `store()` was upgraded to report real upload progress (it's now
    the only upload call, so it inherited that responsibility). `WwellIrStore.loadIrAttachments` now
    calls `s3.search()` directly; `uploadOne`/`deleteIrAttachment` call `s3.store()`/`s3.delete()` with
    zero backend involvement; the old `mirrorToS3`/`deleteFromS3`/`withS3Key` helpers are gone — there's
    nothing left to mirror.
- Checked: `tsc --noEmit`, `ng build`, ESLint (all touched files), all 86 `wwell-ir` Jest tests green
  throughout (one mock swap: the editor spec's `WwellIrService` mock → `S3Service` with `download`).
  Verified live via gstack on IR-9065, full round trip: upload → exactly `POST :9091/store`; view →
  `GET :9091/object?key=...`; delete → exactly `POST :9091/delete`; page reload + reselect →
  `GET :9091/search?q=ir-attachments/ir-9065/` with the attachment still there (real DB persistence,
  no longer session-only). Letter-PDF generation re-verified separately — `s3-client-service`'s own log
  showed the backend-to-backend search+fetch calls landing exactly as expected. Test attachment cleaned
  up afterward.

## 2026-10-04

**IR list "Updated" date always showing today — root cause was a field-name mismatch, not missing data**

- User reported the IR list's `Updated {{ ir.updatedDate }}` row-meta line always shows the current
  date regardless of the record.
- Root cause (systematic-debugging): `wwell-ir-summary.mapper.ts` computed `updatedDate` from
  `row.updatedDt ?? row.createdDt ?? todayIsoDate()`, and the frontend `IrHeaderSummary` interface
  declared those two fields — but `EXAD_GWD_IR_HEADER` has no `created_dt`/`updated_dt` column at all
  (confirmed against `docs/ir/EXAD_GWD_IR_HEADER.md` and agwa-planning's `IrHeaderSummary.java` DTO/
  MyBatis `@Result` mappings). The real columns are `ep_cr_data_dt` (created) and `ep_lt_data_mod_dt`
  (last modified), serialized as `epCrDataDt`/`epLtDataModDt`. Both assumed fields were `undefined` on
  every row, so the `??` chain always fell through to `todayIsoDate()`. A prior comment in the mapper
  had misdiagnosed this as "every row came back with both dates null" — the fields never existed on
  the payload in the first place.
- Fix: renamed `IrHeaderSummary.createdDt`/`updatedDt` → `epCrDataDt`/`epLtDataModDt`
  (`wwell-ir-form/wwell-ir-payload.model.ts`), and `wwell-ir-summary.mapper.ts` now computes
  `updatedDate` from `row.epLtDataModDt ?? row.epCrDataDt ?? todayIsoDate()` (fallback kept since
  real rows can still have both columns null). Updated the one stale test fixture that constructed
  an `IrHeaderSummary` literal (`well-profile-live.spec.ts`).
- Checked: `tsc --noEmit` clean, targeted Jest run (`wwell-ir-summary`, `well-profile-live`,
  `wwell-ir.store`, `wwell-ir-view.component`, `wwell-ir-editor.component`) — 46 passed.

**Follow-up same day: the field-name fix wasn't enough — user still saw "today" on untouched records**

- Also had to fully restart the dev stack first: Docker Desktop's backend daemon had been wedged for
  5 days (`docker info` → "Cannot connect to the Docker daemon" even though `com.docker.backend` was
  still running and port 1521 looked listening) — this was the actual cause of the backend's "Socket
  read" exception / IR list failing to load entirely. Fixed via exact-PID kill of `com.docker.backend`
  + relaunch, `docker compose stop/up` the `agwa-planning-oracle` container once the daemon responded,
  then an exact-PID-kill + detached-nohup restart of the `quarkus:dev` app itself (its Agroal pool was
  still holding dead sockets to the old Oracle instance). New variant logged in
  `reference_agwa_planning_dev_server_wedge.md`.
- With the stack healthy again, live-curled the list endpoint directly: `epCrDataDt`/`epLtDataModDt`
  are `null` on every real record (IR-9062/9063/9065). Traced why end-to-end: agwa-planning's
  `05-agwa-iud-package.sql` (the actual insert/update/delete package for `exad_gwd_ir_header`) has
  **zero `SYSDATE` references anywhere in the file** — neither `insert_ir_data_prc` nor
  `update_ir_data_prc` ever stamps a date column on save. `ep_cr_data_dt`/`ep_lt_data_mod_dt` are
  legacy "EP" (external feed) columns with no write path from this app at all, so they stay null
  forever for every IR created or edited through the UI — the column-name fix was necessary but the
  previous `?? todayIsoDate()` fallback was still fabricating "today" for every one of them. There is
  genuinely no reliable last-modified timestamp in this table for app-originated records.
- Real fix: stopped treating "unknown" as "today". `IntegratedRequirement.updatedDate` is now
  `string | null`; the mapper returns `null` instead of defaulting (no more `todayIsoDate()` import
  there at all). Updated the three consumers: the list row-meta now reads "Update date unknown" when
  null instead of a fabricated date (`wwell-ir.component.html`); the Details tab's "Last Updated" KV
  row falls back to the existing `EMPTY_VALUE` ("—") convention (`wwell-ir-view-details.component.ts`);
  the Letter preview's masthead "Date" field was decoupled from the record entirely and given its own
  `issueDate = todayIsoDate()` — that field is legitimately supposed to always read today, matching
  agwa-planning's real server-rendered PDF (`IrLetterDataAssembler.issueDate = LocalDate.now()`), not
  the record's last-modified date, so it would have broken (gone blank) if left pointed at the now-
  nullable field.
- Checked: `tsc --noEmit` clean; full `wwell-ir` Jest suite — 86 passed, no spec changes needed. Per
  [[feedback_skip_tests_wwell_ir]], no new tests were written for this UI change.

## 2026-11-02 / 2026-11-03

### IR letter download redesigned to match the approved GWD letter (agwa-planning)

- **Template/assembler:** `irLetter.html` rewritten to the reference layout (masthead + stamp, Objectives → Well Location → Casing → Completion →
  Logging → Acidization → Mud Logging & Data Transmission → Sampling → Flow Test **or** Development Pump Test → Formation Tops* (+ Total Depth row) →
  Hydrogeology → Area Water Well → Contact → approval table → `/initials` + `cc:` → Proposed Water Well Design sheet). Full-width navy-header
  tables, zebra rows, status-coloured approval cells, DejaVu Sans (bundled, `resources/fonts`). Running footer blanked on the diagram sheet by
  post-processing (`PdfWatermarker.blankLastPageFooter`) — this renderer ignores `@page :last`. `IrLetterService.postProcess` is shared with
  `IrLetterRenderTest`. No DRAFT/status watermark and no Preview button (both built, then removed on request).
- **Test type:** Hydrology Test Type picks one remark field everywhere (editor form, Details rows, Letter tab, PDF): flow → `flow_rmks`, pump →
  `dev_pump_test`; the hidden field keeps its stored value.

### Area Water Well remarks (`water_remarks`)

- Angular was sending `water_remarks: null` on every save and never reading it back. Now written from `offsetWellsRemarks` and loaded from the
  header; 6.2 Remarks has its own pencil/edit unit (`offsetRemarksEdit`) like Horizons' 3.2.

### Letter tab + download flow (Angular)

- Letter tab follows the PDF's section order and data (UI classes unchanged); "Not provided" placeholders; status-coloured approval table;
  attachments are viewable (eye button → shared full-screen viewer) with image thumbnails; print CSS keeps sections/rows together.
- Download: stage label (Rendering diagram / Generating letter / Merging attachments), filename like `GWD-49-2026_SHYB_1031.pdf`, diagram capture
  waits for the DOM to go quiet instead of a fixed 4 s.

### New rich test IR — IR-9081 on HAIL_601 (prewap 5001)

- Created via `POST /integrated-requirements` (mock JWT): 7 tops, 5 casings (30 / 24 / 18 5/8 / 13 3/8 / liner 9 5/8), 4 area wells (EP 2101 / 2114 /
  2127 / 2133), pump-test hydrology, well design (open hole, screen, gravel pack, pump 900), and multi-sentence text in every program-details
  field plus `water_remarks`, `tops_remarks` and `gen_remarks`. It consumed the last eligible well. `gen_remarks` is never written by the editor,
  so any editor Save will null it.
- **Found while verifying:** `get_ir_data_prc` (local `04-agwa-queries-package.sql`) built its JSON with the default VARCHAR2(4000) return, so
  an IR with long remarks failed `GET /integrated-requirements/{id}` with a 500 (`ORA-40478`). Added `RETURNING CLOB` to the header block and the
  wrapper and re-applied the package to the live container; production's copy of the proc may have the same limit.
- Started `s3-client-service` (:9091) detached (`./mvnw -o quarkus:dev -Dquarkus.console.enabled=false`), log in the session scratchpad.

### Database reset + two fresh IRs (2026-11-03)

- **Cleared (dev DB only, on request):** all IR data — `exad_gwd_ir_header` (casing/tops/hydrogeology/water cascade), `exad_gwd_well_design`, and
  `exad_s3_object_storage_index` plus `~/.s3-client-service/objects/ir-attachments`. 14 IRs (9019…9081) and 12 well designs were removed; a JSON
  copy of each IR was saved first to the session scratchpad (`ir-backup/`). Wells (`exad_rcd_prewap`, 10 rows), strata and lookup data untouched,
  so all 10 wells became eligible again.
- **Recreated via `POST /integrated-requirements`:** **IR-9083** on HAIL_601 (pump test, LTR-2026-0601) and **IR-9085** on HAIL_610 (flow test with
  SIWHP 120, LTR-2026-0702). Each: 7 tops, 5 casings (liner 9 5/8"), 4 area wells, well design, every program-details field multi-sentence, plus
  tops/area-water/objectives remarks. Read back identical; letters render (4 pages) with Development Pump Test (9083) / Flow Test (9085) only.
- **Correction (same day): the Completion dropdown came up empty on IR-9083/9085 — my seeded well-design rows were wrong.** The dropdown has no column;
  it is recovered from `exad_gwd_well_design` only when the flags are *exactly* what one single pick produces (`resolveCompletionTypeFromFlags`). I had
  inserted a mix (oh/gp/ls all `Y`, `oh_remarks` `8 1/2"`), which matches no pick. Fixed by SQL: 9083 → Open Hole (`oh_flg` Y, `oh_remarks` `8 1/2" Open
  Hole`, all other flags N/null); 9085 → Screen with Gravel Pack (`gp_flg` Y `Gravel Pack`, `ls_flg` Y `Screen`, others N/null). Confirmed by running the
  app's own detail mapper on the live API responses (resolves "Open Hole" / "8 1/2\"" and "Screen with Gravel Pack").

### Completion picks are always drawn inside the open hole (wwell-ir)

- **Ask:** an open hole is drawn for every completion pick — Screen = open hole + screen; Screen with Gravel Pack = open hole + screen + gravel pack —
  and nothing may be wider than the hole.
- **Change (`wwell-ir-wellbore-diagram.mapper.ts`):** `flagsForCompletionType` now sets `ohFlg` (+ `ohRemarks` = `<size> Open Hole`) for Screen, Screen with
  Gravel Pack and both liners; the Completion Remarks text path does the same for Screened / Gravel Pack / liner (not "Cased & Perforated", which has
  no open hole). `resolveCompletionTypeFromFlags` checks perforated → gravel pack → screen → open hole, and still accepts the old flag sets
  (`legacyFlagsForCompletionType`) so earlier saved records keep their dropdown value. The Open Hole Size field is now shown for every pick (no longer
  required), and the Details row lists it for every pick.
- **Width rule needed no renderer change:** `completion.renderer.ts` already sizes the screen (`screenHW`), gravel pack (`gpMaxOuter = ohHW - gap`) and
  perforated liner (`prePerfHW = ohHW - inset`) from `ohHW`, so once the hole is drawn they sit inside it.
- Updated five specs that asserted the old flags (`ohFlg: 'N'` for Screen etc.), added legacy-resolve + liner-in-hole cases. IR-9085's well design set to
  open hole + screen + gravel pack. Not checked visually in the browser.

### wwell-ir editor overflowed its panel (Save + wellbore diagram pushed off-screen)

- **Symptom (IR-9085, long program-details text):** the editor's toolbar, the Save bar and the wellbore panel were clipped at the right edge.
- **Cause (measured live):** `.wwell-ir__detail-main > *` set `flex: 1; min-height: 0` but not `min-width: 0`, so `app-wwell-ir-editor` kept its content's
  natural width (1229px inside a 1030px panel) and `.wwell-ir__detail { overflow: hidden }` cut the overflow.
- **Fix:** `min-width: 0` on `.wwell-ir__detail-main > *` (`wwell-ir.component.scss`). Verified live at 1353×813, 1100×800 and 1920×1000: editor right edge
  equals the panel's, Save bar and diagram fully visible.

## 2026-11-18

### wwell-ir editor: General step (2.0) redesigned

- **Problem:** Program Details read display was one long grid of small fields; real values are long sentences, one per line (Completion Remarks, Acidization, Logging…).
  A first attempt at one-line dot-separated picks made those sentences overlap — dropped.
- **Final design:** three captioned blocks (Completion / Treatment / Development & Testing) via `programGroups`. In each, short values (type, open hole, liner size/depth)
  are a hairline-divided spec strip on one line; long-form values (`options` or `wide` rows) are one card each with a bulleted list at 0.875rem (empty ones dashed/muted).
  `buildProgramMainRows` split into `buildProgramCompletionRows` + `buildProgramTreatmentRows` (same combined output for the view page); `KvRow.wide` added.
- **Polish pass:** each card has a gradient icon chip (`KvRow.icon`), a hairline under its header, a soft shadow and an accent bar when filled; group titles have an accent tick + fading rule; the completion spec strip leads with a larger type cell; Geologist Contact is two person cards.
- **Verified live** (IR-9085, the long-text record): no overlap, remarks readable. 142 wwell-ir tests pass, tsc/eslint clean.
- **Mock A chosen (`tmp/general-card-mocks.html`):** cards now show each instruction as a numbered step on a connecting line (`.ire__steps`, `splitSteps()` in the editor); a one-instruction card shows plain text, an empty one a dashed one-line row. Card grid goes two-across only from ~860px. 142 wwell-ir tests pass.
- **Accordion:** each card header is a toggle (`openProgramCards` signal, Completion Remarks open by default); a folded card shows its first instruction as a one-line preview, an empty card is a dashed row with no toggle.
- **Polish 2:** completion strip is two-tier (type headline row, three measurements beneath); card hover state; expand/collapse-all button tints while all open.  (The `N/M filled` pill added here was removed again at the user's request.) Gotcha: `.ire__section-head` pushes every non-title child right with `margin-left:auto` — wrapping the title in a new element needs excluding there.
- **Edit-mode duplicate headings:** `WwellRichTextareaComponent` hides its own label when it equals the field's `groupTitle` (Transmission, Acidization, Logging… showed the word twice); the editable box got `role=textbox` + `aria-label` so it keeps an accessible name.
- **Program Details on the View page, shared component:** the redesigned read display (spec strip, accordion cards, numbered steps) was extracted from the editor into `WwellIrProgramDetailsComponent` (`wwell-ir/wwell-ir-program-details/`, own `.pd__*` styles) and is used by both the editor's General step and the View page's Details tab (replacing its `KvCard`). The host drives fold-all via `toggleAll()`/`allOpen()` (editor: `viewChild` + section-head button; View: template ref + title button). `ir` is optional on purpose — the editor's button reads `allOpen()` before the child's first binding, and a required input threw NG0950 in 20 tests.
- **Enterprise list layout (wide screens):** the floating cards zig-zagged on a wide screen (mixed open/folded heights in an auto-fit grid, stretched empty boxes). Long-form rows are now ONE aligned bordered list — label · preview · chevron, hairline between rows; an opened row shows numbered steps under the preview column, capped at 86ch. Rows with nothing entered are hidden (and a block with nothing left is dropped) except Flow Test / Development/Testing (`KvRow.alwaysShow`, shown as "Not specified"); empty spec cells are hidden too. A row with a single instruction is plain text (no pointless toggle), so fold-all only counts multi-instruction rows. The completion spec strip is a single row of equal cells on a wide host and the two-tier headline layout on a narrow one (container queries, not window media queries — same component sits in the narrow editor and the wide View card). Verified at 1920 and 1280 on the editor and the View page.
- 2026-11-18: Renamed 'Development/Testing' (and letter's 'Development Pump Test') to 'Pumping Test' in editor, View, letter preview and agwa-planning irLetter.html.
- 2026-11-18: IR letter PDF (agwa-planning irLetter.html; used by download, SAP, email): body 9→10pt, section headings 9.5→13pt semibold, tables 9→9.5pt, side margins 0.85→0.65in so the fixed 3-page layout still holds (IrLetterRenderTest passes).

## 2026-11-26

### wwell-ir: status lifecycle and "open for editing"

- **Rules:** new IR = Draft; Submit for Review now reads SAP's real status right after the trigger (it used to stay on the "In Progress" placeholder until the record was reopened); Recall resets to Draft once SAP confirms it. Clone was considered and dropped.
- **Locked records:** a submitted or approved IR (`isIrLockedForEdit`) always opens on the read-only view; Recall moved there from the editor footer. **Edit** warns that the IR returns to Draft, loses its SAP workflow and needs approval again. A live workflow is recalled first; a closed one (approved / rejected / cancelled / recalled) is reset directly (`reopenIr`).
- **Fixed on the way:** submit-then-recall in one session left Submit for Review hidden; a late SAP status read could write the old workflow id back; an unconfirmed recall could report success.
- 142 wwell-ir tests pass, tsc/eslint clean. Verified live on IR-9117: Open for Editing, submit (trigger then display), Recall and Edit; DB header checked after each. Local data gotcha: attachment bytes for IR-9083/9085 are missing in s3-client-service (fetch 404), so they can't be submitted until re-uploaded.
- There is no Delete IR button in the UI (removed in 3c43bc2c); `store.deleteIr` is currently unused by any component.

### "Link to well" refresh + WLDA SAP workflow

- **Bug:** New IR / New WLDA showed a stale well list. IR re-fetched only on selecting a saved record (a draft has no irSeq); WLDA fetched once when its route store was created. Both New buttons now re-fetch `/wells/eligible-for-ir`.
- **WLDA now follows the IR rules:** New saves as Draft only ("Save as Draft"; Submit is a separate step); SAP's real status is saved on the letter when read (`APPROVED` upper-case plus `sap_wf_aprv_dt`, because `current_flg` matches it exactly); confirmed recall resets to Draft; submitted/approved letters are read-only (`isWldaLocked`) and **Edit** warns before resetting (live workflow recalled first). No backend change.
- 188 wwell-planning tests, tsc, eslint pass. Verified live on temporary letters WLDA-16/17 (both deleted); WLDA-11/13/15 rows unchanged.
- Open: Delete is still offered for a letter with a live workflow (leaves it pending in SAP).
- WLDA "Link to Water Well" now uses `GET /prewaps` (`get_prewap_data_prc`, `docs/wlda/get_prewap_data_prc.sql`, unchanged; local DB already matched), so every pre-well plan is offered, labelled `w_prim_hid_w_num`. Row mapping: `surfacen`/`surfacee` → northing/easting; Total Depth = `td_md` only, no fallback to `target_dpth` (user's call: only what the proc returns for that column; local: td_md filled on 1 of 11, gosp_area_plant on 0). Verified live: 11 options, HAIL_601 auto-fills; nothing saved.

## 2026-11-26 — New IR is saved as Draft by the backend

- Cause of empty `sap_wf_status`: the insert does not write it; `Draft` came only from a second request sent by the browser, whose failure is ignored.
- Rule from the user: stored procedures are not changed. An earlier procedure edit was reverted (both files and the local DB).
- Fix: after creating a new IR, agwa-planning (`IntegratedRequirementServiceImpl.persist`) calls the existing `update_ir_sap_wf_prc` with no workflow id and status `Draft`. A failure is logged and does not fail the save.
- Verified through the API: create → Draft; re-save of an IR marked In Progress keeps its status and id.
- Found, not fixed: `DELETE /integrated-requirements/{irSeq}` returns 204 but the header row stays.
- Existing rows with an empty status were not changed.

## 2026-11-26 — SAP's real status is saved on submit, even after switching IR

- Cause: the status read after Submit for Review used the loader that cancels its request when another IR is selected, leaving the submitted IR as In Progress.
- Fix: `wwell-ir.store.ts` gives the submit its own status read (`saveSubmittedSapStatus`), sharing `applySapStatus` with the selection loader.
- Verified: temporary test failed before and passed after (not kept); live submit of IR-9083 with a switch before SAP replied saved In Process (attachment download stubbed in the test browser, local files are missing). IR-9083 reset to Draft. 188 planning tests, types and lint pass.

## 2026-11-26 — Blocking screen loader for SAP workflow actions (IR and WLDA)

- New `shared/components/screen-loader` (dialog that ignores Esc and backdrop clicks); messages and the 30s status timeout are in `wwell-planning/shared/wwell-sap-progress.config.ts`.
- IR and WLDA stores expose `sapProgress`; it covers submit, recall, reopen for editing and manual status refresh, and stays set until the final status is saved. While set, other SAP actions are ignored, route changes are refused and the browser warns on close/refresh.
- Automatic status reads when a record is selected do not block.
- WLDA submit now saves SAP's real status even if the selection changes.
- Live: IR-9083 submit + recall (attachment download stubbed in the test browser) and temporary WLDA letter 18 submit + recall (deleted after); clicks, Esc and Back were blocked; light and dark checked. IR-9083 is back to Draft.

- Loader wording shortened: Submitting… / Sending to SAP… / Fetching SAP status… / Updating status… / Recalling…; hint "Please don't close this page."

## 2026-11-26 — Legacy IRs with no status and no workflow id are Draft

- `wwell-ir-summary.mapper.ts`: no `sap_wf_id` and an empty or Draft `sap_wf_status` now gives status draft even when `publish_flg` is Y (Active list, editable). Rows with an id or a real status are unchanged. No database rows are written.
- Verified with temporary mapper tests and live on IR-9115 (publish flag set to Y for the test, then restored). 195 tests, types and lint pass.

## 2026-11-26 — Loader messages follow the user action; recall wait bounded

- Replaces the earlier wording: Submitting… → Updating status…; Recalling… → Updating status…; Reopening…; Refreshing status…. No internal-step messages (no Fetching / Sending).
- Fix: the recall confirmation wait is now 30s in total (before, each of 12 status reads could take 30s).
- Verified: 286 tests, types, lint, build; temporary test for a recall SAP never answers; live messages for IR submit, recall, reopen, refresh and WLDA submit, recall, refresh (temporary letter 19 deleted). WLDA reopen not confirmed live. IR-9083 back to Draft.

## 2026-11-26 — Repeating error toast, attachment errors, longer SAP waits, console logs removed

- Fix: a toast raised from an `effect()` came back every 6s for as long as the error stayed set. `NotificationService.show()` now runs untracked; regression test added to its spec.
- Submit with an unreadable attachment now names the file and says what to do (IR and WLDA, `wwell-attachment-error.util.ts`). WLDA submit no longer shows "Unexpected error" for HTTP failures.
- Waits: SAP recall confirmation 180s (checked every 3s; before, it gave up after about 18s), each status read or write 120s. Both are in `wwell-sap-progress.config.ts`. Loader hint now says it can take a few minutes.
- Running out of time shows a warning, not an error. A later read that reports Recalled now returns the IR or letter to Draft.
- Removed all `console.log` calls outside specs.
- Verified: 620 of 621 tests pass (the failure is the sidebar nav-order spec, which does not list WLDA; not changed here), types, lint, build. Live: missing attachment (IR; WLDA with stubbed 404), toast shown once, IR recall held unconfirmed for the full 180s (stubbed status) then Refresh reset it to Draft, WLDA submit, refresh, recall, reopen. Temporary letters 20-22 deleted, IR-9083 back to Draft. Not tested against real SAP; the status read/write timeout was not run to expiry.

## 2026-11-26 — SAP recall runs in the backend; only the recalled record is locked (IR and WLDA)

- Design: `docs/superpowers/specs/2026-11-26-background-recall-design.md`.
- Backend (`recall` package): `POST .../recall` answers 202 once SAP accepts and saves "Recall Pending"; a virtual thread checks every 3s for 3 min, a sweep every 30s covers the rest and restarts. Pending records get 409 on edit, delete and status writes. New `GET .../integrated-requirements/{irSeq}/sap-workflow`. Existing procedures only, no new dependency.
- Settings `planning.sap.*` added to `application.properties` (not tracked by git, so each environment needs `planning.sap.base-url` or `SAP_SERVICE_URL`). Local `agwa-stack/docker-compose.yml` sets it.
- Angular: recall no longer shows the blocking loader. `WwellRecallTrackerService` follows pending recalls from any screen. "Recall Pending" is excluded from the recall/rejected text checks (it would otherwise count as recalled). "Recall and Edit" is now "Recall"; edit once it is Draft.
- Verified: backend 121 tests; 47 end-to-end API checks against local Oracle with a controllable SAP stand-in (refusal, 500, slow, unconfirmed, approved/rejected, double click, 20 at once, restart while pending); frontend 649 of 650 (the old sidebar nav-order spec); types, lint, build. Live: IR and WLDA recall while moving around, toast from another screen, reload while pending, refused retry, dark mode, plus submit, refresh and reopen against the mock. Test letters deleted; header status columns match the starting snapshot. Not tested against real SAP.

## 2026-11-27 — Recall switched to Angular only

- Removed the backend recall (package, endpoints, 409 locks, SAP settings, compose `SAP_SERVICE_URL`). New-IR-Draft change kept.
- `shared/wwell-recall.service.ts` replaces the tracker: save `Recall Pending` → browser calls SAP `DELETE /recall` → follow SAP → save result. Re-reads the record before every save.
- `SapService.recall` restored. No backend API or stored procedure change; recall UI unchanged.
- Tests: backend 82/82 (clean copy); Angular 671/672 (old sidebar nav-order test); lint and build pass. Live IR + WLDA: slow confirm across modules, reload resume, refusal, refused retry, 503, unreachable SAP, stale screen, resubmitted-while-pending, two at once, approval beats recall, real mock. Not tested on real SAP.
- Seen, not changed: theme toggle logs NG0101 (`wwell-theme.service.ts` calls `appRef.tick()`).

- Fixed the theme-toggle NG0101: the view-transition callback runs outside Angular, so its `appRef.tick()` re-entered through an effect's zone exit. Now wrapped in `zone.run` (`wwell-theme.service.ts`), with a test that reproduced it. Verified live on Home, IR, WLDA and legacy layout.

## 2026-11-29 — No "initiation stage" status after Submit

- After Submit, SAP's start-up text (initiation stage) was shown and saved as sent. `SapService.getWorkflowStatus` now reports it as `In Progress` (IR and WLDA). Other SAP text, including closed statuses and "…Initiator", is unchanged.
- Tests: SAP service 17/17; Angular 683/684 (old sidebar nav-order test); lint, types, build pass. Live: IR-9083 submit with the SAP reply rewritten to "Initiation Stage" showed and saved `In Progress`; record restored to Draft. Real SAP wording not seen here.

## 2026-11-29 — "In Progress IR moves to Draft on click" (diagnosis, no code change)

- Opening an IR reads SAP; if the reply matches "recall" (not "recall pending"), `applySapStatus` saves wfId null + `Draft` with no message (same in `wlda.store.ts` `syncStatus`).
- Live, 8 s SAP delay, IR-9123: `Recalled` and `Recall Initiated` moved it to Draft; `In Process` and HTTP 500 did not. Blank reply: app tries to save `""`, DB unchanged, screen shows `In Progress`.
- With the unmodified local mock, 9123 and 9085 stayed `In Process`. Records restored. WLDA not run live. Fix awaits the user's choice.

## 2026-11-29 — Simple SAP status flow (IR and WLDA)

- Submit, refresh and opening/clicking a record: read SAP's latest status, save it, show it. Opening no longer turns a "Recalled" record into Draft. Refresh always writes. A blank SAP status changes nothing.
- A submitted record switches to the submitted view only after the latest status is saved, so the Submit button keeps its loader.
- Full-screen loader removed (`shared/components/screen-loader` deleted). Loaders are on Submit, Refresh, Edit (reopen), Recall. Opening another record during submit/refresh/reopen shows "Please wait".
- WLDA badge names a closed workflow with SAP's word ("Recalled") instead of "Rejected".
- Tests: Angular 703/704 (old sidebar nav-order test), lint, types, build pass. Live IR + WLDA with SAP replies delayed/rewritten in the browser: submit, click after outside change, refresh after stale DB, re-click, app recall → Draft. Records restored. Real SAP not tested.

## 2026-11-29 — Edit on a closed IR/WLDA → Draft, workflow id removed

- Already worked via Edit → confirm. Fixed a gap: a SAP status read still in flight could write the old status and workflow id back during the reset; replies for the record being reopened are now ignored (IR and WLDA).
- Tests: Angular 713/714 (old sidebar test), lint, types, build pass. Live: IR and WLDA with Recalled / Rejected / Approved → `Draft`, id null; IR also persisted after reload; Edit pressed during an 8 s SAP read stayed Draft. Records restored.

## 2026-11-29 — Loader in the SAP approval workflow while status changes are delayed

- The approval workflow panel (IR and WLDA) now shows a progress bar, the current step and "This can take a minute or more." while submitting, reading status, returning to Draft, sending a recall, or waiting for SAP to confirm one.
- The panel's refresh button spins for the same period. It is disabled while a request is running, and stays usable while a recall waits for SAP.
- IR editor: the status pill shows a spinner during submit and status reads.
- "Retry recall" keeps spinning while the recall is pending.
- Logic is in `wwellSapActivity()` (wwell-sap-progress.config.ts).
- Checks: 728/729 Jest tests (the one failure is the existing LeftSidenavComponent nav-order test), lint, tsc and build pass. Checked live against the local SAP mock with delayed replies; real SAP not tested.
- Follow-up: while a recall runs, the IR and WLDA headers show only a "Recall" button with a circular spinner (the "Recall Pending" header label and "Retry recall"/"Recalling…" wording are gone). Pressing it while pending still sends the recall again.
- Follow-up: "Recall Pending" still showed in the IR and WLDA list rows and the WLDA Details status box. Screens now say "Recall", with a circular spinner in the list rows. The stored status is still "Recall Pending".

## 2026-11-29 — Recall shows SAP's real status (simplified)

- Bug: after SAP answered "Recalled", the app saved Draft and removed the workflow id. It also saved its own "Recall Pending" status before calling SAP.
- Now: recall calls SAP, then reads SAP's status every 5 s until SAP closes the workflow (10 min limit). Only SAP's text is shown and saved; the workflow id is kept. Draft happens only through Edit with consent.
- Removed the "Recall Pending" status, its retry flow and the follow-after-reload logic. WwellRecallService is now only "send, then report SAP's statuses"; IR and WLDA stores save them through the same code as refresh/open.
- Reload during a recall: the lock and loader are gone; opening the record reads SAP's current status. Old rows stored as "Recall Pending" are replaced by SAP's status when opened.
- Replaces the 2026-11-26/27 background-recall design in docs/superpowers/specs.
- Checks: 708/709 Jest tests (existing LeftSidenavComponent nav-order test fails), lint, tsc, build pass. Checked live with the local SAP mock; real SAP not tested.

## 2026-11-29 — IR: Location Map for Ministry + report download choice

- New optional attachment slot **7.4 Location Map for Ministry** (`location-map-ministry`). Not part of the Submit gate.
- **Download IR report** now opens a dialog with a "Report for" dropdown: **For Aramco use** / **For Ministry use**.
  Same letter and other attachments in both; Aramco appends the Location Map, Ministry appends the Ministry map in the same place.
- "For Ministry use" is disabled until a Ministry map is attached.
- SAP submit (letter PDF and separate files) and the Notify email use the Aramco version; the Ministry map is never sent to SAP.
- No backend change. Verified live on IR-9120 by checking the merged PDF pages for both choices, then removed the test files.

## 2026-11-29 — Office report: "click still updates to Draft" while SAP says Recalled

- Not reproducible with the current working tree. Tested IR and WLDA live with SAP returning Recalled: row click, re-click,
  refresh, tabs, navigation, reload and idle wait all keep SAP's text; IR also eye icon, filters and other spellings.
- The only Draft write seen: Edit, then confirm "Open for Editing" (the agreed reopen rule).
- The last commit (0fe444d) still has the old recall service, which saves Draft with no workflow id when SAP says Recalled.
- Build check: old build contains "recalled and returned to Draft"; current build contains "SAP status is now".
- No code changed. Test records restored.

## 2026-11-29 — IR attachments: Ministry map moved under Location Map

- Order is now 7.1 Location Map, 7.2 Location Map for Ministry, 7.3 Initiation Request, 7.4 Drilling Approval Letter.
- Changed the slot list, section navigation and form schema (the navigation and the cards must share one order). Report page order and SAP attachments are unchanged.
- Checks: Jest 708/709 (only the old sidebar menu-order test fails), lint, tsc (app + spec) and build pass. Order checked live in the editor on IR-9120.

## 2026-11-29 — WLDA SAP flow aligned with the IR

- Badge shows SAP's own text (e.g. "In Process", "Pending Approval", "Recall Pending") instead of "In Progress".
- Delete is refused while the SAP workflow is open: recall first, delete once SAP closes it.
- Approval follows the IR rule: approval wording counts, but with an unfinished step the badge is amber and there is no stamp. 'APPROVED' plus the approval date (what marks the current letter in the database) is saved only when every step is approved.
- The PDF sent to SAP leaves out the workflow table. Download reads and saves SAP's latest status first.
- After submit, SAP's status is read once, not twice.
- No backend or procedure change. Checks: Jest 738/739 (only the old sidebar menu-order test fails), lint, tsc (app + spec), build. Verified live with the local SAP mock; test letters WLDA-11 and WLDA-13 restored.

## 2026-11-29 — WLDA: BI 60 / BI 58 toggle

- New WLDA form only: a two-way switch above "Link to Water Well", right-aligned, BI 60 by default. It does not show when editing a saved letter.
- The value is held in the draft only. It is not saved and does not change the letter, PDF or SAP submission (there is no column for it).
- Checks: Jest 738/739 (only the old sidebar menu-order test fails), lint, tsc (app + spec), build (the WLDA form stylesheet is 1.94 kB over its 20 kB warning budget). Verified live in light and dark theme: default, switching, arrow keys, choice kept after linking a well. No letter was created.

## 2026-11-30 — WLDA: "Save as Draft" renamed to "Save WLDA"

- Label change on the new WLDA form only.
- Reported disabled button: not a defect. With HAIL_610 linked, Total Depth stays empty and it is required; entering a value enables the button (checked live, nothing saved).
- Checks: lint, Jest wwell-planning 295/295, build.

## 2026-11-30 — WLDA: Cathodic Protection Required is now saved

- Applied the latest `insert_wlda_letters_prc` (adds `p_cathodic_protect_flg`) to the local Oracle package and the init script, unchanged.
- New column `EXAD_AGWA_WLDA_LTR.CATHODIC_PROTECT_FLG VARCHAR2(1)` (`Y`/`N`): added to the live table and the init script. The type follows the other `_FLG` columns because the procedure doesn't state it.
- agwa-planning: create request, insert params, mapper, service, validator (`Y`, `N` or empty) and the letter read DTO.
- Angular: create sends `Y`/`N`; saved letters tick Yes/No on the sheet, the locked edit form and the PDF. Older letters have no value and tick neither box.
- Checks: Java 83/83 (run on a copy), Jest wwell-planning 300/300, lint, tsc, build. Live: created a letter with Yes, Oracle stored `Y`, it read back after reload; the test letter was then deleted.
- Not committed. The office database needs the same column before this package compiles there.


## 2026-12-02 — IR: LEGACY status

- `SAP_WF_STATUS = 'LEGACY'` (any case) shows a "Legacy" badge and has its own list filter, even when `publish_flg = 'Y'`.
- Legacy records are read-only. Edit shows the same confirm dialog as a rejected/recalled/approved IR, then writes "Draft" and clears the workflow id.
- No Recall, no Request Approval, no letter stamp for a Legacy record; a SAP status read never overwrites LEGACY.
- No backend change: `get_ir_header_prc` already returns the column.

## 2026-12-02 — WLDA: LEGACY status (same rules as the IR)

- `SAP_WF_STATUS = 'LEGACY'` shows a "Legacy" badge; the list has new All / Legacy chips.
- Legacy letters are read-only; Edit shows the reopen confirm dialog, then writes "Draft" with no workflow id or approval date.
- No Recall, Submit or APPROVED stamp; a SAP status read never overwrites LEGACY. Delete is allowed, as for other closed letters.

## 2026-12-02 — IR: published Recalled record listed under Approved

- Cause: `publish_flg = 'Y'` maps to status "approved", and `irListBucket` checked that before SAP's status text.
- Fix (`wwell-ir.config.ts`, `irListBucket` only): SAP status decides first (Rejected/Cancelled/Recalled → Rejected, Approved → Approved, still moving → In Progress).
- Follow-up (same day): the list filter now ignores `publish_flg` entirely; empty or Draft status → Active.

## 2026-12-02 — Lint and unit tests

- Lint clean. Updated the sidebar nav-order test to include WLDA (restored to the nav on 2026-11-24).

## 2026-12-02 — IR list: new status filters

- Filters are now Draft, In-Process (SAP), Rejected, Recalled, Approved, plus Legacy (kept). The list opens on Draft.
- Cancelled → Rejected; Recall Pending → In-Process; a workflow id with no status → In-Process. `publish_flg` is not used.

## 2026-12-02 — IR: no empty SAP workflow block

- A record with no workflow id (Draft, Legacy) shows only its status label in the editor header: no ring, refresh button or popover. View mode no longer shows the empty approval side panel.

## 2026-12-02 — WLDA: same filters and empty-workflow rule as IR

- Filters: Draft, In-Process (SAP), Rejected, Recalled, Approved, Legacy; opens on Draft. New WLDA switches to Draft. Changing filter opens the first letter of that list (unsaved edits are confirmed first).
- A letter with no workflow id shows no approval panel; View mode uses the full width.
- Chip styles moved to shared/_wwell-status-chips.scss, used by IR and WLDA.

## 2026-12-02 — WLDA: remarks mandatory

- Remarks is required when creating and editing (blank or spaces only is refused); starred in the form, message shows at once in Edit.
- A letter saved without remarks can't be submitted for approval until remarks are added and saved (button disabled with the reason).
- Checked in the UI only; the backend does not enforce it.

## 2026-12-03 — WLDA: confirm location on save

- Save WLDA (new letter) now opens a dialog showing Well, North (Y), East (X) and UTM Zone; the letter is created only on "Confirm & Save". Save changes (edit) is unchanged, as the location cannot be edited.

## 2026-12-03 — WLDA: searchable water well link, Total Depth from target depth

- "Link to Water Well" has a search box (ignores spaces, "-" and "_").
- Total Depth now comes from `target_dpth` (`targetDpth`) instead of `td_md`, on the new form, saved letters and the PDF. Reservoir already comes from `target_form`. No database change.

## 2026-12-03 — WLDA: update procedure takes the cathodic flag

- `update_wlda_letters_prc` now has `p_cathodic_protect_flg`. agwa-planning passes it (DTO, params, mapper, service, Y/N check, init script); local package recompiled.
- The UI echoes the saved `cathodicProtectFlg` on every update (save, submit, status refresh, reopen), because the proc overwrites the column. The Yes/No toggle stays locked in Edit.

## 2026-12-06 — WLDA: Distribution list from the lookup table

- The letter's Distribution now comes from `EXAD_DHUB_LKUP_DATA` (`APP_CODE='AGWA'`, `LKUP_NAME='wlda_distribution_menu'`, one row per recipient, 24 rows, order = `EP_CR_DATA_DT`). The same list prints on every letter (sheet and PDF, including the PDF sent to SAP); with no rows it falls back to the old placeholder.
- No new table column and no backend change: `GET /dropdown-menus` already returns every menu. The free-text Distribution box on the form is replaced by a read-only scrolling list.
- Data script: `docs/wlda/exad_dhub_lkup_data_wlda_distribution.sql` (re-runnable, `SET DEFINE OFF` because of the `&` in names); the same rows are in agwa-planning's local init script `07-exad-dhub-lkup-data.sql`.
- Not run against a database from here (Docker unreachable). Names are copied from the screenshot as printed, e.g. "R S-103" and lower-case "infrastructure".

## 2026-12-07 — WLDA: BI 58 / BI 60 sets the SAP scenario and the initiating manager

- Submit for Approval sends `scenario_id` `WW58` for BI 58 and `WW60` for BI 60 (it used to send the IR's scenario).
- "Initiated By" on the sheet and PDF shows "Manager" with the division on the line below: "Groundwater Div" (BI 58) or "SA Oil Drilling Engineering Div." (BI 60).
- The BI toggle now also shows in Edit.
- No column yet: the choice is held in memory only, so after a page reload a letter falls back to BI 60.
- Scrollbars are hidden across the WLDA page and the "Link to Water Well" dropdown; scrolling still works.
- PDF: long names and titles now wrap inside the SAP workflow table instead of overlapping. Field, Well No. and Well Type/Reservoir values are centred in their cells (PDF and sheet).
- Navigation: WLDA now opens on an AG Grid of all letters (one search across all columns, sorting, paging: 10 rows by default, the user's own choice is remembered) instead of the side list and status chips. A row opens the letter read-only; the pencil opens it for editing; the bin deletes after confirmation, including its stored files.
- agwa-planning: `GET /prewaps` now returns all 24 columns (empty ones as `null`; applies to every map-row query, via `quarkus.mybatis.call-setters-on-nulls`).
- agwa-planning paths changed from `/planning/api/v1/...` to `/v1/...` (the gateway already adds `/api/planning`); the three Angular planning services follow. Deploy both together.
- WLDA in the sidebar always opens the table with freshly read letters, from any WLDA screen or another page (unsaved edits are confirmed first).
- WLDA attachments: several picked files now open one dialog listing them all, each with its own upload and remove buttons, plus Upload all.
- WLDA loaders: the same in-button spinner as IR on Create, Save, Delete (toolbar and table) and Download (Submit and Recall already had it).
- WLDA reservoir: shown as `CODE - full name` everywhere, looked up by `targetForm` in the aquifer list (same call as IR). The local DB has no `aquifer_list`, so local shows codes only.
- WLDA motion: opening a letter, going back, View/Edit and tab changes now fade and slide in (off for reduced-motion users).

## 2026-12-08 — WLDA list on one background

- Removed the list's white card, which ended at the pager and split the screen. The page is now one background; only the table is raised (`--wp-shadow-2`). Checked in light and dark.
- "Failed to load WLDA letters" was the local planning backend restarting on a platform version that does not exist (`3.33.4.SP3-redhat-00005`). Set back to `3.33.4.SP3-redhat-00001`; `00005` is only the version of `quarkus-vertx-http` inside it.
- Follow-up: gray under a short table still read as a split, so the list screen is now one `--wp-surface` to every edge (`.wlda` without an open letter). An open letter keeps the page background.
- WLDA PDF: the signed-in user's network ID is tiled diagonally on every page, matching the IR letter, on both Download and the copy sent to SAP. The on-screen letter and attachments are not stamped.

## 2026-12-08 — Nexus IQ jackson-databind
- Pinned jackson-databind to 2.21.9 (upstream build) in the planning pom; platform ships 2.21.8.redhat-00001. Compiles; tests and Nexus rescan not run.
- CVE-2026-142546 / GHSA-268j-6pjg-73vh are only fixed in 2.21.10 (unreleased).
- Rescan: only CVE-2026-142546 (8.7) left on 2.21.9. No release has the fix yet (2.21.10 / 2.23.1 unreleased). Drafted a waiver request; kept 2.21.9.
- Mitigation for CVE-2026-142546 (local backend): JSON nesting depth capped at 50 (JsonReadLimitsCustomizer) and quarkus.http.limits.max-body-size=5M (properties file is not in git). Temporary test passed; 6 MB body returns 413. Not yet in office.
- Daily operations pom: removed the netty 4.1.138 pins (they downgraded the platform netty). Resolves to 4.1.139.Final-redhat-00001, which has the fix for CVE-2026-142441/142443/142450. Nexus rescan not run.

## 2026-12-08 — IR letter PDF: all text flush left

- Planning backend `irLetter.html`: removed the section-text (20pt) and footnote (26pt) indents; table headers and cells are left-aligned.
- `LegacyIrTextUtil.strip` now also removes leading non-breaking/wide spaces on each line of remarks.
- Affects both Download PDF and the SAP submission. 34 letter tests pass on a scratch copy; preview PDF checked. Office backend still needs both files.

## 2026-12-08 — Liner label follows the Liner Depth box

- Completion liner callout is now "+/- Nft of Liner (Screen)" (screen, screen + gravel pack) or "+/- Nft of Pre Perf Liner"; blank shows the name only. No target depth on that label or its hover card.
- Liner is drawn to the entered figure only when it is below the last casing shoe, otherwise to target depth.
- 230 related tests, type check and lint pass; both labels checked live on IR-9083 without saving.
