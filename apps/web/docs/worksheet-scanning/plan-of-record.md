# Worksheet scanning: plan of record (2026-11-29, rev. 1, for owner review)

Companion to the [session architecture plan](../session-architecture/plan-of-record.md) and the [practice kinds plan](../practice-kinds/plan-of-record.md). Those two own the session, the try atom and the kind contract; this document settles how a **photographed worksheet** becomes tries in that session, with the adult doing as little as possible. It replaces the current parse → review → approve pipeline and the separate QR grader. Nothing here is built; the owner chooses first (§8).

Paths are under `apps/web/src/` unless noted. Code claims were read at `ca8fd642b` (PR #312 merged). The study behind this plan is summarised in §1; its evidence is the live counts of 2026-11-29 (32 photos, 14 parsed, 2 approved, none since February; 70 % of answers read as blank; the current `claude_code` path has never parsed a sheet in production).

**Owner's framing (2026-11-29):** scanning stays; the kids do worksheets and online practice; sheets may be printed from abaci.one or come from an abacus workbook; the adult never says which.

---

## 0. Decisions in one screen

| # | Decision | Status |
|---|---|---|
| D1 | **One flow for both kinds of sheet.** A QR on the sheet means known problems: only the handwriting is read. No QR means a layout read, then per-cell reads of terms and answers. The adult is never asked which. | Proposed |
| D2 | **Scan starts on upload.** No Parse tap. One `worksheet-scan` task per photo, started by the upload route. | Proposed |
| D3 | **Per-cell reads at native resolution, read twice, accepted on agreement.** Printed terms are read from a crop with the answer box **masked**; the answer from the answer box alone. Self-reported confidence is recorded, never used to decide. | Proposed |
| D4 | **Review is the disagreements only.** Cells the two reads agree on are not shown for review. One Approve; it is the only confirmation. | Proposed |
| D5 | **The model's read is immutable; the adult's corrections are a separate list.** `approved` means one thing: the adult pressed Approve and tries exist. | Proposed |
| D6 | **Worksheet tries are arithmetic tries, counted.** Kind `arithmetic`, the offline session's abacus part, evidence from the terms, neutral timing weight; an excluded cell is `source: 'teacher-excluded'`. | Owner decision §8 Q1 |
| D7 | **The QR grader (`worksheet_attempts`) is deleted**, its two failed rows with it; the worksheet creator's mastery panel keeps its own table. | Owner decision §8 Q2 |
| D8 | **A sheet costs one scan from the allowance, at upload; every re-run is free.** | Proposed (settles #312's follow-ups) |
| D9 | **The benchmark is PR 0 and gates every prompt, schema and rule change.** | Proposed |

---

## 1. Why (the study, in one paragraph)

Today one call reads the whole page at a 1568 px long edge (`lib/llm-image.ts:18`) and must return every problem, every digit, every minus sign and 64-80 bounding boxes in one JSON (`lib/worksheet-parsing/prompt-builder.ts:29-189`). The data says it could not: confidence averaged 0.33, 136 of 194 answers came back `null`, and the adult hand-changed 5 of 11 term lists on the sheets that were approved. Around that call the app asks for a crop screen and a Parse tap per photo, a card per low-confidence cell (three thresholds, 0.7/0.8/0.85), keeps two copies of the result that different routes read and write (`approvedResult` vs `rawParsingResult`; `attachments/[attachmentId]/review/route.ts:91,124`, `approve/route.ts:84`, `lib/tasks/worksheet-reparse.ts:471`), merges re-parses by array index, never shows an error, and lets an excluded problem become a try (`lib/worksheet-parsing/session-converter.ts:118-162` never reads `excluded`). The design below removes the full-page read, the Parse tap, the second copy, and all three review surfaces.

---

## 2. What the adult does

### 2.1 Before (today)
Open the student's page → Add offline session (date, practice types) → Upload or Take photo → corner screen, Done → tile shows the photo → tap Parse → wait ~50 s → tile turns yellow "N problems" → tap Check → a card per cell under 0.85 (most of them), Approve each, or edit terms in a free-text field → Continue → Close → tap Create Practice Session. Per extra photo: corner screen + Parse again. A wrong read with high confidence is never shown. A failure returns the Parse button with no message.

### 2.2 After: a workbook page, on the phone
1. On the student's page, tap **Add worksheets**. The camera opens full screen (the existing `CameraModal` with its corner detection, taken full screen with an auto-shutter).
2. Point at the page. The shutter fires when the page is steady; the corners are shown for one beat with **Retake** available; otherwise the photo is kept and the camera stays open for the next page. No Done button. (Corner correction is on the review screen, not here: §2.6.)
3. Tap **Done** when all pages are shot. Each photo uploads and its scan starts at once. The sheet tiles show "Reading…" with cells filling in as they are read.
4. When a sheet finishes, its tile says either **"All 32 read · Approve"** or **"29 read · 3 to check"**.
5. Tap a tile with cells to check. The sheet image fills the screen; the flagged cells are outlined; the first is zoomed. Under it: the two readings side by side as big digits ("1 7 · 1 1"), each tappable, plus a digit pad. Tap the right one, or type. **Blank** and **Can't tell** are two more buttons. Next cell. Three cells is about six taps.
6. Tap **Approve**. The tries are written. The tile turns green: "32 problems · 27 right".

That is: shoot, Done, (fix a few cells), Approve. For a clean sheet: shoot, Done, Approve.

### 2.3 After: an abaci.one sheet, on the phone
Identical. The scan finds the QR, looks up the problems, and reads only the handwriting. The tile reads "All 20 read · Approve" sooner (half the calls). If the family printed the sheet, the adult sees nothing different except speed. The one visible difference: a flagged cell on an abaci.one sheet never asks about the problem, only about the answer.

### 2.4 After: several sheets in one go
The camera stays open across pages (§2.2 step 2); on desktop the file picker takes many files. Every photo is one tile and one task; they read in parallel (bounded by the proxy, §3.7). Tiles that need no check show one **Approve**; the section header offers **Approve all clean sheets** when two or more are ready. Each sheet is approved on its own (one Approve per sheet is the irreversible step), so a half-checked sheet never blocks a clean one.

### 2.5 After: desktop
**Add worksheets** opens the file picker (multi-select) or accepts a drop. No corner screen: the scan rectifies the page itself (§3.1). Review is the same screen with the mouse: click a cell, click a reading or type.

### 2.6 Correcting a wrong auto-detect
- **Page corners wrong** (a tilted crop, a cut-off row): the review screen has **Adjust page** which opens the existing `DocumentAdjuster` on the stored original; Save re-runs the scan. The adult sees this only when they look for it, or when the scan itself reports "I found 24 cells but the page looks cut off" (a layout-call warning, §3.2).
- **A cell box wrong** (the model found 31 cells on a 32-cell page, or a box straddles two columns): the review screen shows the grid faintly. Long-press a cell to **Move/resize**; **Add a cell** draws one; **Remove** drops one. Each edit re-reads that cell only (two calls). Pointer events, so it works on phone and desktop (today's overlay is mouse-only, `components/worksheet-parsing/BoundingBoxOverlay.tsx:189-260`).
- **The QR was read but it is the wrong sheet** (a reprint with a different seed under the same share id cannot happen: the share config is immutable; a wrong page number can): the review screen shows "abaci.one sheet · page 2 of 3"; tapping it offers the other pages. Choosing one re-reads the answers against that page's problems.
- **A cell the reads agreed on but is wrong**: tap any cell on the review screen; it opens like a flagged one. The adult is never required to look, but can.

### 2.7 What a failure looks like
- The scan task fails (proxy refused, timed out, bad image): the tile says **"Couldn't read this sheet"** with the reason in plain words ("The AI service didn't answer in time", "This photo is too blurry to read") and two buttons: **Try again** (free; §3.8) and **Remove**. Never a raw error string; the raw error is in the task row for the admin page.
- Some cells failed and the rest read: the sheet proceeds; the failed cells are flagged with "Couldn't read" and the adult types them or marks **Can't tell**.
- The upload itself fails (offline, 413): the photo stays in the camera roll strip with a red mark and **Retry upload**; nothing is dropped silently (today's queue drops the file, `hooks/usePhotoManagement.ts:176-178, :301-305`).
- Reload mid-scan: the tiles reconnect to their tasks and show the current state (the task manager's replay). Nothing is lost; nothing restarts.
- Allowance used up: the **Add worksheets** button itself says "0 of 3 scans left this month · Upgrade"; an upload past the cap is refused before any photo is taken, and the message says so.

---

## 3. Architecture

### 3.1 Capture and storage
- The client keeps the camera, the corner detector and `DocumentAdjuster` for the camera path; it stops requiring the corner screen. It uploads the **original frame** (JPEG 0.95) plus the detected corners; it no longer uploads a cropped file. For the file-picker path it uploads the file as is.
- The upload route (`api/curriculum/[playerId]/sessions/[sessionId]/attachments`, POST) stores the original under `data/uploads/players/<playerId>/<uuid>.<ext>` as today, writes the `practice_attachments` row, **and starts one `worksheet-scan` task** with `{ attachmentId, playerId }` as its input. No image in `input` (§3.8).
- The scan task's first step rectifies: `sharp` applies EXIF rotation, then the stored corners (or, with none, the server runs the same quad detection the client has, ported from `lib/vision/quadDetection.ts` to run on a downscaled copy; fallback = whole image) and writes the **working image** `<uuid>.page.jpg` at full resolution. Every later crop is from this file; its dimensions are stored on the row (`pageWidth`, `pageHeight`) so cell boxes, stored normalized, are reproducible.
- **Retention**: the original and the working image stay while the attachment exists (as today). A `sheet.json` sidecar is not used; everything is in the row (§3.6).

### 3.2 Detection: two paths, one result
Both paths produce the same `SheetLayout`: `{ source: 'qr' | 'vision', cols, rows, cells: [{ cellId, row, col, box, answerBox }], warnings: string[] }` with boxes normalized to the working image.

**QR path.** The task decodes the page image with `jsqr` (pure JS, raw RGBA from sharp; try at full size, then the four quadrants downscaled; stop at the first hit). Today's sheets encode `https://abaci.one/worksheets/shared/<shareId>` (`app/create/worksheets/typstGenerator.ts:556-585`); PR 4 adds `?p=<page>` so a multi-page sheet names its page. The share id resolves to the immutable config in `worksheet_shares`, and `generateProblems(config)` with the stored seed reproduces that page's problems (`app/create/worksheets/problemGenerator.ts`). Cells: PR 4 also makes the Typst generator emit a **layout sidecar** at download time (`worksheet_shares.layout`, JSON: page size and each cell's box and answer box in page fractions, from the generator's own grid arithmetic, checked once against a rendered page in a test). With the sidecar, the QR path needs no model call for layout; the four page corners plus the QR's own position fix the mapping. Until the sidecar exists for a given share (sheets printed before PR 4), the QR path falls through to the vision layout call **with the problem count and grid shape as hints**, and still never reads the printed terms.

**Vision path.** One structured call on the whole page at 1568 px: `{ cols, rows, cells: [{ row, col, box, answerBox }], pageCutOff: boolean, warnings }`. Nothing else: no digits, no answers. The prompt asks for the grid, not for problem content, and gets the count check for free (a 4x8 page with 31 cells is flagged). A geometric clean-up follows: cells are snapped to the median row/column lines so one bad box does not shift its neighbours. Workbook pages that are not a grid (a single column of long problems) are a `rows x 1` grid; the layout call is told that is allowed.

### 3.3 Per-cell reads and the agreement rule
Every cell is cut from the working image at native resolution with 6 % padding (so a 2500 px wide page gives a 300-400 px crop per cell; digits are 40-60 px tall instead of 8-12).

- **Answer read** (both paths): the crop is the **answer box only** plus 20 % context; the printed terms are not in the picture. Schema `{ digits: string | null, isBlank: boolean }` (a string, so a leading zero and "can't tell" survive; parsed to a number afterwards). Read **twice**: once at effort `low` with 6 % padding, once at effort `medium` with 12 % padding. Agree (same digits, or both blank) → accepted. Disagree → flagged with both readings. Both `null`-but-not-blank → flagged "Couldn't read".
- **Terms read** (vision path only): the crop is the whole cell with the **answer box painted white** (the model cannot reconcile against handwriting it cannot see; today's prompt spends 40 lines asking it not to). Schema `{ terms: number[] }` with the sign convention of today's `ProblemTermSchema`. Read **once**, then checked: 2-7 terms, first positive, all within the sheet's digit range (the median width across the sheet), and the sum is a plausible answer. If the accepted student answer differs from the sum, the terms are read **a second time** (different padding); agree → accepted (the kid was wrong, which is the point); disagree → flagged with both term lists. A terms read that fails the shape check is re-read once, then flagged.
- **QR path**: no terms read. The known problem is the truth.
- Confidence fields are kept in the schemas and **recorded** per read for the calibration metric (§6); nothing branches on them.
- Prompt and schema text live in `lib/worksheet-scan/prompts.ts` and are fixture-tested (§6 gate).

### 3.4 One read, one corrections list, one `approved`
The row (`practice_attachments`, §3.6) carries:
- `scan`: the immutable scan result: `layout`, and per cell `{ cellId, reads: [{ kind: 'answer' | 'terms', effort, pad, value, confidence, model, ms }], accepted: { terms?, answer?, blank? } | null, flag: null | 'answer_disagree' | 'terms_disagree' | 'unreadable' | 'cell_failed' }`. Written once by the task when it completes; a re-run writes a new `scan` and the old one is kept in `scanHistory` (capped at 5).
- `corrections`: `[{ cellId, field: 'terms' | 'answer' | 'exclude' | 'box', value, by: userId, at }]`, append-only, written by one PATCH route. The effective sheet is `scan` with `corrections` folded over it, computed by one pure function `effectiveSheet(scan, corrections)` used by the review screen, the Approve route and the tests.
- `status`: `'uploaded' | 'scanning' | 'ready' | 'needs_check' | 'approved' | 'failed'`; `approved` is written only by the Approve route, in the same CAS write that appends the tries. `needs_check` means at least one flagged cell has no correction; `ready` means none. The old `parsingStatus`/`needsReview`/`approvedResult`/`rawParsingResult`/`reviewProgress`/`llm*` columns are dropped in PR 6 after the backfill (§3.6).

### 3.5 Tasks: retries, timeouts, cancel, reload, errors
- Task type `worksheet-scan` (counted, §3.9) and `worksheet-rescan` (uncounted; same handler). Input `{ attachmentId, playerId, reason?: 'adult' | 'corners' | 'cells' | 'page', cellIds?: string[] }`. The handler reads the image from disk.
- **One task per sheet**, cells read inside it with a bounded pool (`LLM_CLAUDE_CODE_MAX_CONCURRENCY`, 4 today). Progress events per cell (`cell_read { cellId, accepted | flag }`) drive the tile's fill-in; the persistence middleware's snapshots are not needed (no reasoning stream is shown).
- **Per-call timeout 60 s**; a timed-out or `LLMApiError` call is re-issued **once**, same proxy, same model (this is a retry of the same call, not a fallback; failover between upstreams stays the proxy's). After that the cell is `cell_failed` and the sheet continues. **Task timeout**: the type's entry in `taskTimeouts` (`lib/task-manager.ts:67`) is 10 minutes for both scan types; inside that, the handler sets its own deadline of 60 s + 15 s x cells and aborts the pool when it passes. The 4961 s hang of the old era cannot recur: the task manager's timer fails the task, and the handler's pool is aborted through an `AbortSignal` passed to every call (`packages/llm-client` honours `signal`, `providers/claude-code.ts:78`).
- **Cancel**: one path, `task:cancel` through the socket, which the handler sees between cells and the pool's `AbortSignal` sees mid-call. The REST `DELETE /parse` route goes away.
- **Reload**: the client asks `GET …/attachments/[attachmentId]/scan` for the row and, if `status === 'scanning'`, the task id, and subscribes; the task manager replays events. No polling. If the socket gives up reconnecting, the tile shows "Connection lost · Reload" instead of a spinner forever.
- **Errors** are classified in the handler into `failureClass: 'timeout' | 'proxy_refused' | 'bad_image' | 'no_cells' | 'cancelled' | 'orphaned' | 'other'` stored on the row with the raw message in the task's `error`; the tile copy is keyed on `failureClass` (§2.7). Zombie cleanup sets `orphaned`.
- **Partial failure**: cells that failed twice are flagged, not fatal; the sheet is `needs_check`. A sheet is `failed` only when layout fails or more than half its cells fail.
- No `setTimeout`/`setInterval` waits anywhere in the flow; the two timers above are the task manager's own timeout and the per-call abort.

### 3.6 Storage
`practice_attachments` (migration 0153, through `/db-migrate`): add `status`, `page_width`, `page_height`, `page_filename`, `layout_source`, `scan` (JSON), `scan_history` (JSON), `corrections` (JSON), `failure_class`, `approved_at`, `approved_by`. Backfill (PR 1): for the 32 existing rows, `scan` = the old `rawParsingResult` mapped cell-for-cell with `reads: []` and `accepted` from its values (so history renders), `corrections` = the diff of `approvedResult` against it by `problemNumber`, `status` = `approved` where `sessionCreated`, else `needs_check` where a result exists, else `uploaded`. The old columns are read nowhere after PR 5 and dropped in PR 6 (migration 0154).

`background_tasks.input` holds ids only; the 3 MB of base64 in the 23 existing rows is nulled by PR 1's migration (`UPDATE background_tasks SET input = json_remove(input, '$.imageDataUrl') WHERE type IN ('worksheet-parse','worksheet-reparse')`).

### 3.7 Calls per sheet and concurrency
| Sheet | Layout | Per cell | 20 cells | 32 cells | 40 cells |
|---|---|---|---|---|---|
| abaci.one, sidecar present | 0 | 2 answer reads | 40 | 64 | 80 |
| abaci.one, no sidecar (printed before PR 4) | 1 | 2 | 41 | 65 | 81 |
| workbook, kid all right | 1 | 2 answer + 1 terms | 61 | 97 | 121 |
| workbook, kid wrong on k cells | 1 | + 1 terms re-read per wrong cell | 61 + k | 97 + k | 121 + k |
| worst case (every cell re-read, 1 retry each) | 1 | up to 8 | 161 | 257 | 321 |

Each cell call is small (one crop of ~100 KB, a 30-line prompt, a 10-token answer); the proxy's time per call, not tokens, bounds the sheet. At 4 concurrent calls and ~4 s per call, a 32-cell workbook sheet is about **100 s**; at 8 concurrent, about 50 s; an abaci.one sheet with a sidecar about half that. **Question for Apiary:** the burst limit the `claude-abaci` class (or whichever class the bench picks, §8 Q4) allows a single client, and whether a scan should declare itself (a header or class) so a sheet's burst is not mistaken for abuse. If the answer is 4, the bench tries **k cells per call** (two to four crops in one message, one JSON array out) as a variant and ships the smallest k that keeps the §6 bar; the design above is k = 1.

### 3.8 Re-runs
`worksheet-rescan` is started by: **Try again** on a failed sheet (whole sheet); **Adjust page** (whole sheet, new corners); a cell box edit, add or remove (those cells only); a page choice on a QR sheet (answers only). Each writes a new `scan` and keeps the old in `scan_history`; corrections are kept and re-applied by `cellId` where the cell still exists, and listed as "no longer applies" where it does not. Never counted against the allowance (§3.9).

### 3.9 The allowance (builds on PR #312)
- The counted type is `worksheet-scan`, created once per photo by the upload route with the `TaskAllowance` from `lib/tasks/worksheet-parse-allowance.ts` (statuses pending/running/completed; per-player cap, per-scanner cap for non-parents; `background_tasks.player_id`, migration 0152). `worksheet-rescan` is not counted. So **a sheet costs one scan, at upload; retries never cost** (settles #312 follow-up 3).
- The refusal happens **before** the photo is stored: the upload route checks the allowance first and answers 403 `PARSING_LIMIT_REACHED`; the camera disables the shutter when `remaining === 0` (fetched once when the camera opens, not polled). Nothing is written on refusal (settles #312 follow-up 1: today `startWorksheetParsing` writes `parsingError`/`parsedAt` before `createTask`, `lib/tasks/worksheet-parse.ts:104-111`; the new handler writes the row only from inside the task).
- A failed scan does not count (as #312); the free **Try again** is a `worksheet-rescan`.
- Household plans: `getEffectiveTierForStudent` ignores household plans, so a cap can depend on which parent scans (#312 follow-up 2). This plan does not change the helper; §8 Q5 asks the owner.
- Month boundary: UTC midnight (#312 follow-up 4). This plan keeps it and says so in the copy ("resets on the 1st"); §8 Q5.

---

## 4. Practice data: from an approved sheet to tries and evidence

Read against the practice-kinds plan (§1.3 kind contract, §3.1 storage, R9/R16) and the session architecture plan (§2 try record, §3.3 writers).

- **Session.** A sheet belongs to the offline session the adult created (date + practice types), as today (`practice_attachments.session_id`). Its tries go to that session's **first part the adult marked as practised**, default the `abacus` part (`offline-sessions/route.ts:29-61` builds abacus/visualization/linear parts; a sheet done on the abacus is abacus practice). The part's `presentation` is its `type`; `evidence.presentation` follows (K2 `masteryModeOf`).
- **The try.** One try per non-excluded cell, through `approveWorksheetTries` → `WORKSHEET_APPROVED` (the machine, CAS; session plan §3.3), exactly one write per Approve. Fields: `tryId` minted server-side; `itemId` = `worksheet:<attachmentId>:<cellId>` (no plan item exists; the normalizer already accepts worksheet rows, practice-kinds §3.2 fixtures); `kind: 'first'`, `round: 0`; `outcome: 'answered' | 'skipped'` (blank or **Can't tell** = `skipped`, `answer: null`, `isCorrect: false`, with the frozen legacy projection K14); `answer` = the accepted or corrected digits as a number; `isCorrect` = server judge `answer === sum(terms)`; `problem: { terms, answer: sum, skillsRequired }`; `skillsExercised`; `responseTimeMs: 0` (neutral weight: `responseTimeWeight` returns 1.0 for `<= 0`, `lib/curriculum/bkt/evidence-quality.ts:36-46`); `hadHelp: false`; `source: 'practice'`; `attachmentId`; `payload: { kind: 'arithmetic' }`; `evidence` stamped by `arithmeticEvidenceOf` (`parts/arithmetic/server.ts:89-96`). The practice-kinds plan's R9 note that worksheet tries "have none" describes the recorder's input, not the stored row: as built, `evidenceOfRow` derives arithmetic evidence from `skillsExercised`, and these rows carry it. This plan says so explicitly and keeps it (D6).
- **Skills.** `analyzeRequiredSkills(terms, sum)` (`utils/problemGenerator.ts:148`), the same mapping live arithmetic uses, on the **effective** terms (model read with corrections folded). A workbook problem with 5 terms maps to the complement/carry skills its running sums need, as a generated 5-term problem would.
- **Recorded vs counted.** A worksheet try is `isCountedTry` (not `practiceOnly`, not `voided`) and has evidence, so it **counts toward readiness and BKT** with weight 1.0 (no timing, no help). **Excluded** (adult chose Can't tell on the terms, or Exclude) → the try is still written, with `source: 'teacher-excluded'`: listed by the report, dropped from every accuracy figure and from BKT (`compute-bkt.ts:127`, `session-report.ts:286-304`). This is the meaning `excluded` already has for live tries; today's converter never applied it.
- **Unapprove** voids the sheet's tries (`WORKSHEET_UNAPPROVED`, append-only) and sets the row back to `needs_check`/`ready`; Approve again appends new tries. Unchanged.
- **`KidFacts`.** Nothing new: arithmetic's `widestAnswerDigits` already reads the practising constraints, not tries. A sheet does not publish a fact.
- **The two sessions already created from scans** keep their tries unchanged (append-only history; §3.6 backfill marks their attachments `approved`). Their rows have `attachmentId`, so a future reader can tell them apart; nothing recomputes them.
- **Ledger** (`attempt.answered`, practice-kinds §3.4): the adapter maps a worksheet try like any arithmetic try; `source: 'teacher-excluded'` maps as it does for live excluded tries.

---

## 5. One feature, not two: what goes away

**The QR grader** (`worksheet_attempts` / `problem_attempts`; 2 rows, both `failed`): deleted. The new flow reads a QR sheet into the student's offline session, which is what the grader tried to do without a student. Its pieces:
- Routes: `app/api/worksheets/upload/route.ts`, `app/api/worksheets/attempts/[attemptId]/route.ts`, `app/api/worksheets/sessions/[sessionId]/route.ts`.
- Pages/components: `app/upload/[sessionId]/camera/page.tsx` (the phone hand-off; its 2 s poll goes with it), `app/worksheets/attempts/[attemptId]/page.tsx`, `components/worksheets/UploadWorksheetModal.tsx` (and its button in `app/create/worksheets/components/ActionsSidebar.tsx`/`PreviewCenter.tsx`).
- Library: `lib/ai/gradeWorksheet.ts`, `lib/grading/processAttempt.ts`, `lib/grading/updateMasteryProfile.ts`, their tests; `AiFeature.WORKSHEET_GRADE`.
- Tables: `worksheet_attempts`, `problem_attempts` dropped (migration in PR 6; the 2 attempt rows and their problem rows go with them; the 2 uploaded images under `data/uploads/worksheets/` are deleted by the same PR's one-off script, owner-run).
- **Kept:** `worksheet_mastery` and `api/worksheets/mastery` (the creator's Mastery-mode panel reads and writes it directly; only the grader's writer `updateMasteryProfile` goes). The QR itself stays on printed sheets and gains `?p=`.

**The current parse pipeline**: `lib/tasks/worksheet-parse.ts`, `worksheet-reparse.ts`, `lib/worksheet-parsing/{parser,prompt-builder,schemas,sse-parser,state-machine,crop-utils,session-converter}.ts` (the converter is replaced by `lib/worksheet-scan/to-tries.ts`), `hooks/useWorksheetParsing.ts`, `usePartialJsonParser.ts`, `contexts/WorksheetParsingContext.tsx`; routes `attachments/[attachmentId]/{parse, parse/task, parse-selected/task, review, review-progress}`; components `components/worksheet-parsing/*` (all 11 incl. the dead `ParsedProblemsList`, `ParsingProgressModal`), `components/practice/{PhotoViewerEditor, ReviewToolbar, ReparseHintsModal, LLMDebugPanel, ParsingProgressOverlay, ParsingProgressPanel, ProgressiveHighlightOverlay}.tsx`; `app/features/worksheet-parsing/*` (rewritten to describe the new flow, PR 5); the e2e `e2e/worksheet-parsing.spec.ts` (10 tests, mocked SSE) replaced by `e2e/worksheet-scan.spec.ts` with a stubbed scan stream. Kept and reused: `CameraModal`, `DocumentAdjuster`, `useDocumentDetection`, `lib/vision/quadDetection.ts`, `usePhotoManagement` (trimmed), `OfflineWorkSection` (rewritten around tiles), `approve`/`unapprove` routes (re-pointed at `effectiveSheet`), the task manager, the allowance.

**Existing rows**: 32 attachments backfilled (§3.6), none deleted; their images stay. `ai_usage` rows keep their old feature names.

---

## 6. The benchmark (PR 0)

Nothing in §3.3 ships on belief. PR 0 builds the harness; every later PR that touches a prompt, a schema, the agreement rule or the layout clean-up attaches its `compare` table.

**Fixtures** (`apps/web/bench/scan/fixtures/<id>/`, gitignored; a committed `fixtures.sample/` holds two synthetic sheets so CI smoke-runs): `page.jpg` (as uploaded), `truth.json`, `meta.json` (`{ source: 'prod' | 'owner' | 'synthetic', kind: 'workbook' | 'abaci', shareId?, page?, cells }`). Ids are opaque; no names anywhere.
- **Prod photos** (32): copied from the cluster to this laptop only, by the owner, with a one-line `kubectl cp` the plan's PR supplies; never into git, never off the laptop except to the proxy as a scan would.
- **Owner photos**: fresh pages from the kids' actual workbook and two abaci.one sheets (one printed before PR 4, one after), shot with the phone through the new camera path, under good and poor light, one deliberately tilted. Aim for 10 workbook, 6 abaci.
- **Synthetic**: Typst renders soroban-style vertical sheets from the generator with a handwriting font for the answers and known truth; 20 sheets across 2-7 terms, 1-4 digits, with and without minus signs; good for layout, count and minus-sign recall, not for real handwriting.

**Ground truth**: `truth.json` = `{ grid: { rows, cols }, cells: [{ cellId, row, col, terms: number[], answer: number | null | 'illegible' }] }`. Labelled once by hand on the laptop; the two approved prod sheets' `approvedResult` seeds 20 cells. `null` is a blank box; `'illegible'` is handwriting a human cannot read, so a flag there is credited.

**Scorer** (`bench/scan/score.ts`, vitest-runnable): per sheet and overall:
- layout: cell **recall/precision** (IoU ≥ 0.5 against truth cells), grid shape match, count error;
- terms: **exact-match rate**, **minus-sign recall** (per negative term), digit edit distance;
- answers: **exact-match rate on non-blank cells**, **blank detection** (precision/recall), **illegible handling** (flag rate on illegible cells);
- the decision: **auto-accept precision** (of cells the rule accepted, the share that match truth: the number that must be high), **auto-accept coverage** (share of cells accepted), **flag precision** (of flagged cells, share actually wrong or illegible);
- **confidence calibration**: Brier score of each read's self-reported confidence against correctness (tells us whether confidence could ever be used; today's 0.7/0.85 thresholds were never checked);
- cost: calls, tokens (from `ai_usage`), wall time per sheet.
Output: a markdown table and `bench/scan/runs/<date>-<label>.json`; `compare a b` prints the deltas.

**Variants** (`bench/scan/run.ts --pipeline <name>`), each calling the production library functions through `@/lib/llm` and the proxy:
| Variant | Calls per 32-cell workbook sheet | Purpose |
|---|---|---|
| `current` | 1 | baseline: today's full-page read on today's model |
| `percell-k1` | ~97 | §3.3 as designed |
| `percell-k4` | ~25 | 4 crops per call, if Apiary caps bursts |
| `answers-only` (abaci sheets) | 64 | the QR path |
| `effort` sweep | same | low/medium/high on the second read |
Per fixture set of ~16 real + 20 synthetic sheets, one full run of all variants is on the order of 6 000 small calls and 40 full-page calls, once, then per change only the variant under test.

**Ship bar** (measured on the real sheets; synthetic reported beside):
- Vision layout: cell recall ≥ 0.98 and count error 0 on ≥ 90 % of sheets; otherwise the layout call does not ship and PR 3 goes through the sidecar-only QR path first.
- Workbook per-cell: **auto-accept precision ≥ 0.99** on answers and ≥ 0.99 on terms, with coverage ≥ 0.85; flagged cells ≤ 15 %. If precision holds but coverage is under 0.7, the rule ships and the review screen carries more cells; if precision is under 0.99, the agreement rule is tightened (three reads, or stricter effort) and re-run before anything ships.
- abaci.one answers: auto-accept precision ≥ 0.99, coverage ≥ 0.9.
- The `current` baseline is reported in the same table so the owner sees what the rebuild buys.

**Owner actions PR 0 needs, plainly:** (1) run the supplied copy command once to bring the 32 prod photos to this laptop; (2) photograph about 16 fresh sheets through the new camera path when PR 2 is on a dev server, or with the phone camera before that; (3) an hour labelling truth with the labelling page PR 0 includes (a local-only page under `/bench/scan/label`, dev server only); (4) approve the proxy spend for the first full run (~6 000 small calls); (5) ask Apiary the burst question (§3.7).

---

## 7. The PR sequence

Each PR: its gate (what must be true to merge), its flag, what it removes. Migrations through `/db-migrate`; numbering from 0153. Flags are `worksheet_scan.*` in the existing feature-flag table, off by default until the PR that flips them.

| PR | Builds | Gate | Flag | Removes |
|---|---|---|---|---|
| **0 Benchmark** | `bench/scan/{fixtures.sample, run.ts, score.ts, label page}`, synthetic sheet generator, the `current` and `percell-k1` runners against existing library code, the prod-photo copy command | `pnpm bench:scan --pipeline current` runs on the sample fixtures in CI; a first real run is reported to the owner with the §6 table | none | nothing |
| **1 Data model** | migration 0153 (§3.6 columns), backfill of 32 rows, null the base64 in 23 task rows, `effectiveSheet()`, `to-tries.ts` (replaces `session-converter.ts`: excluded → `teacher-excluded`, blank → `skipped`, `itemId` by `cellId`), Approve/unapprove re-pointed, one `status`; `worksheet-scan`/`worksheet-rescan` task types registered with the allowance (§3.9) | tsc; unit tests for `effectiveSheet`, `to-tries` (incl. excluded, blank, corrected), the backfill on a fixture DB with the 32 shapes; the existing e2e still green against the old UI (reads the new columns through a shim) | none | `applyCorrections`, `validateParsedProblems`, the 'approved'-by-model writes |
| **2 Auto-scan + surfaced failure** | upload route starts the task (allowance first); scan handler v1 = rectify + today's full-page read mapped into `scan` (so the UI can ship before the per-cell reader); tile states, `failureClass` copy, one cancel path, reconnect on reload, camera multi-shot with Retake, desktop multi-file; corner screen optional | e2e `worksheet-scan.spec.ts` (stubbed scan stream): upload → scanning → ready/needs_check/failed, reload mid-scan, cancel, allowance refusal before upload; axe on the tile and review screen | `worksheet_scan.auto` (upload starts a task) | Parse button, `parse/task` POST (kept GET for a release), `DELETE /parse`, `ParsingProgressOverlay/Panel`, `ProgressiveHighlightOverlay` |
| **3 Per-cell reader** | `lib/worksheet-scan/{layout,cells,prompts}.ts`: vision layout call + geometric snap, masked terms read, answer-box read, agreement rule, per-call timeout/abort, task timeout by cell count, partial failure | **bench bar met** (§6) on real fixtures for the workbook path; unit tests for the agreement rule and snap on recorded reads (no model); `compare` table in the PR | `worksheet_scan.percell` | the full-page content prompt (`prompt-builder.ts`), `WorksheetParsingResultSchema` |
| **4 QR path** | `jsqr` decode, share lookup, `?p=` on printed QRs, Typst layout sidecar on `worksheet_shares.layout` (migration 0154), answers-only read, page chooser | bench bar for abaci sheets; a rendered-page test that the sidecar's boxes land on the printed answer boxes (IoU ≥ 0.9) | `worksheet_scan.qr` | `gradeWorksheet.ts`, `processAttempt.ts`, `updateMasteryProfile.ts`, `api/worksheets/{upload,attempts,sessions}`, `app/upload/[sessionId]/camera`, `app/worksheets/attempts`, `UploadWorksheetModal` |
| **5 Review of disagreements** | the review screen (§2.2 step 5, §2.6): flagged-cells walk, two readings + digit pad, Blank/Can't tell, cell box edit with pointer events, Adjust page, Approve, Approve all clean; `PATCH …/scan/corrections`; features page rewritten | e2e: 3 flagged cells fixed in ≤ 7 taps and approved; a box edit re-reads one cell; unapprove/approve round trip; phone viewport | `worksheet_scan.review` (replaces the three old surfaces when on) | `PhotoViewerEditor`, `ReviewToolbar`, `ReparseHintsModal`, `LLMDebugPanel`, `components/worksheet-parsing/*`, `WorksheetParsingContext`, `useWorksheetParsing`, `review`/`review-progress`/`parse-selected` routes, `e2e/worksheet-parsing.spec.ts` |
| **6 Flip and drop** | flags default on; migration 0155 drops the old attachment columns and `worksheet_attempts`/`problem_attempts`; one-off image cleanup script | a release with all flags on and no error-class spike in the task table; the prod revision check | flags removed | the old columns, two tables, `AiFeature.WORKSHEET_GRADE`, `lib/worksheet-parsing/` |

Order: 0 → 1 → 2 can run while 0's real run is pending; 3 waits for the bench; 4 and 5 are independent after 3; 6 last. PR 3 is the one that moves accuracy and the only one the bench can refuse.

---

## 8. Decisions for the owner

| # | Question | Recommendation |
|---|---|---|
| **Q1** | **Do worksheet tries count toward readiness and BKT**, or are they recorded only (shown in history, no evidence)? | **Count them**, weight 1.0 (D6, §4). A sheet the kid did on the abacus is the same practice the app would have given; neutral timing weight already applies. The alternative (recorded only) makes scanning cosmetic, and the kids do most of their practice on paper. |
| **Q2** | **Delete the QR grader and its two tables**, keeping only the creator's `worksheet_mastery`? | **Yes** (D7, §5). Two uses, both failed; the new flow covers its purpose and attaches results to a student. |
| **Q3** | **Review surface**: the flagged-cells walk only (§2.2 step 5), or also keep a full-sheet editable list for adults who want to check everything? | **Walk only, with tap-any-cell** (§2.6 last bullet). The list is the surface nobody reached; any cell is one tap away on the image. |
| **Q4** | **Model class for the bench and the scan**: `claude-abaci` (today's class) or a class Apiary names for vision bursts? | Bench **both** if a second class exists; ship whichever meets the bar at lower wall time. Ask Apiary with the burst question (§3.7). |
| **Q5** | **Allowance edges from #312**: (a) fix `getEffectiveTierForStudent` to see household plans (also changes session limits); (b) keep UTC month boundary or use the scanner's local midnight. | (a) **Fix it**, in its own small PR, because the same helper decides sessions and the cap should not depend on which parent scans; (b) **keep UTC**, say "resets on the 1st" in the copy; a local boundary needs a stored timezone the app does not have. |
| **Q6** | **Camera: skip the corner screen** (auto-crop, fix later) as this plan says, or keep it mandatory as today? | **Skip it**. The data shows 24 of 32 photos were cropped by hand and it did not help the read; the server rectifies, and Adjust page is there when a crop is wrong. |

Everything else in this plan is a recommendation the owner can take as written; deviations after approval go in an Amendments section below, never silently.

---

## 9. Risks and unknowns

- The vision layout call is still a model drawing boxes; the snap and the count check limit the damage, and the bench bar refuses it if it is not good enough. Fallback inside the plan: classical grid detection with the OpenCV already shipped (ruled lines are strong on workbook pages).
- Burst limits at the proxy (§3.7). Known unknown; asked.
- Per-sheet wall time of 1-2 minutes is longer than today's 47 s average, traded for not reviewing every cell. The tile fills in cell by cell, so it never looks stuck.
- The Typst layout sidecar assumes the generator's grid arithmetic matches the rendered PDF; the PR 4 test renders a page and checks it.
- QR with a logo (error correction H) decodes well on a flat photo; a phone photo at an angle may not. The task also tries the rectified image and the quadrants; a sheet whose QR fails is read as a workbook sheet, which still works, only slower, and the review screen says "no QR found" so the adult knows.
- The two reads must be genuinely independent. Different effort and padding is the cheapest independence; if the bench shows correlated errors, the second read uses a different class (still through the proxy, still no fallback: both reads are part of the design, not a reaction to failure).

## 10. Amendments

None yet.
