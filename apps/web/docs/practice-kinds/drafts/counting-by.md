# Counting by (kind `counting_by`, presentation `chain`): specified to build

> **Superseded in part by A39 (2026-12-02, `plan-of-record.md`).** A stretch is now a trail of hops that takes digits from the start; a number on the trail before its end is a check-in on the way, not a try; a wrong try is held with the right number's picture until a tick. CB5's timer and CB8's screens are gone, the ladder has nine levels from "By 2s and 5s" (CB4's table is one place off), and the grown-up's line (C93–C98) replaces the kid's words. The rest stands.

Draft, 2026-11-29. Written against the code at `docs/new-kinds-spec` (K9 Friends and K10 Listening as built, A35/A37). Numbered so a builder and a reviewer can cite it: **CB1** … **CB12**, copy rows **C63–C84**, acceptance **T1–T13**. Where this and `plan-of-record.md` disagree on the kit (the contract, the ladder, the recorder), the plan of record wins; where they disagree on this kind, this file does, until it is folded in as an amendment.

**The owner's words.** "Adding numbers counting by ones, twos, threes, etc… with check ins to see if the kid is on track or if they made a mistake." On when a check-in happens: "Check after target is passed and also the system keeps a check in timer." On the problems: "we make the problems according to their skill and accuracy levels like we do with other problem types." The working name is **Counting by**; the tile's name is the owner's to choose (CB12 Q1).

**What the research changed (`drafts/research-curriculum-order.md`, "Repeated-addition drills").** Adding one number over and over is not an established soroban drill: no source has it, nor skip-counting tied to the times table. It is still what the owner asked for, and it is built as asked (CB1–CB5). The established drill of this shape is the **running sum** 1 + 2 + 3 + … with the child reading the board at every tenth number (10 → 55, 20 → 210, 30 → 465, …, 100 → 5050), then subtracting 1, 2, 3 … back to zero; one school teaches 1–20 (210) first and names about 1 min 30 s for 1–100 once fluent. It is one chain with check-ins at known values, so it is **the upper half of this kind's ladder** (CB4 levels 7–10), and counting back down (levels 5–6, 8, 10) mirrors the schools' subtract-back step. The Kojima drill (123,456,789 nine times = 1,111,111,101; 789/456/123 on three rods) needs ten rods and is **out of scope** for this kind on a four-rod abacus; it is named here so nobody looks for it. Counting by 3 is the times-3 table in another dress: every item here can name its step and its number of additions (CB1 `CountingItem.count`, CB7 `ItemFacts`), so the multiplication kind (`drafts/multiply-divide.md`) and this one can later be told apart or tied together in the report; the tie is not designed here.

---

## CB0. Decisions in one screen

