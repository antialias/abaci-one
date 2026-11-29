# Worksheet scanning: plan of record (2026-11-29, rev. 2, for owner review)

Companion to the [session architecture plan](../session-architecture/plan-of-record.md) and the [practice kinds plan](../practice-kinds/plan-of-record.md). Those two own the session, the try atom and the kind contract; this document settles how a **photographed worksheet** becomes tries in that session, with the adult doing as little as possible. It replaces the current parse → review → approve pipeline and the separate QR grader. Nothing here is built; the owner chooses first (§8). Rev. 2 takes an independent review's fixes; each is listed in §10.

Paths are under `apps/web/src/` unless noted. Code claims were read at `ca8fd642b` (PR #312 merged). The study behind this plan is summarised in §1; its evidence is the live counts of 2026-11-29 (32 photos, 14 parsed, 2 approved, none since February; 70 % of answers read as blank; the current `claude_code` path has never parsed a sheet in production).

**Owner's framing (2026-11-29):** scanning stays; the kids do worksheets and online practice; sheets may be printed from abaci.one or come from an abacus workbook; the adult never says which.

---

## 0. Decisions in one screen

| # | Decision | Status |
|---|---|---|
| D1 | **One flow for both kinds of sheet.** A QR on the sheet means known problems: only the handwriting is read. No QR means a layout pass, then per-cell reads of terms and answers. The adult is never asked which. | Proposed |
| D2 | **Scan starts on upload.** No Parse tap, no corner screen. One `worksheet-scan` task per photo, started by the upload route. | Proposed |
| D3 | **Arithmetic is the oracle.** Terms are read once, the answer once, each blind to the other; a cell is accepted when `answer === sum(terms)` (workbook) or `answer === known` (QR). Only a mismatch gets a second, structurally different read. Self-reported confidence is recorded, never used to decide. | Proposed (rev. 2) |
| D4 | **Reads are batched a row per call.** Every model call is a `claude` CLI spawn; a 32-cell sheet is ~16 calls, not ~100. | Proposed (rev. 2) |
| D5 | **Layout is classical first.** Row/column ink projections on the rectified page; the model draws the grid only when the count check fails. | Proposed (rev. 2) |
| D6 | **Review is the disagreements only.** Cells the oracle accepted are not shown for review. One Approve; it is the only confirmation. | Proposed |
| D7 | **The model's read is immutable; the adult's corrections are a separate list.** `approved` means one thing: the adult pressed Approve and tries exist. | Proposed |
| D8 | **Worksheet tries are arithmetic tries, counted; blanks are recorded, not counted.** Answered cells carry evidence at weight 1.0; blank and Can't-tell cells are `skipped` with `evidence: null`; an excluded cell is `source: 'teacher-excluded'`. Try timestamp = the offline session's date. | Owner decision §8 Q1 |
| D9 | **The QR grader (`worksheet_attempts`) is deleted**, its two failed rows with it; the worksheet creator's mastery panel keeps its own table. | Owner decision §8 Q2 |
| D10 | **A sheet costs one scan from the allowance, at upload; every re-run is free**, with three full rescans per sheet. | Proposed (settles #312's follow-ups) |
| D11 | **The benchmark is PR 0 and gates every prompt, schema and rule change**; it uses only the family's photos; CI scores recorded reads and never calls the proxy. | Proposed (rev. 2) |
| D12 | **Practice-kinds sign-off is a prerequisite for PR 1.** The converter and the approve route are in that plan's K1a list; `to-tries.ts` lands under `parts/arithmetic/worksheet/`. | Prerequisite (rev. 2) |

---

## 1. Why (the study, in one paragraph)

Today one call reads the whole page at a 1568 px long edge (`lib/llm-image.ts:18`) and must return every problem, every digit, every minus sign and 64-80 bounding boxes in one JSON (`lib/worksheet-parsing/prompt-builder.ts:29-189`). The data says it could not: confidence averaged 0.33, 136 of 194 answers came back `null`, and the adult hand-changed 5 of 11 term lists on the sheets that were approved. Around that call the app asks for a crop screen and a Parse tap per photo, a card per low-confidence cell (three thresholds, 0.7/0.8/0.85), keeps two copies of the result that different routes read and write (`approvedResult` vs `rawParsingResult`; `attachments/[attachmentId]/review/route.ts:91,124`, `approve/route.ts:84`, `lib/tasks/worksheet-reparse.ts:471`), merges re-parses by array index, never shows an error, and lets an excluded problem become a try (`lib/worksheet-parsing/session-converter.ts:118-162` never reads `excluded`). The design below removes the full-page content read, the Parse tap, the corner screen, the second copy, and all three review surfaces.

---

## 2. What the adult does

### 2.1 Before (today)
Open the student's page → Add offline session (date, practice types) → Upload or Take photo → corner screen, Done → tile shows the photo → tap Parse → wait ~50 s → tile turns yellow "N problems" → tap Check → a card per cell under 0.85 (most of them), Approve each, or edit terms in a free-text field → Continue → Close → tap Create Practice Session. Per extra photo: corner screen + Parse again. A wrong read with high confidence is never shown. A failure returns the Parse button with no message.

### 2.2 After: a workbook page, on the phone
1. On the student's page, tap **Add worksheets**. The existing `CameraModal` opens with its live corner detection.
2. Point at the page; tap the shutter. The photo is kept (no corner screen, no Done) and the camera stays open for the next page.
3. Tap **Done** when all pages are shot. Each photo uploads and its scan starts at once. The sheet tiles show "Reading…" with cells filling in as rows are read.
4. When a sheet finishes, its tile says either **"All 32 read · Approve"** or **"29 read · 3 to check"**.
5. Tap a tile with cells to check. The sheet image fills the screen; the flagged cells are outlined; the first is zoomed. Under it: what was read, as big digits ("1 7" over "1 1 + 6"), each line tappable, plus a digit pad. Tap what is right, or type. **Blank**, **Can't tell** and **Remove cell** are three more buttons. Next cell. Three cells is about six taps.
6. Tap **Approve**. The tries are written. The tile turns green: "32 problems · 27 right".

That is: shoot, Done, (fix a few cells), Approve. For a clean sheet: shoot, Done, Approve.

### 2.3 After: an abaci.one sheet, on the phone
Identical. The scan finds the QR, looks up the problems, and reads only the handwriting. The tile reads "All 20 read · Approve" sooner. If the family printed the sheet, the adult sees nothing different except speed. The one visible difference: a flagged cell on an abaci.one sheet never asks about the problem, only about the answer.

### 2.4 After: several sheets in one go
The camera stays open across pages; on desktop the file picker takes many files. Every photo is one tile and one task; they read in parallel (bounded by the proxy, §3.7). Tiles that need no check show one **Approve**; the section header offers **Approve all clean sheets** when two or more are ready. Each sheet is approved on its own (one Approve per sheet is the irreversible step), so a half-checked sheet never blocks a clean one.

### 2.5 After: desktop
**Add worksheets** opens the file picker (multi-select) or accepts a drop. Review is the same screen with the mouse: click a cell, click a reading or type.

### 2.6 Correcting a wrong auto-detect
- **Page corners wrong** (a tilted crop, a cut-off row): the review screen has **Adjust page**, which opens the existing `DocumentAdjuster` on the stored original; Save runs a whole-sheet rescan. The scan itself says "I found 24 cells but the page looks cut off" when the count check or the page edge says so. A sheet has **three free full rescans** (Adjust page, Try again after a failure, "Read again"); after that the buttons say "This sheet has been re-read 3 times · Remove and re-shoot" (D10; §3.8).
- **A cell box wrong** (31 cells on a 32-cell page, a box straddling two columns): there is no box editor in v1. The adult uses **Remove cell** (the cell makes no try), **Can't tell** (recorded, not counted), or **Read again** (whole-sheet rescan, which runs the model layout instead of the classical one when the first pass used it). Box move/resize is deferred (§10 A8).
- **The QR was read but it is the wrong page** (a reprint under the same share id cannot differ: the share config is immutable; a wrong page number can): the review screen shows "abaci.one sheet · page 2 of 3"; tapping it offers the other pages. Choosing one re-reads the answers against that page's problems.
- **A cell the oracle accepted but is wrong** (the kid wrote the sum of terms the model misread): tap any cell on the review screen; it opens like a flagged one. The adult is never required to look, but can.

### 2.7 What a failure looks like
- The scan task fails (proxy refused, timed out, bad image): the tile says **"Couldn't read this sheet"** with the reason in plain words ("The AI service didn't answer in time", "This photo is too blurry to read") and two buttons: **Try again** (free; §3.8) and **Remove**. Never a raw error string; the raw error is in the task row for the admin page.
- Some rows failed and the rest read: the sheet proceeds; the failed cells are flagged "Couldn't read" and the adult types them or marks **Can't tell**.
- The upload itself fails (offline, 413): the photo stays in the camera roll strip with a red mark and **Retry upload**; nothing is dropped silently (today's queue drops the file, `hooks/usePhotoManagement.ts:176-178, :301-305`).
- Reload mid-scan: the tiles reconnect to their tasks and show the current state (the task manager's replay). Nothing is lost; nothing restarts.
- Allowance used up: the **Add worksheets** button itself says "0 of 3 scans left this month · Upgrade"; an upload past the cap is refused before any photo is taken, and the message says so.
- An old tab on the removed flow: `parse/task` answers **410** for one release with "Scanning moved: reload this page", and the client shows that line (§3.9).

---

## 3. Architecture

### 3.1 Capture and storage
- The client keeps `CameraModal` with its corner detection for the live overlay only; it no longer requires the corner screen and no longer uploads a cropped file. It uploads the **original frame** (JPEG 0.95) plus the detected corners if it has them. The file-picker path uploads the file as is.
- The upload route (`api/curriculum/[playerId]/sessions/[sessionId]/attachments`, POST) stores the original under `data/uploads/players/<playerId>/<uuid>.<ext>` as today, writes the `practice_attachments` row, **and starts one `worksheet-scan` task** with `{ attachmentId, playerId }` as its input. No image in `input` (§3.6).
- The scan task's first step rectifies on the server: `sharp` applies EXIF rotation; with corners from the client it applies the perspective warp; without them it detects the page quad itself and warps. **This is new work**: today's quad detection and warp are browser-side OpenCV.js WASM (`lib/vision/perspectiveTransform.ts:54` loads it dynamically in the page), and nothing on the server does either. PR 2 ports the quad detection to run in Node on a downscaled copy (OpenCV WASM in Node, or a plain-JS edge-and-largest-quad detector; the bench decides which is good enough) and does the warp with `sharp`'s affine plus a four-point homography computed in code. Fallback = the whole image. The working image `<uuid>.page.jpg` is written at full resolution; its dimensions are stored on the row (`pageWidth`, `pageHeight`) so cell boxes, stored normalized, are reproducible.
- **Retention**: the original and the working image stay while the attachment exists (as today).

### 3.2 Layout: classical first, model second, QR hints throughout
Both sheet kinds produce the same `SheetLayout`: `{ source: 'projection' | 'model', cols, rows, cells: [{ cellId, row, col, box, ruleY }], warnings: string[] }`, boxes normalized to the working image. `ruleY` is the detected horizontal rule line under the terms (the "answer line") where one exists.

**Classical pass (always first).** On the binarised rectified page: column ink projection finds the column gutters; row projection finds the row gaps; within each cell, the longest horizontal dark run near the bottom is the rule line. Output: a grid with `rows x cols` cells and a `ruleY` per cell. The **count check**: the grid must be regular (gutters evenly spaced within tolerance), every cell must contain ink above the rule, and, on a QR sheet, the count must equal the known problem count for that page. Soroban drill books with a single column of long problems are a `rows x 1` grid.

**Model pass (only when the count check fails).** One structured call on the whole page at 1568 px: `{ cols, rows, cells: [{ row, col, box, ruleY }], pageCutOff: boolean, warnings }`. Nothing else: no digits, no answers. The prompt is given the hints the classical pass produced (its guess of rows and cols, and on a QR sheet the known count). A geometric clean-up snaps cells to the median row/column lines. **Privacy note:** this is the one call that sends the whole page, including the name line a workbook page carries; the per-cell crops do not. The bench reports how often it runs; if it runs on more than 1 sheet in 10, PR 3 improves the classical pass before shipping.

**QR path.** The task decodes the page image with `jsqr` (pure JS, raw RGBA from sharp; full size, then the four quadrants). Today's sheets encode `https://abaci.one/worksheets/shared/<shareId>` (`app/create/worksheets/typstGenerator.ts:556-585`); PR 3 adds `?p=<page>` so a multi-page sheet names its page; a sheet printed before that is matched to a page by its cell count, and the review screen shows the page it chose (§2.6). The share id resolves to the immutable config in `worksheet_shares`, and `generateProblems(config)` with the stored seed reproduces that page's problems (`app/create/worksheets/problemGenerator.ts`). Layout is the same classical pass with the known count as the check; the Typst layout sidecar from rev. 1 is **deferred** and built only if the bench shows abaci.one layout failing the bar (§10 A8).

### 3.3 Per-cell reads: arithmetic is the oracle
Every cell is cut from the working image at native resolution. Two crops per cell:
- **terms crop**: the cell from its top to `ruleY` (the rule line), plus 6 % padding; the answer is simply not in the picture. Where no rule line was found, the lower third of the cell is masked white. Never a guessed `answerBox`: masking a guessed box can white out the last term.
- **answer crop**: the cell from `ruleY` to its bottom, plus 6 % padding above the line so a tall digit that crosses it survives; the terms are not in the picture.

**Reads are batched a row per call** (D4). One call carries a row's terms crops, labelled `c1…cN` in the message, and returns `{ cells: { c1: { terms: number[] }, … } }` (keyed, so a missing key is a failed cell, not a shifted array). A second call carries the row's answer crops and returns `{ cells: { c1: { digits: string | null, isBlank: boolean }, … } }`. On a QR sheet there is no terms call. The answer call is blind to the terms **and, on QR sheets, to the known answer**: the prompt never includes the problem. Otherwise the oracle is circular: a model told the terms "reads" the sum that makes sense.

**Terms shape check** (workbook): first term positive; every term within the sheet's digit bound; term count within the sheet's bound. Both bounds are **derived from the page**: the terms crop height divided by the median line height gives the term count ceiling (a drill-book cell with 12 lines allows 12 terms), and the widest ink run gives the digit bound. A read that fails the shape check is treated as a mismatch.

**The oracle.** `answer === sum(terms)` (workbook) or `answer === known` (QR) → **accepted**, one read each. A blank answer (`isBlank`) → accepted as blank, no second read. A mismatch, an unparseable read or a shape-check failure → **one second read, structurally different** from the first: a single-cell call on the **full cell with the terms visible** (so the model can reconcile the handwriting against the printed problem), with the first reads not shown to it; or, if the bench shows correlated errors between the two crops on the same class, a different model class through the proxy. Second read agrees with the first on the answer and gives a term list whose sum differs from it → **accepted as a wrong answer** (the kid's mistake, which is the point). Second read disagrees → **flagged** with both readings. Second read fails → flagged "Couldn't read".

What this buys: on a sheet where the kid is mostly right, almost every cell is settled by one terms read and one answer read; the model's chance of misreading terms *and* misreading the answer so that they still agree is small, and the bench measures it as P(read2 wrong | read1 wrong) and as precision on the cells the kid actually got wrong (§6).

Confidence fields are kept in the schemas and **recorded** per read for the calibration metric (§6); nothing branches on them. Prompts and schemas live in `lib/worksheet-scan/prompts.ts` and are fixture-tested (§6 gate).

### 3.4 One read, one corrections list, one `approved`
The row (`practice_attachments`, §3.6) carries:
- `scan`: the immutable scan result: `layout`, and per cell `{ cellId, reads: [{ kind: 'terms' | 'answer' | 'full', batch, value, confidence, model, ms }], accepted: { terms?, answer?, blank? } | null, flag: null | 'mismatch' | 'unreadable' | 'cell_failed' }`. Written once by the task when it completes; a re-run writes a new `scan` and the old one is kept in `scanHistory` (capped at 5).
- `corrections`: `[{ cellId, field: 'terms' | 'answer' | 'blank' | 'cant_tell' | 'remove' | 'page', value, by: userId, at }]`, append-only, written by one PATCH route. The effective sheet is `scan` with `corrections` folded over it, computed by one pure function `effectiveSheet(scan, corrections)` used by the review screen, the Approve route and the tests.
- `status`: `'uploaded' | 'scanning' | 'ready' | 'needs_check' | 'approved' | 'failed'`; `approved` is written only by the Approve route (§4, the second write). `needs_check` means at least one flagged cell has no correction; `ready` means none. The old `parsingStatus`/`needsReview`/`approvedResult`/`rawParsingResult`/`reviewProgress`/`llm*` columns are dropped in PR 5 after the backfill (§3.6).

### 3.5 Tasks: retries, timeouts, cancel, reload, errors
- Task types `worksheet-scan` (counted, §3.9) and `worksheet-rescan` (uncounted; same handler). Input `{ attachmentId, playerId, reason?: 'adult' | 'corners' | 'page', forceModelLayout?: boolean }`. The handler reads the image from disk.
- **One task per sheet**, row calls issued through a bounded pool (`LLM_CLAUDE_CODE_MAX_CONCURRENCY`, 4 today; each call is a `claude` CLI spawn, `packages/llm-client/src/providers/claude-code.ts:275-280`). Progress events per row (`row_read { cellIds, accepted | flag }`) drive the tile's fill-in.
- **Per-call timeout 60 s**; a timed-out or `LLMApiError` call is re-issued **once**, same proxy, same model (a retry of the same call, not a fallback; failover between upstreams stays the proxy's). After that the row's cells are `cell_failed` and the sheet continues. **Task timeout**: the type's entry in `taskTimeouts` (`lib/task-manager.ts:67`) is 10 minutes for both scan types; inside that, the handler's own deadline is 60 s + 10 s x rows and aborts the pool when it passes. The 4961 s hang of the old era cannot recur: the task manager's timer fails the task, and the pool is aborted through an `AbortSignal` passed to every call (`claude-code.ts:78` honours `signal`).
- **Cancel**: one path, `task:cancel` through the socket, which the handler sees between rows and the pool's `AbortSignal` sees mid-call. The REST `DELETE /parse` route goes away.
- **Reload**: the client asks `GET …/attachments/[attachmentId]/scan` for the row and, if `status === 'scanning'`, the task id, and subscribes; the task manager replays events. No polling. If the socket gives up reconnecting, the tile shows "Connection lost · Reload" instead of a spinner forever.
- **Errors** are classified in the handler into `failureClass: 'timeout' | 'proxy_refused' | 'bad_image' | 'no_cells' | 'cancelled' | 'orphaned' | 'other'`, stored on the row with the raw message in the task's `error`; the tile copy is keyed on `failureClass` (§2.7). Zombie cleanup sets `orphaned`.
- **Partial failure**: rows that failed twice are flagged, not fatal; the sheet is `needs_check`. A sheet is `failed` only when layout fails or more than half its rows fail.
- No `setTimeout`/`setInterval` waits anywhere in the flow; the two timers above are the task manager's own timeout and the per-call abort.

### 3.6 Storage
`practice_attachments` (migration 0153, through `/db-migrate`): add `status`, `page_width`, `page_height`, `page_filename`, `layout_source`, `scan` (JSON), `scan_history` (JSON), `corrections` (JSON), `failure_class`, `rescan_count`, `approved_at`, `approved_by`. Backfill (PR 1): for the 32 existing rows, `scan` = the old `rawParsingResult` mapped cell-for-cell with `reads: []` and `accepted` from its values (so history renders), `corrections` = the diff of `approvedResult` against it by `problemNumber`, `status` = `approved` where `sessionCreated`, else `needs_check` where a result exists, else `uploaded`. The old columns are read nowhere after PR 4 and dropped in PR 5 (migration 0154, which also drops the grader's two tables, §5).

`background_tasks.input` holds ids only; the 3 MB of base64 in the 23 existing rows is nulled by PR 1's migration (`UPDATE background_tasks SET input = json_remove(input, '$.imageDataUrl') WHERE type IN ('worksheet-parse','worksheet-reparse')`).

### 3.7 Calls per sheet and concurrency
A call is a CLI spawn, so the cost is per call, not per token. With a row per call (rows of 4 on a typical 32-cell page):

| Sheet (32 cells, 8 rows) | Layout | Terms | Answers | Mismatch re-reads (m cells) | Total |
|---|---|---|---|---|---|
| abaci.one, row batches | 0 | 0 | 8 | m | 8 + m |
| abaci.one, answer mosaic (bench variant) | 0 | 0 | 1-2 | m | 1-2 + m |
| workbook, row batches | 0 | 8 | 8 | m | 16 + m |
| workbook, model layout needed | 1 | 8 | 8 | m | 17 + m |
| workbook, one cell per call (comparison only) | 0 | 32 | 32 | m | 64 + m |
| worst case, row batches (every call retried once, every cell mismatched) | 2 | 16 | 16 | 64 | 98 |

A 20-cell abaci.one sheet (5 rows): 5 + m. A kid who got 4 wrong on a 32-cell workbook page: 20 calls; at 4 concurrent and ~5 s per call (a row crop is ~400 KB, a 30-line prompt, a 60-token answer), about **25-30 s**; an abaci.one sheet about 12 s. The proxy's burst allowance for the `claude-abaci` class is unknown; the coordinator is filing that question on llm-routing. If the answer is tight, the mosaic variant (one call per sheet for answers) is the fallback the bench already measures.

### 3.8 Re-runs
`worksheet-rescan` is started by: **Try again** on a failed sheet; **Adjust page** (new corners); **Read again** (forces the model layout when the first pass was classical); a page choice on a QR sheet (answers only). Each writes a new `scan` and keeps the old in `scan_history`; corrections are kept and re-applied by `cellId` where the cell still exists, and listed as "no longer applies" where it does not. Never counted against the allowance (§3.9). **Capped at three full rescans per sheet** (`rescan_count`); a page choice re-reads only answers and does not count. Past the cap the sheet can only be removed and re-shot, which costs one scan, and the copy says so. This is an explicit choice: a free, uncapped full rescan is a free, uncapped proxy spend.

### 3.9 The allowance (builds on PR #312)
- The counted type is `worksheet-scan`, created once per photo by the upload route with the `TaskAllowance` from `lib/tasks/worksheet-parse-allowance.ts` (statuses pending/running/completed; per-player cap, per-scanner cap for non-parents; `background_tasks.player_id`, migration 0152). `worksheet-rescan` is not counted. So **a sheet costs one scan, at upload; retries never cost** (settles #312 follow-up 3).
- The refusal happens **before** the photo is stored: the upload route checks the allowance first and answers 403 `PARSING_LIMIT_REACHED`; the camera disables the shutter when `remaining === 0` (fetched once when the camera opens, not polled). Nothing is written on refusal (settles #312 follow-up 1: today `startWorksheetParsing` writes `parsingError`/`parsedAt` before `createTask`, `lib/tasks/worksheet-parse.ts:104-111`; the new handler writes the row only from inside the task).
- A failed scan does not count (as #312); the free **Try again** is a `worksheet-rescan`.
- **Old tabs**: `POST parse/task` stays for one release and answers `410 { code: 'SCAN_MOVED', message: 'Scanning moved: reload this page' }`; the old client shows `message`. PR 5 removes it.
- Household plans: `getEffectiveTierForStudent` ignores household plans, so a cap can depend on which parent scans (#312 follow-up 2). This plan does not change the helper; §8 Q5 asks the owner.
- Month boundary: UTC midnight (#312 follow-up 4). This plan keeps it and says so in the copy ("resets on the 1st"); §8 Q5.

---

## 4. Practice data: from an approved sheet to tries and evidence

Read against the practice-kinds plan (§1.3 kind contract, §3.1 storage, R9/R16/A8) and the session architecture plan (§2 try record, §3.3 writers). **Prerequisite (D12):** the practice-kinds session owns `session-converter.ts` and `approve/route.ts` (its K1a list) and moves the converter under `parts/arithmetic/worksheet/`; this plan's `to-tries.ts` lands there, and PR 1 does not start until that session has agreed the five points marked **[PK]** below.

- **Session and part.** A sheet belongs to the offline session the adult created (date + practice types), as today (`practice_attachments.session_id`). Today the approve route hardcodes `partNumber: 1` (`approve/route.ts:96-99`), which is whatever part the offline-session route built first (`offline-sessions/route.ts:29-61`: abacus, then visualization, then linear). Rev. 2 restricts the target: tries go to the session's **abacus part if it exists, else its visualization part**; a session with only a linear part refuses Approve with "This session has no abacus or visualization practice to attach the sheet to", because a worksheet is not linear practice. The part's `presentation` is its `type`; `evidence.presentation` follows (K2 `masteryModeOf`).
- **The try.** One try per non-removed cell, through `approveWorksheetTries` → `WORKSHEET_APPROVED` (the machine, CAS; session plan §3.3), one write per Approve. Fields: `tryId` minted server-side; `itemId` = `worksheet:<attachmentId>:<cellId>`; **`kind: 'first'` stamped explicitly**, `round: 0`; `timestamp` = **the offline session's date** (`offline-sessions/route.ts:195-196` stores it as `createdAt`/`completedAt`), **not the approval time** (today `approve/route.ts:124` stamps `now`, so a stack of old sheets approved in one sitting would reset staleness and reorder the BKT walk, `compute-bkt.ts:96-102, 177-183`); `answer` = the accepted or corrected digits as a number; `isCorrect` = server judge `answer === sum(terms)`; `problem: { terms, answer: sum, skillsRequired }`; `skillsExercised`; `responseTimeMs: 0` (neutral weight: `responseTimeWeight` returns 1.0 for `<= 0`, `lib/curriculum/bkt/evidence-quality.ts:36-46`); `hadHelp: false`; `source: 'practice'`; `attachmentId`; `payload: { kind: 'arithmetic' }`; `evidence` stamped by `arithmeticEvidenceOf` (`parts/arithmetic/server.ts:89-96`). **[PK 1]** The practice-kinds plan's R9 says worksheet tries have no evidence; the code (`evidenceOfRow`) derives arithmetic evidence from `skillsExercised`. This plan asks that session to settle it as: **answered worksheet cells carry evidence** (D8).
- **Blanks are not wrong evidence.** **[PK 2]** A blank or Can't-tell cell is `outcome: 'skipped'`, `answer: null`, `isCorrect: false`, `evidence: null`: recorded, **not counted** (A8 semantics). Under Phase 1w as built, a `skipped` first try with `isCorrect: false` and `hadHelp: false` would weigh 1.0 as a wrong answer (`lib/curriculum/try-weight.ts:72-82`, `compute-bkt.ts:210-217`); `evidence: null` is what keeps it out, and the frozen K14 projection must say so for this row shape: `hadHelp` stays `false` (a blank is not help; the old projection's `hadHelp: true` for skips contradicts the row) and the weighting path treats `evidence === null` as no evidence before it looks at `isCorrect`. **Test:** a sheet with 3 blanks and 2 wrong answers contributes exactly 2 wrong observations to BKT and 0 from the blanks.
- **Re-approve.** **[PK 3]** Unapprove voids the sheet's tries (`WORKSHEET_UNAPPROVED`, append-only) and sets the row back to `needs_check`/`ready`; Approve again appends new tries with the same `itemId`s and the **same session-date timestamp**. The normalizer re-labels a second `first` on an item as `do_over` (`session-plan-normalize.ts:323-325`); it must not do that when the earlier try is voided. **Test:** approve, unapprove, correct one cell, approve again → the live tries are `kind: 'first'`, weight 1.0, timestamp = session date, and BKT sees each cell once.
- **Two writes, by design.** The tries are one CAS write to the session plan; `practice_attachments.status = 'approved'` is a **second, idempotent write** after it (`approve/route.ts:139-147` today). If the second fails, the next Approve finds the tries present (same `itemId`s, not voided) and only repairs the row; it never appends a second set.
- **Skills.** `analyzeRequiredSkills(terms, sum)` (`utils/problemGenerator.ts:148`), the same mapping live arithmetic uses, on the **effective** terms. A 12-term drill-book problem maps to the complement/carry skills its running sums need, as a generated problem would. **[PK 4]** the session confirms this mapping is the one they want for long workbook problems.
- **Recorded vs counted.** An answered worksheet try is `isCountedTry` (not `practiceOnly`, not `voided`) and has evidence, so it **counts toward readiness and BKT** with weight 1.0. **Removed** (Remove cell) makes no try at all. **Can't tell** on the terms (workbook) → the try is written with `source: 'teacher-excluded'`: listed by the report, dropped from every accuracy figure and from BKT (`compute-bkt.ts:127`, `session-report.ts:286-304`). This is the meaning `excluded` already has for live tries; today's converter never applied it. **[PK 5]** the session confirms `teacher-excluded` is the right source for an adult's "can't read this" (vs a new source).
- **`KidFacts`.** Nothing new: arithmetic's `widestAnswerDigits` already reads the practising constraints, not tries. A sheet does not publish a fact.
- **The two sessions already created from scans** keep their tries unchanged (append-only history; §3.6 backfill marks their attachments `approved`). Their rows carry `attachmentId` and approval-time timestamps; nothing recomputes them.
- **Ledger** (`attempt.answered`, practice-kinds §3.4): the adapter maps a worksheet try like any arithmetic try; `skipped` with `evidence: null` and `teacher-excluded` map as they do for live tries.

---

## 5. One feature, not two: what goes away

**The QR grader** (`worksheet_attempts` / `problem_attempts`; 2 rows, both `failed`): deleted. The new flow reads a QR sheet into the student's offline session, which is what the grader tried to do without a student. Its pieces:
- Routes: `app/api/worksheets/upload/route.ts`, `app/api/worksheets/attempts/[attemptId]/route.ts`, `app/api/worksheets/sessions/[sessionId]/route.ts`.
- Pages/components: `app/upload/[sessionId]/camera/page.tsx` (the phone hand-off; its 2 s poll goes with it), `app/worksheets/attempts/[attemptId]/page.tsx`, `components/worksheets/UploadWorksheetModal.tsx` (and its button in `app/create/worksheets/components/ActionsSidebar.tsx`/`PreviewCenter.tsx`).
- Library: `lib/ai/gradeWorksheet.ts`, `lib/grading/processAttempt.ts`, `lib/grading/updateMasteryProfile.ts`, their tests; `AiFeature.WORKSHEET_GRADE`.
- Tables: `worksheet_attempts`, `problem_attempts` dropped (migration 0154 in PR 5; the 2 attempt rows and their problem rows go with them; the 2 uploaded images under `data/uploads/worksheets/` are deleted by the same PR's one-off script, owner-run).
- **Kept:** `worksheet_mastery` and `api/worksheets/mastery` (the creator's Mastery-mode panel reads and writes it directly; only the grader's writer `updateMasteryProfile` goes). The QR itself stays on printed sheets and gains `?p=`.

**The current parse pipeline**: `lib/tasks/worksheet-parse.ts`, `worksheet-reparse.ts`, `lib/worksheet-parsing/{parser,prompt-builder,schemas,sse-parser,state-machine,crop-utils,session-converter}.ts` (the converter is replaced by `parts/arithmetic/worksheet/to-tries.ts`, D12), `hooks/useWorksheetParsing.ts`, `usePartialJsonParser.ts`, `contexts/WorksheetParsingContext.tsx`; routes `attachments/[attachmentId]/{parse, parse/task, parse-selected/task, review, review-progress}`; components `components/worksheet-parsing/*` (all 11 incl. the dead `ParsedProblemsList`, `ParsingProgressModal`), `components/practice/{PhotoViewerEditor, ReviewToolbar, ReparseHintsModal, LLMDebugPanel, ParsingProgressOverlay, ParsingProgressPanel, ProgressiveHighlightOverlay, DocumentAdjustmentModal}.tsx`; `app/features/worksheet-parsing/*` (rewritten to describe the new flow, PR 4); the e2e `e2e/worksheet-parsing.spec.ts` (10 tests, mocked SSE) replaced by `e2e/worksheet-scan.spec.ts` with a stubbed scan stream. Kept and reused: `CameraModal`, `DocumentAdjuster` (from the review screen's Adjust page), `useDocumentDetection`, `lib/vision/quadDetection.ts` (browser overlay; its server port is new), `usePhotoManagement` (trimmed), `OfflineWorkSection` (rewritten around tiles), `approve`/`unapprove` routes (re-pointed at `effectiveSheet`), the task manager, the allowance.

**Existing rows**: 32 attachments backfilled (§3.6), none deleted; their images stay. `ai_usage` rows keep their old feature names.

---

## 6. The benchmark (PR 0)

Nothing in §3.2-3.3 ships on belief. PR 0 builds the harness; every later PR that touches a prompt, a schema, the oracle, the layout pass or the batching attaches its `compare` table.

**Whose photos.** A count on prod shows only **5 of the 32 photos are definitely the owner's family's**; 27 are of 7 kids not linked to the owner's account, from 6 other uploaders (possibly test accounts; unknown). The bench uses **the family's 5** plus about **20 fresh photos the owner takes** (a mix: roughly 12 workbook pages and 8 abaci.one sheets, under good and poor light, one tilted). The other 27 are used **only if the owner confirms they are the family's** (§8 Q6); until then they are not copied to the laptop.

**Fixtures** live in `apps/web/bench/scan/fixtures/<id>/` (gitignored): `page.jpg` (as uploaded), `truth.json` (labelled sheets only), `meta.json` (`{ source: 'prod' | 'owner', kind: 'workbook' | 'abaci', shareId?, page?, labelled: boolean, holdout: boolean }`). Ids are opaque; no names anywhere. **Retention:** the folder stays on this laptop for as long as the feature is being tuned, is never synced or committed (`.gitignore` + a `README` in the folder saying so), and the owner can delete it at any time; the plan asks the owner to delete it once PR 5 has shipped and a release has gone by. A committed `fixtures.sample/` holds **recorded reads** (JSON from real runs, with the crops replaced by their hashes and no page image) so CI can score the scorer.

**Ground truth** is labelled **by hand only**, on the laptop, through a local labelling page (`/bench/scan/label`, dev server only): `truth.json` = `{ grid: { rows, cols }, cells: [{ cellId, row, col, terms?: number[], answer: number | null | 'illegible' }] }`. `null` is a blank box; `'illegible'` is handwriting a human cannot read, so a flag there is credited. **Never seeded from `approvedResult`** (those were corrected by an adult against a wrong read; they are not truth). On abaci.one sheets the terms come from the seed, so only the answers are labelled.

**How much labelling.** About **20 real sheets fully labelled**, ~600 cells: the "rule of three" for a 0.99 bar is that zero errors in ~300 accepted cells bounds the error rate at ~1 %, and the bench needs that twice (tuning and hold-out). **One third of the labelled sheets (about 7) are held out** and never looked at while tuning prompts or rules; the ship bar is read on the hold-out. The remaining ~5 sheets (and the 27 if confirmed) stay unlabelled and are used for cost and latency only. **Honest time:** a workbook page is terms + answer per cell, about 8 minutes a page; an abaci.one page is answers only, about 3 minutes; 12 workbook + 8 abaci is **about two hours of labelling**, in sittings, plus about 20 minutes to photograph the sheets. The labelling page shows each cell zoomed with a digit pad so it is taps, not typing.

**Scorer** (`bench/scan/score.ts`, vitest-runnable on recorded reads): per sheet and overall:
- layout: cell **recall/precision** (IoU ≥ 0.5 against truth cells), grid shape match, count error, and the share of sheets that needed the model layout;
- terms: **exact-match rate**, **minus-sign recall** (per negative term), digit edit distance;
- answers: **exact-match rate on non-blank cells**, **blank detection** (precision/recall), **illegible handling** (flag rate on illegible cells);
- the oracle: **auto-accept precision** (of cells accepted, the share that match truth: the number that must be high), **auto-accept coverage**, **flag precision**; **auto-accept precision stratified on truth-wrong cells** (the cells the kid actually got wrong: the oracle's blind spot is a misread that happens to equal a misread sum); **P(read2 wrong | read1 wrong)** (how independent the second read really is);
- **confidence calibration**: Brier score of each read's self-reported confidence against correctness;
- cost: calls, tokens (from `ai_usage`), wall time per sheet, calls per cell.
Output: a markdown table and `bench/scan/runs/<date>-<label>.json`; `compare a b` prints the deltas, with the hold-out column separate.

**How it runs.** A live run is a **task-manager task** (`bench-scan`, admin-only, dev server) that runs the variants **one after another**, so the proxy sees one sheet's burst at a time, started off-hours by the owner from the local admin page; its reads are recorded to `bench/scan/runs/` so the scorer can be re-run without the proxy. **CI runs the scorer on recorded reads only**; the PR 0 gate (and every later gate) never calls the proxy from CI.

**Variants** (`--pipeline <name>`), each calling the production library functions through `@/lib/llm` and the proxy:
| Variant | Calls per 32-cell workbook sheet (m mismatches) | Purpose |
|---|---|---|
| `current` | 1 | baseline: today's full-page read on today's model |
| `rows` | 16 + m | §3.3 as designed (default) |
| `mosaic` | 8 terms + 1-2 answers + m | all answer boxes tiled in one image |
| `cells` | 64 + m | one cell per call, the comparison |
| `layout-model-always` | +1 | how much the model layout adds or costs |
| `second-read-class` | same | the second read on another proxy class, if one exists |
Per labelled set of ~20 real sheets, one full run of all variants is on the order of 2 000 calls, once; after that only the variant under test.

**Ship bar** (read on the hold-out sheets):
- Layout: cell recall ≥ 0.98 and count error 0 on ≥ 90 % of sheets, with the model layout needed on ≤ 10 %; otherwise PR 3 improves the classical pass or builds the Typst sidecar for abaci.one sheets before shipping.
- Workbook: **auto-accept precision ≥ 0.99** overall **and ≥ 0.97 on truth-wrong cells**, coverage ≥ 0.85, flagged cells ≤ 15 %. If precision holds but coverage is under 0.7, the rule ships and the review screen carries more cells; if precision is under the bar, the second read is made stronger (another class, or a third read on mismatch) and re-run before anything ships.
- abaci.one: auto-accept precision ≥ 0.99, coverage ≥ 0.9.
- The `current` baseline is in the same table so the owner sees what the rebuild buys.

**What the owner does for PR 0, in plain words:**
1. Run one command (supplied in the PR) that copies your family's 5 existing photos from the server to this laptop. About a minute.
2. Photograph about 20 sheets the kids have done, with the phone, through the app once PR 2 is on a dev server, or just with the phone camera before that: roughly 12 workbook pages and 8 abaci.one sheets, some in poor light, one at an angle. About 20 minutes.
3. On the laptop, open the labelling page and type what each sheet really says. About two hours in total, in as many sittings as you like.
4. Say yes to the first full benchmark run (about 2 000 small AI calls, run overnight). One line.
5. Tell us whether the other 27 photos on the server are your family's. If not, they stay where they are and are never used.

---

## 7. The PR sequence

Each PR: its gate (what must be true to merge), its flag, what it removes. Migrations through `/db-migrate`; numbering from 0153. Flags are `worksheet_scan.*` in the existing feature-flag table, off by default until the PR that flips them.

| PR | Builds | Gate | Flag | Removes |
|---|---|---|---|---|
| **0 Benchmark** | `bench/scan/{run.ts, score.ts, fixtures.sample (recorded reads), label page}`, the `bench-scan` task, the `current` and `rows` runners against library code, the family-photo copy command | CI scores `fixtures.sample` (recorded reads, no proxy); a first live run reported to the owner with the §6 table | none | nothing |
| **1 Data model** (after practice-kinds sign-off, D12) | migration 0153 (§3.6 columns), backfill of 32 rows, null the base64 in 23 task rows, `effectiveSheet()`, `parts/arithmetic/worksheet/to-tries.ts` (replaces `session-converter.ts`: removed → no try, blank/can't tell → `skipped` + `evidence: null`, can't-tell terms → `teacher-excluded`, `itemId` by `cellId`, `kind: 'first'` explicit, timestamp = session date), Approve/unapprove re-pointed and target part restricted, one `status`; `worksheet-scan`/`worksheet-rescan` task types registered with the allowance (§3.9) | tsc; unit tests for `effectiveSheet`, `to-tries` (removed, blank, excluded, corrected), the blank-weight test and the re-approve test (§4), the backfill on a fixture DB with the 32 shapes; the existing e2e still green against the old UI (reads the new columns through a shim) | none | `applyCorrections`, `validateParsedProblems`, the 'approved'-by-model writes |
| **2 Auto-scan + surfaced failure** | upload route starts the task (allowance first); server rectification (§3.1, new work); scan handler v1 = rectify + today's full-page read mapped into `scan` (so the UI can ship before the per-cell reader); tile states, `failureClass` copy, one cancel path, reconnect on reload, camera multi-shot without the corner screen, desktop multi-file; `410` on `parse/task` | e2e `worksheet-scan.spec.ts` (stubbed scan stream): upload → scanning → ready/needs_check/failed, reload mid-scan, cancel, allowance refusal before upload; a rectification test on 3 fixture photos; axe on the tile and review screen | `worksheet_scan.auto` | Parse button, `DELETE /parse`, `ParsingProgressOverlay/Panel`, `ProgressiveHighlightOverlay`, `DocumentAdjustmentModal` from the upload path |
| **3 Reader + QR** | `lib/worksheet-scan/{layout,cells,prompts,qr}.ts`: classical layout + count check + model fallback with hints, rule-line masks, row-batched terms and answer reads, the oracle and the second read, per-call timeout/abort, partial failure; `jsqr` decode, share lookup, `?p=` on printed QRs, answers-only path, page chooser data | **bench bar met** (§6) on the hold-out for both sheet kinds; unit tests for the oracle, the shape check and the projection layout on recorded reads and fixture pages (no model); `compare` table in the PR | `worksheet_scan.reader` | the full-page content prompt (`prompt-builder.ts`), `WorksheetParsingResultSchema`; `gradeWorksheet.ts`, `processAttempt.ts`, `updateMasteryProfile.ts`, `api/worksheets/{upload,attempts,sessions}`, `app/upload/[sessionId]/camera`, `app/worksheets/attempts`, `UploadWorksheetModal` |
| **4 Review of disagreements** | the review screen (§2.2 step 5, §2.6): flagged-cells walk, readings + digit pad, Blank/Can't tell/Remove cell, Adjust page, Read again (capped), page chooser, Approve, Approve all clean; `PATCH …/scan/corrections`; features page rewritten | e2e: 3 flagged cells fixed in ≤ 7 taps and approved; unapprove/approve round trip; rescan cap; phone viewport | `worksheet_scan.review` (replaces the three old surfaces when on) | `PhotoViewerEditor`, `ReviewToolbar`, `ReparseHintsModal`, `LLMDebugPanel`, `components/worksheet-parsing/*`, `WorksheetParsingContext`, `useWorksheetParsing`, `review`/`review-progress`/`parse-selected` routes, `e2e/worksheet-parsing.spec.ts` |
| **5 Flip and drop** | flags default on; migration 0154 drops the old attachment columns and `worksheet_attempts`/`problem_attempts`; one-off image cleanup script; `parse/task` 410 removed | a release with all flags on and no error-class spike in the task table; the prod revision check | flags removed | the old columns, two tables, `AiFeature.WORKSHEET_GRADE`, `lib/worksheet-parsing/`, `parse/task` |

Order: 0 first; 1 waits on the practice-kinds sign-off; 2 can run beside 1 (it touches no try); 3 waits for the bench; 4 after 3; 5 last. PR 3 is the one that moves accuracy and the only one the bench can refuse.

---

## 8. Decisions for the owner

| # | Question | Recommendation |
|---|---|---|
| **Q1** | **Do answered worksheet cells count toward readiness and BKT**, or are they recorded only? (Blanks are recorded only either way, §4.) | **Count them**, weight 1.0 (D8). A sheet the kid did on the abacus is the same practice the app would have given; neutral timing weight already applies. The alternative makes scanning cosmetic, and the kids do most of their practice on paper. |
| **Q2** | **Delete the QR grader and its two tables**, keeping only the creator's `worksheet_mastery`? | **Yes** (D9, §5). Two uses, both failed; the new flow covers its purpose and attaches results to a student. |
| **Q3** | **Review surface**: the flagged-cells walk only, or also a full-sheet editable list for adults who want to check everything? | **Walk only, with tap-any-cell** (§2.6 last bullet). The list is the surface nobody reached; any cell is one tap away on the image. |
| **Q4** | **Model class for the bench and the scan**: `claude-abaci` (today's class) or a class the proxy names for vision bursts, and a second class for the second read? | Bench **both** if a second class exists; ship whichever meets the bar at lower wall time. The burst question is being filed on llm-routing by the coordinator. |
| **Q5** | **Allowance edges from #312**: (a) fix `getEffectiveTierForStudent` to see household plans (also changes session limits); (b) keep UTC month boundary or use the scanner's local midnight. | (a) **Fix it**, in its own small PR, because the same helper decides sessions and the cap should not depend on which parent scans; (b) **keep UTC**, say "resets on the 1st" in the copy; a local boundary needs a stored timezone the app does not have. |
| **Q6** | **The other 27 photos on the server**: are they your family's (test accounts you made), or someone else's? | If yours, they join the bench unlabelled for cost and latency; if not, or unsure, they are never copied and never used. |

Everything else in this plan is a recommendation the owner can take as written; deviations after approval go in §10, never silently.

---

## 9. Risks and unknowns

- The classical layout pass assumes ruled or evenly spaced cells; a workbook with irregular boxes falls to the model layout, whose rate the bench reports. If more than 1 sheet in 10 needs the model, the classical pass gets more work before PR 3 ships.
- Server-side rectification is new code on a path that today runs only in the browser (§3.1). PR 2's gate includes a rectification test on fixture photos; the fallback is the uncropped image, which the per-cell reads tolerate better than the old full-page read did.
- The oracle's blind spot is a wrong kid answer that equals a misread sum (or a misread answer that equals the true sum). The second read on the full cell is structurally different and the bench measures P(read2 wrong | read1 wrong) and precision on truth-wrong cells; if those fail the bar, the second read moves to another class.
- Burst limits at the proxy (§3.7). Known unknown; being filed on llm-routing; the mosaic variant is the fallback.
- The model layout sends the whole page, name line included (§3.2). It runs only on count-check failure; the bench reports how often.
- QR with a logo (error correction H) decodes well on a flat photo; a phone photo at an angle may not. The task tries the rectified image and the quadrants; a sheet whose QR fails is read as a workbook sheet, which still works, only slower, and the review screen says "no QR found" so the adult knows.
- Twenty labelled sheets is the smallest set that can show 0.99; a bar read on 7 hold-out sheets is a bar with wide error bars. The plan says so and keeps labelling open: every fresh sheet the owner labels after shipping joins the set.

## 10. Amendments

Rev. 2 (2026-11-29), from an independent frontier review of rev. 1 (commit `faeb8e38d`):

- **A1 Blanks are not wrong evidence.** Blank and Can't-tell cells are `skipped` with `evidence: null` (recorded, not counted); `hadHelp` stays `false`; the K14 projection and Phase 1w weighting must honour `evidence: null` before `isCorrect`; test added to PR 1 (§4, D8).
- **A2 Try timestamp = the offline session's date**, not approval time; re-approve keeps it; test added (§4).
- **A3 Arithmetic is the oracle.** The two-read agreement rule of rev. 1 is gone. Terms once, answer once, blind to each other and (QR) to the known answer; accept on `answer === sum(terms)`/`known`; only a mismatch gets a second, structurally different read (full cell with terms visible, or another class). Bench adds P(read2 wrong | read1 wrong) and precision on truth-wrong cells (§3.3, §6, D3).
- **A4 Rows per call by default.** Every call is a CLI spawn; a row's crops go in one labelled call with a keyed array out; the answer-box mosaic is a bench variant; one-cell-per-call is the comparison only. §3.7 and the bench's call counts recomputed. The bench runs as a task-manager task, variants one after another, off-hours (D4, §3.7, §6).
- **A5 Classical layout first.** Ink projections on the rectified page; the model layout only when the count check fails, with hints. Server-side rectification named as new work (today's is browser WASM). Term-count and digit bounds derived from the page, not "2-7". Masks are cut at the detected rule line, not a guessed answer box (D5, §3.1, §3.2, §3.3).
- **A6 Benchmark on the family's data only, with less owner work.** Only the 5 confirmed family photos plus ~20 fresh owner photos; the other 27 only if the owner confirms them (Q6). ~20 sheets labelled fully (~600 cells), one third held out; truth never seeded from `approvedResult`; abaci.one sheets label answers only; the 20 synthetic Typst sheets dropped from PR 0; labelling time stated (about two hours) (§6, D11).
- **A7 CI scores recorded reads only**; no gate calls the proxy (§6, PR 0).
- **A8 Removed or deferred for v1:** the auto-shutter (tap shutter in `CameraModal`, no corner screen, multi-file picker); cell-box move/resize (Remove cell, Can't tell and whole-sheet rescan instead); the Typst layout sidecar and its migration (vision/classical layout with QR hints; sidecar only if the bench says abaci.one layout fails). `?p=` kept. PR 4 (QR) folded into PR 3; the review PR trimmed; five PRs in all (§2, §3.2, §7).
- **A9 §4 accuracy.** `practice_attachments` is a second, idempotent write after the CAS, not the same write; `kind: 'first'` stamped explicitly with a re-approve test against the normalizer's `do_over` re-labelling; the target part restricted to abacus/visualization and the hardcoded `partNumber: 1` named (§4).
- **A10 Practice-kinds sign-off is a prerequisite for PR 1**; `to-tries.ts` lands under `parts/arithmetic/worksheet/`; the five points that session must agree are marked **[PK]** in §4 (D12).
- **A11 Smaller items.** Adjust page / Read again / Try again capped at three full rescans per sheet (§3.8); `parse/task` answers 410 with copy for one release (§3.9); the model layout's whole-page privacy exposure named (§3.2); laptop fixture-folder retention stated (§6).
- **A12 Owner actions** rewritten in plain words with time estimates; "ask Apiary" removed (the coordinator files the burst question on llm-routing) (§6, §3.7, Q4).