1. **One item is one stretch**: from a known value, keep adding the chain's numbers until the cue, then type what the abacus shows. The cue is a value to pass ("until you pass 20") for a same-step chain, or a count ("add up to 10") for the running sum. One check-in per stretch; the stretch's check-in is the item's one first try.
2. **The chain is a pure function of the part's content.** Every expected value, every "is this value on the chain", every slip diagnosis is computed from `content` alone (CB2), so the server's `judge(content, itemId, answer)` needs no state and the browser's optimistic check is the same function.
3. **A wrong check-in shows the right value and the chain carries on from it.** The kid sets the right value on the abacus and the next stretch starts there, so one slip does not spoil the rest. The slip is named: too many additions, too few, or a bead astray (CB3).
4. **The check-in timer is the browser's, and what it catches rides on the stretch's try.** When a stretch runs past its budget the screen asks "Where are you now?"; the value typed is checked against the chain at once (display), remembered, and sent with the stretch's check-in in `payload.timed`, where the **server re-judges every one** from the content and stores its own verdict beside the value. No new try, no new wire shape, no server-side timer (CB5).
5. **Recorded, not counted** (`evidenceOf` null), as every kind since K7. Its own ladder on the shared rule. A stretch counts as a clean first try on the ladder only when its check-in was right **and** no timed check-in in it was off the chain (CB4; the kind's own history reads the payload).
6. **Problems from the kid's skills**: candidate chains are simulated addition by addition with `analyzeStepSkillsMemoized`; a chain is allowed when every addition uses only skills the kid practises (plus direct addition/subtraction), and among allowed chains the one with the most additions that exercise a **weak** skill wins (CB6). One new fact, `KidFacts.weakSkillIds`, published by arithmetic.
7. **Column limit**: every value on every chain stays under `10^rods`, where `rods` is the one shared "rods this kid may use" helper that `drafts/number-size.md` names (this spec defines none of its own). With four rods (9,999) no chain on this ladder is ever cut (the widest value is 5,050); the limit is a guard, not a lever (CB6.4).
8. Flag `practice_kinds.counting_by`, default off; family `abacus`; `needsPhysicalAbacus` true; `autoPause` false (its tries stay out of the pace, as Friends' do); two PRs, server first (CB9, CB10).

---

## CB1. Content, items, state

> **Amended 2026-11-30 (review): a part is one or more runs.** A run is one chain from its own start; the part holds its runs in the order the kid counts them, and each item names its run. An item's `from` is the previous item's `count` in the same run, and 0 for a run's first item. A run's first item is where the kid sets the run's start, so the "set the start" screen can come more than once in a part. `isPlayable` also checks that every item's run is one of the part's, the runs come in order, and none is empty. The chain functions below take the item's run in place of the content, and each stored try's payload item carries its run's index, start, shape and direction, so a stored try reads without the part. Where the block below still shows `chain`, `direction`, `start` and `skills` on the content, these types replace it:
>
> ```ts
> export interface CountingRun { chain: ChainShape; direction: Direction; start: number; skills: string[] }
> export interface CountingItem { itemId: string; run: number; count: number; from: number; cue: Cue }
> export interface CountingContent { level: number; runs: CountingRun[]; secondsPerAddition: number; relaxed?: boolean; items: CountingItem[] }
> ```

```ts
// parts/counting-by/content.ts — pure, client-safe
export const COUNTING_KIND = 'counting_by'
export const COUNTING_PRESENTATION = 'chain'

/** How the numbers added run: the same one every time, or 1, 2, 3, … */
export type ChainShape =
  | { shape: 'same'; step: number }          // step ≥ 1; the sign is `direction`
  | { shape: 'running' }                     // the n-th number added is n

export type Direction = 'up' | 'down'

/** The kid's cue to stop and check in */
export type Cue =
  | { cue: 'pass'; target: number }          // "until you pass 20" (up) / "until you go below 10" (down)
  | { cue: 'count'; n: number }              // "add up to 10" / "take away down to 1" (running sum)

export interface CountingItem {
  itemId: string
  /** Additions since the chain's start at this check-in (the chain's index, CB2) */
  count: number
  /** The index the stretch starts from (the previous item's `count`, or 0) */
  from: number
  cue: Cue
}

export interface CountingContent {
  level: number
  chain: ChainShape
  direction: Direction
  /** The value on the abacus before the first addition */
  start: number
  /** The kid's pace the timer budgets from (CB5.2), seconds per addition */
  secondsPerAddition: number
  /** The skills the chain's additions use, in chain order (the song and the report; CB6) */
  skills: string[]
  /** True when no allowed chain existed and the skill filter was relaxed (CB6.3) */
  relaxed?: boolean
  items: CountingItem[]
}

export interface CountingPart extends StoredPart {
  kind: 'counting_by'
  presentation: 'chain'
  content: CountingContent
}
```

- **A part is `items.length` check-ins** (CB6.5 for the count). The dots count them; the report has one row per item; "one problem" in every host count is one stretch.
- **State** is the shared cursor with no retry rounds: `retryRoundsCursor(c => c.items, { maxRounds: 0 })`. One first try per item, `roundsRemaining` 0 (a wrong try shows the answer), do-overs refused as `divulged` once the answer is shown (the shared cursor's rule), accepted practice-only otherwise. The running value and the next target are **not** state: both follow from the content and the cursor's position (the next item's `from` and `cue`). The kid's abacus is the only running value there is; after a wrong check-in the kid sets the right value, so the next stretch's start is `valueAt(content, item.from)` by construction.
- **How the kid says they have passed the target**: the running prompt has one button, **I passed it** (C66; for a `count` cue, **I added them all**, C67). The tap opens the answer box; Enter or ✓ sends. No auto-submit; the answer is a number (the whole value on the abacus).
- `isPlayable`: `items.length > 0` and every item's `count > from`.

## CB2. The chain, pure

```ts
// parts/counting-by/chain.ts — pure, client-safe; the server's judge and the browser's check are these
export function termAt(content: CountingContent, n: number): number        // the n-th number added (1-based): step, or n; negative when `direction` is 'down'
export function valueAt(content: CountingContent, n: number): number       // start + Σ_{i≤n} termAt(i); valueAt(0) = start
export function expectedOf(content: CountingContent, item: CountingItem): number   // valueAt(content, item.count)

/** Where a typed value sits on the chain, if anywhere */
export type Placement =
  | { on: true; index: number }                 // value === valueAt(index), from ≤ index ≤ count + 3
  | { on: false }

export function placeOnChain(content: CountingContent, item: CountingItem, value: number): Placement
//   `same`: on iff (value − start) is a whole multiple of the signed step, and the index is in [from, count + 3]
//   `running`: on iff value === valueAt(k) for a k in [from, count + 3] (the stretch is short; a scan)
//   The upper bound (three additions past the cue) keeps "one too many" nameable and makes a value from far up the chain
//   read as a bead astray, which for a 7-year-old it is.

/** What a target check-in's value says (CB3) */
export type Slip = 'right' | 'too-many' | 'too-few' | 'bead-astray'
export function diagnose(content: CountingContent, item: CountingItem, value: number): { slip: Slip; by?: number }
//   right:        value === expectedOf
//   too-many:     on the chain, index > count      (by = index − count)
//   too-few:      on the chain, from < index < count (by = count − index)
//   bead-astray:  otherwise (off the chain, or at `from` itself = never moved)

/** The cue's words and the first value that satisfies it; a `pass` cue must satisfy valueAt(count−1) !< target < valueAt(count) going up (mirrored going down) */
export function cueHolds(content: CountingContent, item: CountingItem): boolean   // the planner's invariant check, and `isPlayable`'s
```

- **"Passed the target" when the kid overshoots by more than one step** is `too-many` with `by` ≥ 2: still one slip, the right value shown, carry on from it (CB3). The cue "until you pass 20" is met by the first chain value past 20 and by nothing else; the right answer to the check-in is that one value. A kid who went further did one (or more) additions after they should have stopped.
- **Counting down** mirrors it: the cue is "until you go below 10", the expected value the first chain value below the target; `too-many` means taken away once too often.

## CB3. `judge`, a wrong check-in, the slip and its words

- `judge(content, itemId, answer)`: `answer` is an integer, `answer === expectedOf(content, item)`. Anything that is not a finite integer ≥ 0 is refused as malformed (400), K7 E3's way, in `snapshotOf`.
- `evidenceOf`: null. `payloadOf`: the row's payload.
- **`snapshotOf(content, itemId, t)`** builds the whole payload from the content, whatever the client sent (A32 (3)):

```ts
export interface CountingPayload extends TryPayload {
  kind: 'counting_by'
  presentation: 'chain'
  level: number
  item: { from: number; count: number; cue: Cue; startValue: number; expected: number; terms: number[] }   // the stretch as shown; terms = termAt(from+1..count)
  /** The server's reading of an answered check-in; absent on a skip */
  slip?: { slip: Slip; by?: number }
  /** The timed check-ins the screen carried, each re-judged by the server (CB5.4); absent when none well formed */
  timed?: { atMs: number; value: number; placement: Placement }[]
  secondsPerAddition: number
}
```

Fields: `slotId`, `slotIndex`, `studentAnswer` (the value; a skip stores the expected value, as Friends' does), `skillsExercised: []` (recorded, not counted; the skills live in `payload.item` through `content.skills`), `usedOnScreenAbacus: false`, a skip `hadHelp: true, helpTrigger: 'manual'`.

- **What a wrong check-in does on screen** (the shell's wrong-try path: `roundsRemaining` 0, so `showAnswer` is true): the feedback card names the slip (C70–C72), shows the right value large, and says **Set {expected} and carry on** (C73) for the shell's ordinary feedback time; the shell then slides to the next item as it does for every kind. A kind's view cannot hold the shell's advance (`slidePending` is the shell's flag to the view, `SessionShell.tsx:822`, not the reverse), and no seam is added for it. Instead **the next stretch opens on a set gate**: `Set your abacus to {expected}.` (C80) with the button **It's set** (C74); the prompt, the stretch's clock and the check-in timer start at the tap. The gate shows on the part's first item (the start value) and on any item whose previous item's first try in this part was wrong or skipped. It is read from the plan's results, so a reload shows it again; never from `feedback` alone. After the last item there is nothing to set.
- **A right check-in**: "On track, keep going" (C69) for 1.5 s, then the next stretch, whose prompt says "You're on {expected}" and the new cue.
- **The last item** of the part: C69 then the part transition, as every kind.
- **Slip wording** (the diagnosis is the server's; the screen shows the optimistic one from the same function and reconciles on the reply, A23.5):

| Slip | Card line | Second line |
|---|---|---|
| `too-many`, by 1 | C70 `One too many.` | `You passed {target} at {expected}. ` + C73 |
| `too-many`, by ≥ 2 | C70′ `{by} too many.` | same |
| `too-few` | C71 `Not there yet.` | `{value} isn't past {target}. ` + C73 |
| `bead-astray` | C72 `A bead went astray.` | `Counting by {step} from {startValue} gets to {expected}, not {value}. ` + C73 |

For a running sum the words swap the cue: "Adding 1 to 10 from {startValue} gets to {expected}". For counting down: "below" for "past", "taking away" for "counting by" (C70d–C72d are the same rows with these words; one function, `slipWords(content, item, value, diagnosis)`, in `browser/words.ts`, tested).

## CB4. The ladder, placement, standing

**Rule**: the shared `nextLevel`/`heldTop` (`parts/ladder.ts`), window 10, up 9, down 5, between sessions; a nudge in `settings.level = { level, at }`; `heldTop` at level 10 → `looks-mastered` (C15). **What is a first try for this ladder**: the kind's `history.ts` builds `firstTries` as *clean stretches*: a counted first try is `true` iff `isCorrect` **and** every entry of `payload.timed` has `placement.on === true`. A right check-in after an off-chain timed check-in is a stretch with a slip in it, and the ladder sees the slip; the report row still shows the check-in's own verdict (right) with the slip marked (CB7). Named here so no one reads the two as a contradiction.

| Level | Chain | Direction | Steps drawn from | Start | Additions per stretch | Label (C77) |
|---|---|---|---|---|---|---|
| 1 | same | up | 1, 10 | 0–9 | 4–6 | `By 1s and 10s` |
| 2 | same | up | 2, 5 | 0–9 | 4–6 | `By 2s and 5s` |
| 3 | same | up | 3, 4 | 0–19 | 5–7 | `By 3s and 4s` |
| 4 | same | up | 6, 7, 8, 9 | 0–19 | 5–7 | `By 6s to 9s` |
| 5 | same | down | 2–5 | a chain value 30–60 | 5–7 | `Counting down` |
| 6 | same | down | 6–9 | a chain value 50–99 | 5–7 | `Counting down, big steps` |
| 7 | running | up | — | 0 | 10 (cue `count` 10 → 55) | `Add 1 to 10` |
| 8 | running | down | — | 55 | 10 (count 10 → 0) | `Take 1 to 10 back` |
| 9 | running | up | — | 0 | 10 per check-in: counts 10, 20 (55, 210); at 4+ items counts 30, 40 (465, 820) | `Add 1 to 20 and on` |
| 10 | running | up | — | 0 | 10 per check-in: counts 10 … 100 (5050), as many as the part holds | `Add 1 to 100` |

- Levels 1–6 are the owner's kind; 7–10 are the schools' drill (research point 2) and are what the ladder climbs to. A stretch at level 9–10 that the part cannot finish (minutes run out) simply has fewer items (CB6.5); the kid never starts a stretch the part will not check.
- **Placement** (`start` for `nextLevel`), from `facts.practisingSkillIds`: level 1; level 2 if any `fiveComplements.`; level 3 if any `tenComplements.`; never higher. A grown-up places by hand with Easier/Harder (`LevelPanel`, C50–C51's shared panel, labels C77 through `LevelInfo.labels`).
- **Standing** (pure, `standing(ctx, presentation, facts)`):
  - `not-yet`, code `not-ready`, reason C64 `opens when an abacus skill is in practice.` — iff `facts.practisingSkillIds` is absent or empty. No progress bar (one bit).
  - `looks-mastered`, detail C15 — `heldTop(history, 10)`.
  - else `ready`. Always ready for a kid with any arithmetic skill: the chain filter (CB6) makes the problems fit the skills; the entry rule need not.
- **Steps per stretch and the budget** are the level's; `secondsPerItem` for the estimate = `additions × secondsPerAddition + 8` (the check-in), with `secondsPerAddition` from CB5.2.

## CB5. The check-in timer, end to end

**CB5.1 Who starts it.** The browser, in the item view, when a stretch's prompt is showing, after its set gate if it has one (`ItemViewProps.showing` true and `document.visibilityState === 'visible'`), as Friends' clock runs (A35 (4)). One `setTimeout` per arming; cleared when the stretch is answered, hidden or covered; re-armed in full when showing returns (a hidden tab mid-stretch does not count against the budget: the kid may be adding on the real abacus while the phone sleeps). This is a bounded wait on the kid, not a race fix.

**CB5.2 The budget.** `budgetMs = max(20_000, remainingAdditions × secondsPerAddition × 2 × 1000 + 10_000)`, where `remainingAdditions = count − (the index of the kid's last known value: `from`, or the on-chain index of the last timed check-in)`. The factor 2 makes it fire only when clearly late: it is for a lost kid, not a slow one. `secondsPerAddition` is on the content, set at plan time by the planner: the median over the kid's last twelve clean stretches of this kind (any level) of `responseTimeMs / (count − from)`, clamped to [3, 15]; with fewer than three such stretches, the level's default (levels 1–2: 6 s; 3–6: 7 s; 7–10: 5 s, the schools' 1:30 for 100 additions is 0.9 s and is a fluent adult's). So the timer adapts to the kid between sessions, through the kind's own history, and every try records the pace it was budgeted with.

**CB5.3 What the kid sees.** The prompt is replaced by the timed check-in card (C75 `Where are you now?` · C76 `Type what your abacus shows.`), the same answer box and keypad. Enter or ✓. The browser places the value with `placeOnChain`:
- on the chain → C78 `On track. Keep going until you pass {target}.` for 1.5 s, then the prompt returns; the budget re-arms from that index;
- off the chain → C79 `{value} isn't on the way. You should be on {nearest}. Set {nearest} and carry on.`, where `nearest` is the chain value closest to `value` within the stretch (ties go lower); stays until **It's set** (C74); the budget re-arms from `nearest`'s index.
*Amended 2026-11-30 (PR 2's review):* a value on the chain at or past the item's `count` (the kid has already reached or passed the target) is not a timed check-in: it is sent at once as the stretch's own check-in, the same path as **I passed it** and typing (no C78, no second typing, not added to `timed`), and the server judges it as any answer (the first value past the target is right; one further is its too-many slip). Once a timed check-in has been placed, the prompt's C65 names where the kid is now (the placed value, or `nearest` after C79), not the stretch's start.
At most **three** timed check-ins per stretch; after the third the timer does not re-arm. A timed check-in card left untouched for 90 s calls `channel.pause({ pausedAt, reason: 'auto-timeout' })` with no stats (the kind's own pause, the one arithmetic's idle pause uses; the paused screen already shows its auto-pause words without the rhythm line when there are no stats, A35 (5a)). On resume (`ItemViewHandle.onResumed`) the card is still up; nothing was sent.

**CB5.4 What is sent, and how the server judges it.** Nothing, until the stretch's check-in. The item view keeps `timed: { atMs, value }[]` on the attempt (`atMs` = ms since the stretch's prompt first showed) and puts it on the try's `payload` (`ScreenTry.payload`, the way Friends sends `replays`). The server's `snapshotOf` keeps it only when well formed: an array of at most 3 entries, each `atMs` an integer 0–3,600,000 and `value` an integer 0–99,999; anything else is dropped, never a 400 (the check-in itself stands; A35 (3)'s rule for `replays`). For each kept entry the server computes `placement = placeOnChain(content, item, value)` itself and stores it. The stored verdicts are the server's; the browser's were display. The check-in's `isCorrect` is `judge`'s alone (CB3): a timed check-in never changes the try's verdict; it changes what the ladder counts (CB4) and what the report shows (CB7).

**CB5.5 In the report** (CB7): a row with a timed check-in shows a small clock mark and, opened, "Checked in at {value}: on the way" or "… off the way, set to {nearest}".

**CB5.6 Offline, backgrounded, older bundle.**
- *Offline*: the timed check-in is checked and answered on the device from content the browser already has; nothing is sent. The stretch's check-in goes through the outbox like every try (A23.4) with `timed` on it. If the tab is closed before the check-in, the timed check-ins are lost with the unanswered stretch; said in CB11.
- *Backgrounded tab*: the timer stops and re-arms in full when the tab is visible again (CB5.1); a timed check-in card up when the tab is hidden stays up.
- *Older bundle*: an older tab has no `counting_by` browser kind, so a session with such a part shows the shell's loading state at that part (`browserKindOf` undefined), as any kind before its bundle (A32–A37 all shipped this way behind a flag; the flag goes on only once the bundle is everywhere). An older *server* with a new browser cannot arise under the release order (CB10). A new server reading a try from an older bundle of this kind cannot arise either (there is none); a payload without `timed` is a stretch with no timed check-ins.

**Why no server-side timer.** The server could not know the kid's pace on a stretch in flight without the browser telling it, and a timer that fires into a session would need its own wire and a reconciliation on every reconnect. The browser already keeps every other per-item clock (Friends, Flash, Listening); this one is the same shape, and what it finds is recorded and re-judged by the server on the try that follows.

## CB6. Choosing the chain from the kid's skills

**CB6.1 The facts.** `KidFacts` gains one field, `weakSkillIds?: readonly string[]`: the skill ids `identifyWeakSkills(bktResults)` (`parts/arithmetic/plan.ts:203`) answers, published by arithmetic from the `bktResults` both its loads already compute (`loadStandingContext` and the session load; absent when none). `practisingSkillIds` stays as K9 left it. One line in `parts/kind.ts`, one in `arithmetic/facts.ts` (`arithmeticFacts(widest, practising, weak)`), one in each of arithmetic's two loads.

**CB6.2 Allowed and preferred moves.** `allowed = practisingSkillIds ∪ { 'basic.directAddition', 'basic.directSubtraction' }` (the generator allows direct moves for every part, A33 (4)). `weak = weakSkillIds ∩ allowed`.

**CB6.3 The draw** (`plan.ts`, pure but for `random`; never throws):
1. From the level's row (CB4) draw `K = 24` candidates: a step from the row's set (levels 1–6), a start from the row's range (a down-chain's start is a chain value: `start = target + step × additions` so it ends past the target), additions per stretch from the row's range, the item count from CB6.5, and the cues: for `same`, each item's `count` is the running total of its additions and `target` a value in `[valueAt(count−1), valueAt(count))` (down: `(valueAt(count), valueAt(count−1)]`), preferring a multiple of 10, then of 5, when one lies in the range; for `running`, the cues are counts 10, 20, …
2. For each candidate, simulate: for n in 1..lastCount, `skills_n = analyzeStepSkillsMemoized(valueAt(n−1), termAt(n), valueAt(n))` (`utils/problemGenerator.ts:83`; the same simulation arithmetic's generator and tutor use). Allowed iff every `skills_n ⊆ allowed` and every `valueAt(n) ∈ [0, 10^rods)`.
3. Score an allowed candidate by the number of additions whose skills meet `weak`, plus `random() × 0.5` to break ties; the highest wins. With none allowed, draw once more with `rods` honoured and the skill filter dropped, mark `relaxed: true`, and the trace's detail says `no chain inside the kid's skills at level n` — this is what the step-down of A33 F1 does for Flash; here the content always exists, so there is no step-down, only the mark. `content.skills` = the union in chain order.
4. The planner's `outline` gives `{ type: 'chain', problemCount }` before any draw; `plan` reports `plan_part_complete`.

**CB6.4 The column limit.** (Amended 2026-11-29: rods are per kid, the existing `player_abacus_identity.columns` through `abacusRodsOf(playerId)`, never a new column; the owner's kids have 4 and 17.) `rods` is the shared helper `drafts/number-size.md` names (the "rods this kid may use" function; this spec uses its name and defines none). Production fact (2026-11-29): every account's `abacus_settings.physical_abacus_columns` is the default 4 (1,571 of 1,571), so it measures nothing about any kid's abacus. With four rods the ceiling is 9,999; the widest value on this ladder is 5,050 (level 10) and nothing at levels 1–8 passes 999, so the limit never cuts a chain here. It stays as the invariant in CB6.3 step 2 so a wider ladder later, or a helper that answers 3, is already honoured.

**CB6.5 Item count.** `secondsPerStretch = additions × secondsPerAddition + 8`; `count = clamp(floor(minutes × 60 / secondsPerStretch), 2, 12)`; `overrideProblemsPerPart` wins when set (the dev route). Levels 9–10 hold as many tenth-checkpoints as fit, at least 2.

> **Amended 2026-11-30 (review): the draw always fills the wanted count.** The part holds exactly `count` items, in as many runs as it takes, and the outline's count is always the part's. Each run is drawn inside the kid's skills and rods as long as it will go, up to what is still wanted, preferring to continue (a longer run beats two short ones; a stretch cut short still counts when it holds the level's fewest additions). When a run ends short, another run is drawn for the rest; a new run's start and step differ from the previous run's when the level has more than one possible run, while levels 7 and 8 repeat their one exercise and levels 9–10 restart theirs (at most 4 and 10 checkpoints a run). The skill filter is relaxed, and `relaxed` says so, only when no in-skill run of even one stretch exists at the level. The draw is bounded and never throws: at most `count` runs, each from the same 24 candidates. The "fewer items" wording above and in CB4 is replaced by this.

## CB7. Evidence, facts, the report and the song

- `evidenceOf`: null (CB0 5). `masteryMode`: null. `axes`: `{ layer: 'chain', modality: 'physical', abacusAvailable: true, input: 'keypad' }`.
- `describe(part, t)`: `counted by 3 from 12 past 20: 21` · wrong: `counted by 3 from 12 past 20: said 24, one too many` · `… said 13, a bead went astray` · skipped: `skipped counting by 3 from 12 past 20` · running: `added 1 to 10 from 0: 55`. A row with timed check-ins appends `; checked in 2 times, 1 off the way`.
- `itemFacts(content)`: one per item, `operands = [valueAt(from), termAt(from+1), …, termAt(count)]`, `answer = expectedOf`, no `purpose` (amended 2026-11-30, PR 2's review: a watcher's results panel on an older bundle reads only the four purposes it knows, as Friends and Read the abacus send none). The report and the song facts render operands as summed terms, so a stretch reads `12 + 3 + 3 + 3 = 21`, which is true arithmetic; a down-stretch `30 − 3 − 3 − 3 = 21` through negative terms, as arithmetic's subtracted terms already do. `step` and `count − from` are on the item, so a later reader can say "step 3, 3 additions" and relate it to the times table (research point 4; not designed here).
- `storyOf`: `{ answer, kidAnswer, itemSkills: content.skills, strategySteps: ['Count by 3 from 12 until you pass 20'], helpTags: [] }`; the song's right and wrong counts take the check-ins as problems, its speed facts skip them (self-paced, `isSelfPacedTry`, A33 F2–F3).
- **Cards.** `TryCard` (summary misses list and browse): the stretch as a line (`12 → +3 +3 +3 → 21`), the kid's value when wrong with the slip's word, a ⏱ mark with the timed check-ins' count when any, red when one was off the way. `ItemCard`: compact = the step and the target (`+3 → 20`), large = the whole line.
- **The watcher** (`ObserverView`): the prompt as the kid sees it (`You're on 12 · Count by 3 until you pass 20`), the typed value and the verdict, through the shared `BroadcastState` (`terms: itemFacts.operands`, `answer: expected`) with the live phase in `presentationState` (A33 (6)): `{ cue, startValue, timed: number, lastTimed?: { value, on } }`, which an older watcher ignores.

## CB8. The screens, with the copy

Every visible string is a row here (the copy lock, A23.9's way). Plain words for a seven-year-old; `{…}` filled from the item.

| Id | Where | Text |
|---|---|---|
| C63 | sentence (start screen, `/offers`) | `Keep adding the same number on your abacus and check in when you pass a target.` |
| C64 | not yet | `opens when an abacus skill is in practice.` |
| C65 | prompt, first line | `You're on {startValue}.` |
| C66 | prompt, second line + button (same, up) | `Keep adding {step} until you pass {target}.` · button `I passed it` |
| C66d | prompt (same, down) | `Keep taking away {step} until you go below {target}.` · button `I'm below it` |
| C67 | prompt (running, up) | `Add 1, then 2, then 3… up to {n}.` · button `I added them all` |
| C67d | prompt (running, down) | `Take away 1, then 2, then 3… up to {n}.` · button `I took them all away` |
| C68 | answer box label | `What does your abacus show?` |
| C69 | right | `On track, keep going.` |
| C70 | wrong, too many | `One too many.` / `{by} too many.` · `You passed {target} at {expected}.` |
| C71 | wrong, too few | `Not there yet.` · `{value} isn't past {target}.` |
| C72 | wrong, bead astray | `A bead went astray.` · `Counting by {step} from {startValue} gets to {expected}, not {value}.` |
| C73 | wrong, the way on | `Set {expected} and carry on.` |
| C74 | button on the set gate (C80) and under C79 | `It's set` |
| C75 | timed check-in, title | `Where are you now?` |
| C76 | timed check-in, line | `Type what your abacus shows.` |
| C77 | level labels | `By 1s and 10s` · `By 2s and 5s` · `By 3s and 4s` · `By 6s to 9s` · `Counting down` · `Counting down, big steps` · `Add 1 to 10` · `Take 1 to 10 back` · `Add 1 to 20 and on` · `Add 1 to 100` |
| C78 | timed, on the chain | `On track. Keep going until you pass {target}.` (running: `… until you've added {n}.`) |
| C79 | timed, off the chain | `{value} isn't on the way. You should be on {nearest}.` then C73 with `{nearest}` |
| C80 | the set gate: the part's first item, and the item after a wrong or skipped check-in | `Set your abacus to {value}.` |
| C81 | summary header (`styles.summary`) | `Counting by` |
| C82 | summary, a row's timed mark | `checked in {k} times` · `one check-in off the way` |
| C83 | tile name, emoji (owner's) | `Counting by` · `🪜` |
| C84 | paused by the kind (reason `auto-timeout`, no stats) | the paused screen's existing auto-pause words; nothing new |

- **The set gate** (the part's first item, and after a wrong or skipped check-in): C80 and the button C74; then the prompt. The kid sets the value (the start is not always 0, CB6.3), taps, then counts.
- **The running prompt**: C65 and C66 (or the variant) and the one button; nothing else. No step strip and no running total: the screen cannot know how many additions the kid has made, a strip of the stretch's additions would give the count away, and the abacus is the total.
- **The check-in entry**: the cue again as a small grey line (C66 or its variant, so the kid who tapped still sees the target), then C68 over the answer box and the shared numeric keypad (digits, ⌫, ✓); Enter sends. A physical keyboard is listened for until the device is known to have none (K7's rule).
- **Right / wrong**: CB3. **Timed**: CB5.3. **End of the part**: the shell's transition, nothing of the kind's.
- **The grown-up, on the start screen**: tile C83 with the level line (`LEVEL n OF 10`, the C77 label, Easier/Harder: the shared `LevelPanel`); the offer card's body is C63 up to its full stop; the add list the whole sentence; not yet reads C64. **In the summary**: the part header C81, one row per stretch with the TryCard above; the misses list shows wrong check-ins and (greyed, not a miss) rows whose timed check-in was off the way; "Perfect!" needs every first try right **and** no off-the-way timed check-in (the kind's `firstTries` rule, CB4, through the same history function the summary's part reader calls).
- **Needs the owner's word** (CB12): the name and emoji (C83), whether a start value other than 0 is wanted at levels 1–2 (CB6.3 draws 0–9; the owner may want 0 only at first), and whether level 7 (`Add 1 to 10`) should come before the down levels.

## CB9. Flag, debug, wire, storage, old tabs

- **Flag** `practice_kinds.counting_by`, default off, named by `countingPlanner.flag`; seeded off by a migration in A37 (8)'s shape (`INSERT OR IGNORE`). Read only when a session is built or `/offers` is read (`availableKinds()`).
- **Registration**: `parts/counting-by/` with `content.ts`, `chain.ts`, `levels.ts`, `plan.ts`, `history.ts`, `planner.ts`, `presentations.ts`, `server.ts`, `browser.tsx`, `browser/{ItemView,ObserverView,TryCard,ItemCard,words,useStretchClock,types}.ts(x)`; one line each in `registry.ts`, `planner-registry.ts`, `browser-registry.ts`; `presentations.test.ts`, `planner-contract.test.ts` (the flag read) and the conformance suite list it. Presentation: `id 'chain'`, label C83, emoji C83, family `abacus`, sentence C63, `startingMinutes` 3, `settings { level?: Nudge }` parsed as Friends' (`parseCountingSettings`), `masteryMode` null, `needsPhysicalAbacus: () => true`, `autoPause: false`, `styles.summary` C81.
- **Debug route**: presets `counting-by` (Abacus 2 items, then Counting by 3 stretches, a break between, 6 min) and `counting-by-long` (Counting by alone, 8 stretches, 10 min); `?kind=counting_by&presentation=chain` for one part; `countingAt: n` sets the level directly as `listeningAt` does (a level outside 1–10 is a 400). With `playerId`, the admin's own kid, as every preset (A37.1 (5)). `direct: true` on the debug page when the flag is off.
- **Wire**: no new top-level field on any route. The try is the `record_try` envelope; the only new thing is `payload.timed` (client → server, kept when well formed) and the server-built `CountingPayload` (stored). `presentationState` on the broadcast carries the live prompt (an existing opaque field). **Server release first**, then the browser (CB10).
- **Storage**: `content` on the stored part; the try's payload as CB3; `part_states` the shared cursor's encoding. No migration beyond the flag seed.
- **Old tabs**: CB5.6. A try from an old bundle for this kind cannot exist. An old watcher sees the shared `BroadcastState` (the operands and the expected value as a problem) and ignores `presentationState`.

## CB10. Acceptance and the split

**PR 1 — server, behind the flag** (`parts/counting-by/` without `browser*`, the registry lines, `KidFacts.weakSkillIds`, arithmetic's fact, the flag seed, the debug presets):
- T1 `chain.test.ts`: `valueAt`/`termAt` for `same` up and down and `running` up and down; `placeOnChain` on, off, past the bound; `diagnose` all four slips with `by`; `cueHolds` on drawn items (property test over 1,000 random contents).
- T2 `plan.test.ts`: every level's draw is allowed for a kid with every skill; a kid with only `basic.*` never gets a five- or ten-complement move at levels 1–2 (simulate and assert); a kid weak on `tenComplements.9=10-1` gets a chain containing that move when one exists at the level; no value ≥ 10^rods (rods 1, 2, 3, 4); `relaxed` set, never a throw, for a kid with no complement skills at level 4; item count by minutes and the override; targets prefer multiples of 10 then 5.
- T3 `server.test.ts` (recorder on an ephemeral db, as Friends'): a right check-in stored right; wrong with each slip's `payload.slip`; `timed` kept when well formed, dropped when not (4 entries, a float, a negative), and each `placement` is the server's even when the client claimed otherwise; a non-integer answer is 400; a skip stores the expected value; the cursor advances one item per first try, no retry round.
- T4 `history.test.ts`: `firstTries` is false for a right check-in with an off-chain timed check-in; `secondsPerAddition` median, clamp, and the level default under three stretches.
- T5 `planner.test.ts`: flag off → absent; standing not-yet without skills, ready with, looks-mastered after three sessions at 10; placement 1/2/3 from the fact; `level()` labels; `secondsPerItem`.
- T6 `arithmetic/__tests__/facts.test.ts`: `weakSkillIds` published from `bktResults`, absent when empty.
- T7 The kind-conformance suite with the real kind (`legacy: 'none'`); `presentations.test.ts`; `planner-contract.test.ts` counts the flag read; the golden plan and replay untouched; `debug/practice-session/__tests__/route.test.ts` for the presets and `countingAt`.

**PR 2 — browser** (`browser.tsx`, `browser/`, the browser-registry line, the e2e):
- T8 `words.test.ts`: every copy row for up, down and running with filled values.
- T9 `useStretchClock.test.ts` (fake timers): the budget from `secondsPerAddition` and remaining additions; stops when not showing or hidden, re-arms in full; re-arms from the on-chain index after a timed check-in; never a fourth; the 90 s idle pause calls `channel.pause` once with `reason: 'auto-timeout'`.
- T10 `ItemView.test.tsx`: the first item shows C80; the button opens the answer box; Enter sends an integer; the item after a wrong check-in opens on the set gate and its clock starts at the tap; a timed check-in's value goes on the attempt's `timed` and is sent on the check-in; a key sent to an input is ignored.
- T11 `SummaryCountingPart.test.tsx`: a wrong stretch and a right-with-off-way stretch are listed; "Perfect!" absent for the latter.
- T12 e2e `counting-by-part.spec.ts` (flag on by PATCH, restored after; `counting-by` preset): one wrong check-in shows the slip and C73, the next item opens on the set gate with the expected value and, after the tap, the prompt says it; a timed check-in is forced by a preset with `secondsPerAddition` 1 (debug option `paceOverride`, dev route only) and its value appears in the stored payload with the server's placement; the report's part row and the watcher's prompt.
- T13 `tsc`, the pinned `npx @biomejs/biome@2.4.5 lint` on the new files, the whole unit suite once and the browser set once after the review's fixes (the project's gate rule).

**Why two PRs**: the payload `timed` and the facts field are read by the server; a browser that sends them to a server without PR 1 would have them dropped by `snapshotOf`'s rebuild (harmless) but the kind itself would not exist on that server (a 409 `unknown_kind`), so PR 1 lands and deploys first. The flag stays off through both.

## CB11. Risks, and what to cut first

1. **The timed check-in is browser-judged at the moment it matters to the kid.** The server re-judges for the record, but the "set 12 and carry on" steer comes from the browser's placement. It is the same pure function over the same content; a disagreement is a bug, not a trust gap. Accepted; said plainly.
2. **Timed check-ins die with an unfinished stretch** (tab closed before the check-in). Accepted: a stretch nobody finished has no row either.
3. **The ladder counts a slipped-but-corrected stretch as not clean while the row reads right.** Deliberate (CB4), named in the summary (C82). If the owner would rather the ladder read the check-in alone, it is one line in `history.ts`.
4. **Setting a value back on the abacus is itself a task** (`Set 147 and carry on`). At levels 1–6 values stay under 100; at 9–10 a wrong checkpoint means setting a three- or four-digit value. Accepted: it is the schools' drill, and the kid has read the value off the board a moment before.
5. **`analyzeStepSkillsMemoized` on 24 candidates × up to 100 additions** is 2,400 simulations per plan at level 10, cached by (value, term). Arithmetic's generator does more per part. If it shows in `plan_part_complete`'s timing, K drops to 12.
6. **No one has watched a seven-year-old use the prompt.** The button-then-type two-step may want to be one step (type straight away). Photograph before the flag goes on.

**Cut first, in order**: (a) levels 9–10 (keep 7–8; the running sum to 100 is a fluency drill more than a counting one); (b) the weak-skill preference (keep the allowed filter; `weakSkillIds` is then not needed); (c) the ⏱ mark and C82 in the summary (keep the payload); (d) the idle pause in CB5.3 (a card left up is then just left up). Not cut: the timer itself, the slip diagnosis, the server's re-judgement of `timed`, the flag.

## CB12. The owner's questions (few)

- **Q1** The tile's name and emoji (C83). **Answered 2026-11-29: "All is good"** on the six screen concepts (`design/counting-by/`) and the working name: the tile is `Counting by`.
- **Q2** Should the first levels always start from 0, or may the app start the kid at, say, 4 so the carry falls where their weak skill is (CB6.3)? Recommendation: allow it; the kid reads "Set your abacus to 4" first (C80).
- **Q3** The ladder climbs into the schools' running-sum drill at level 7 (`Add 1 to 10` = 55). Keep it in this kind, or hold it for a kind of its own? Recommendation: keep it here; same screen, same check-in, same timer.
