# Number size: wider numbers in Abacus, Visualize and Linear (build spec, draft, 2026-11-29)

Status: **draft for the owner and one review.** Copy rows are **C85–C92** (C63–C84 are Counting by's, `counting-by.md`). Written against the code at `docs/new-kinds-spec`; file and line references were read, not recalled. Where this and the code differ when it is built, the code wins and the amendment says so (the plan of record's A32–A37 are the model).

The owner's words: *working higher digit numbers into practice sessions when the kid is ready*; they appear by themselves *when dependent skills allow*; *we make the problems according to their skill and accuracy levels like we do with other problem types.* The standing rules hold: the plan stays with the kid and the app only offers; the server is the only judge; an older tab keeps working; a new wire field means the server release first; Abacus, Visualize, Linear; fix forward.

> **Amended 2026-11-30 (PR 2's review).** Where the sections below differ from these, these hold:
> - **The builder's argument.** `buildSessionPartAsync` takes a trailing `size: { digits, stretch?: { digits, share, allowedSkills } }`, not a stretch count: the part's problem count is known only inside the builder, which works out `n_stretch` itself.
> - **Stretch skills** are the solid set within the skills the part itself practises (Abacus the active skills; Visualize the visual-ready ones, else the active ones; Linear the linear-ready ones when that flag is on, else Visualize's). None of them → no stretch, even when the entry says ready.
> - **The count** is `round(stretchShare × n)`, capped at `n − 1` (a part keeps one ordinary problem), 0 for `n < 2`.
> - **The share.** A `stretchShare` that is not a finite number in (0, 1] reads as the default 0.2, except exactly 0, which means no stretch. Whether a part stretches is decided once (`sizePlanOf`), and the note and the build both read that answer: stretching → C86; share 0 → the level only (`2-digit numbers for now.`); no stretch skills → `2-digit numbers for now. Wider ones come in once a skill this practice uses is solid.`
> - **Ordinary slots fall back too.** At size level 2 and up an ordinary slot is wider and sampled; one whose problem cannot be built (`ProblemGenerationError`) is built at today's 2-digit range instead and is then an ordinary slot in every way. A session never fails to build because of size.
> - **Visualize and Linear are never wider than Abacus, strictly.** Their cap is Abacus's effective level: its history, the nudge on the plan's Abacus part (from the session's plan; for the offers, the kid's saved plan), and its rods cap. With no Abacus part in the plan, its history and rods alone. Their note at the cap stays C91.
> - **C88c, the classic generation mode.** That mode reads no history, so no entry is ready there (unchanged), with its own code `classic-mode` and the sentence: `Wider numbers come in only when practice is picked from recent answers, and this practice is not.` The app has no grown-up-facing name for that mode (the start screen always asks for `adaptive-bkt`; `classic` comes only through the plans API), so the sentence says what the mode does instead of naming it.
> - **Older tabs' tries.** A tab from before `record_try` records through the legacy `record` / `record_redo` path, which stores `payload: { kind }` only; its stretch tries carry no `size`, and the ladder does not count that session. Accepted.
> - **Older bundles and a saved nudge.** With the flag on and a nudge saved, an older bundle does not reuse a pre-built session: the plan it sends differs, so the server rebuilds. Accepted.

## N0. Decisions in one screen

1. **Not a kind, not a tile.** A *size level* on arithmetic's three presentations, `abacus`, `visualization`, `linear`, each with its own ladder on the shared rule (`parts/ladder.ts`). Flash and Listening stay at one or two digits.
2. **Size is the digits of the widest term.** Today every term is 1 to 99 (`parts/arithmetic/plan.ts:364`): size 2. The answer may run one digit wider than the size, as it does today (eight 2-digit terms reach 792). Ladder steps, first release: **`SIZES = [2, 3]`**: 2-digit numbers, 3-digit numbers. The third step, 4-digit, is specified (N4) and not built until two prerequisites land (N10).
3. **A stretch problem** is one of the part's problems built one digit wider than the kid's size, **mixed width**: its first term is wide (≥ 10^(w−1)), the rest are drawn from 1 to 10^w − 1 as today's are from 1 to 99 (Zenshuren's "2–3 digit" grades; the research note in this folder). It uses **only the kid's solid skills**, so width is the only new thing. About **one in five** of a part's problems (`stretchShare` 0.2, flag config). Same term count as the part's other problems.
4. **Stretch is not a new purpose.** A stretch slot is `purpose: 'challenge'` with a new optional field `stretch: { digits }`; its try's payload is `{ kind: 'arithmetic', size: { level, digits } }`. A tab on an older bundle draws it as a Challenge problem and records it as any other; a new purpose value would crash that tab's dots (`purposeConfigs[purpose].emoji`, `SessionProgressIndicator.tsx:218`).
5. **The ladder runs on the stretch tries alone.** Level L means the kid's size is `SIZES[L−1]`; the tries counted at level L are its stretch tries (width `SIZES[L]`). 9 of the newest 10 right → L+1: that width is the kid's size and the next width starts. 5 or fewer → L−1. Between sessions only. Placement is level 1 for everyone (no kid has ever had a 3-digit term).
6. **Opens by itself, per presentation, when two things hold** (pure functions of history, N3): the kid has solid skills (Flash's test: a skill linear-ready before vetoes, `readyBeforeVetoSkillIds`, no new numbers) **and** the kid handles length at the current size: of their newest 10 first tries on problems of 5 or more numbers in this presentation, 9 right (the ladder's own marks; 5 is Nissho 10 kyu's problem). The research note says the main Japanese ladder grows length before width; this is how far that goes here. Before both hold: level 1, no stretch, the panel says why and how far along.
7. **Caps.** Abacus: a term may have at most `rods − 1` digits, the answer needs the extra rod; `rods` from the one helper `abacusRodsOf(playerId)` (N5). Visualize and Linear never go wider than Abacus: their level is at most Abacus's level from its history, and they stretch only while below it. When a cap bites, the panel says so and points at the setting; nothing changes by itself.
8. **A grown-up nudges with the existing `LevelPanel`** (Easier / Harder, `settings.level = { level, at }` on the plan part). Harder past the cap is disabled (`LevelInfo.max`, N6).
9. **Wide tries are ordinary arithmetic evidence**: counted, BKT reads them, the pace reads them (N7). Not "recorded, not counted".
10. **Generator**: wide ranges are **sampled, not enumerated** (`sampleCandidates`, N4); the enumerating path and its random-call sequence are untouched. No column notion in the complexity budget (measured, N4). A stretch slot that cannot be built becomes an ordinary focus slot; a session never fails to start because of width.
11. **Flag `practice_kinds.number_size`**, default off, config `{ stretchShare: 0.2, minTerms: 5 }`. Nothing new is stored about the kid: levels are read from the tries each time, like every other ladder. Three pull requests (N9); the flag goes on only after the census over the real kids (N9.4) and the owner's word.

## N1. Size and the ladder

```ts
// parts/arithmetic/size/levels.ts (pure, client-safe)
export const SIZES = [2, 3] as const                 // digits of the widest term at each level, level 1 first
export const SIZE_STEPS = SIZES.length               // 2 in the first release
export function sizeDigitsAt(level: number): number  // SIZES[clamp(level) − 1]
export function stretchDigitsAt(level: number): number | null   // SIZES[level], null at the top
export function sizeLabel(level: number): string     // C85: `${digits}-digit numbers`
```

- **Why the widest term, not the answer.** `digitRange` is the generator's own notion and what `plan.ts:364` fixes today; the answer's digits follow from it (at most one more with up to 9 terms; the ceiling is 8, `config/term-count-scaling.ts`). `widestAnswerDigits` (`facts.ts`) stays what it is: a fact about answers, read by Read the abacus; it rises by itself once a kid works 3-digit terms (answers to 7,992 → 4), which places Read the abacus right.
- **Why two steps in the first release.** Every account's abacus setting is 4 rods (N5): a 4-digit term's answer has 5 digits and does not fit, so no kid could reach the third step anyway; and the number audio stops at 9,999 (`lib/audio/numberToClipIds.ts:14` throws above it; `usePracticeAudioHelp.ts:29-34` would throw on a 5-digit answer). Both are named prerequisites of the third step (N10). `SIZES` is the only place the steps live; adding 4 is one entry plus those two.
- **The ladder.** `nextLevel(history, 1, SIZE_STEPS, nudge)` over the presentation's size history (N2), then `min(level, cap)` (N5). `heldTop` is not used: holding the widest size is not a reason to take a part out, so no `looks-mastered` comes from this ladder; the panel says C89 at the top instead.
- **What moves.** Up: 9 of the newest 10 stretch first tries at the level right. Down: 5 or fewer. At the default share a 10-problem part has 2 stretch problems, so a step takes about five sessions; a 30-problem Abacus part has 6, so about two. After a kid moves up, their ordinary problems are built at the new width from *all* their practising skills, weak ones targeted, which is harder than the stretch was; the term-count scaling and the reinforce slots answer a drop as they do today, and Easier is one tap. The ladder does not read the ordinary problems (owner question Q2).
- **At the top, or at a cap**, a part has no stretch slots, so no stretch tries, so the level holds (the newest session with stretch tries still says what it said). A nudge restarts the window from `at`, as every ladder.

## N2. The stretch slot, its tries and the history

```ts
// db/schema/session-plans.ts — additive
export interface ProblemSlot {
  …                                              // slotId, index, purpose (the four of today), constraints, problem, complexityBounds, termCountExplanation
  /** A stretch problem (number size, N3): one digit wider than the part's size, solid skills only */
  stretch?: { digits: number }
}
export interface ProblemConstraints {
  …                                              // digitRange.min becomes the FIRST term's minimum digits (today always 1: no change)
  /** Draw this many candidate terms at random instead of enumerating the range (N4); absent = enumerate */
  sampleCandidates?: number
}
export interface SessionPart {
  …
  /** The part's number size (N1), written only when it differs from today's: level > 1 or stretch slots present */
  size?: { level: number; digits: number; stretch: { digits: number; count: number } | null }
}
// a stretch try's payload, built by the server's snapshotOf from the slot and the part (never from the client):
//   { kind: 'arithmetic', size: { level: number; digits: number } }     — digits = the stretch width
// every other arithmetic try's payload stays { kind: 'arithmetic' }
```

- **Count and purpose.** For a part of `n` problems, `nStretch = round(stretchShare × n)` (0 for n = 2, 1 for n = 3–7 at 0.2). Today's purpose arithmetic (`buildSessionPartAsync`, `plan.ts:67-82`) runs over `n − nStretch`; the stretch slots are appended with `purpose: 'challenge'`, `stretch: { digits }`, their own constraints (below) and `complexityBounds: { max: PURPOSE_COMPLEXITY_BOUNDS.focus[partType].max }` (7, 5, 7; no min: a 3-digit problem of direct additions is a fair stretch). `intelligentShuffle` then spreads them as it spreads challenge slots, one per cycle of three focus problems; with `shufflePurposes` off a stretch slot takes every `round(1 / stretchShare)`-th position (5th, 10th, …). The summary's challenge count includes them; the card says which are wider (N6).
- **Constraints of a stretch slot.** `allowedSkills` = the solid set as a `SkillSet` (the generator adds `basic.directAddition` as it does for every part, `problem-generator.ts:90-114`); `targetSkills` undefined (not `{}`); `forbiddenSkills` the part's; `termCount` the slot's own comfort range, as the part's other slots (width is the only new thing; Q3 asks whether the owner wants them shorter); `digitRange: { min: w, max: w }` with `w = stretchDigitsAt(level)`; `sampleCandidates: 120` for w = 3 (200 for w = 4, N4); `maxComplexityBudgetPerTerm` from the bounds above.
- **The solid set** is `explanation.readyBeforeVetoSkillIds ∩ active skills`: the skills Flash builds from (A33 (3)), computed whatever `linear_readiness.enabled` says, as `loadPaced` does (`planner.ts:156-201`). A kid's stretch problems are therefore built from skills a stage behind their frontier: a kid learning ten complements stretches with basics and five complements; a kid still inside the basics has no solid set and is not ready.
- **The history, named.** `sizeLevelSessionsOf(rows, presentation): LevelSession[]`, pure, in `parts/arithmetic/size/history.ts`, over the rows of the one query `loadPacedHistoryRows` (`presentations/paced/history-query.ts`; read once when any of Flash, Listening or this flag is on): for each completed plan, newest first, the arithmetic part whose presentation (or legacy `type`) is `presentation`; its counted first tries (`normalizeTries`, `isCountedTry`, not excluded) whose `result.payload.size` is an object with a numeric `level` are the stretch tries; a session with none is skipped (as a session ended before the part is, A32 E1); `level` = the first such try's `payload.size.level`, clamped to `SIZE_STEPS`; `firstTries` = their `isCorrect` in order; at most 12 sessions. The slim parts carry no `size`, which is why the payload does (A33 (4) for Flash).
- **Where the level is written.** The part's `size` (when present) and each stretch try's `payload.size`, both by the server. The part's `size.level` is the level the part ran at; `size.stretch` is null at the top or at a cap.

## N3. The entry rule, the standing, the trace

```ts
// parts/arithmetic/size/entry.ts (pure)
export interface SizeConfig { stretchShare: number; minTerms: number }   // flag config; defaults 0.2 and 5; minTerms 0 turns the length rule off
export type SizeEntry =
  | { ready: true }
  | { ready: false; code: 'no-solid-skills'; reason: string; progress: { done: number; of: number } }   // C87
  | { ready: false; code: 'length'; reason: string; progress: { done: number; of: number } }            // C88
export function sizeEntry(input: {
  presentation: 'abacus' | 'visualization' | 'linear'
  solidSkillIds: ReadonlySet<string>
  frontier: LinearReadinessExplanation['frontier']
  history: readonly HistoryTry[]            // arithmetic's recent counted tries, newest first (getRecentSessionResults)
  config: SizeConfig
}): SizeEntry
```

1. **Solid skills.** `solidSkillIds.size === 0` → not ready, `no-solid-skills`, reason C87 from the frontier (`noReadySkillStanding`'s sentence, `flash-anzan/planner.ts:60-73`, with "Wider numbers open when" in front), progress `{ frontier.solidCount, frontier.total }`.
2. **Length.** The kid's first tries in this presentation (`presentation` on the row) whose `problem.terms.length ≥ config.minTerms`, newest first, the newest `LADDER.window` of them: ready when there are `window` and at least `LADDER.up` are right. Fewer than `window` → `length`, C88a, progress `{ count, window }`; enough but under `up` → `length`, C88b, progress `{ right, up }`. `minTerms` 0 skips this rule.
3. **Both hold** → `ready: true`. Readiness is per presentation: Visualize's problems are shorter than Abacus's (its floor is 2–2), so a kid can be ready on the abacus and not yet in the head.

- **Why these two and not a third number.** Solid skills reuse Linear's membership test as Flash does ("one test, two kinds", now three). Length reuses the ladder's window and mark on the kid's own problems. The only new constant is 5, the number of numbers in the first Japanese exam problem (the research note; Nissho's own ladder would wait for 10, which is above our ceiling of 8, so 5 is the reading that fits). Before the flag goes on the census (N9.4) shows which kids each rule holds back; if the length rule locks out kids who plainly handle width, `minTerms` is a flag edit, not a release.
- **In the classic generation modes** (no history loaded, `planner.ts:285-288`) the entry is not ready (`length`, 0 of 10) and no stretch is built; the start screen reads `/offers`, whose load reads history, so its panel can say ready while a classic session builds none. Said here, as A32 (2) said it for placement.
- **Standing** is unchanged: `abacus` is always ready, `visualization` and `linear` as `standing.ts` has them. Size is not a kind and has no standing; "not yet" rides on the level:

```ts
// parts/kind.ts — LevelInfo gains two optional, kind-blind fields
export interface LevelInfo {
  level: number; of: number; label: string; labels?: readonly string[]
  /** A line the panel shows under the label: how the level moves, or why it does not yet (N6) */
  note?: string
  /** The highest level a grown-up's Harder may set, when below `of` (a cap); absent = `of` */
  max?: number
}
```

- **`level()` for the three presentations** (`arithmeticPlanner.level`, today `null` for them, `planner.ts:659-664`): with the flag off, `null` (nothing changes anywhere). With it on, always a `LevelInfo`: `level` from N1, `of: SIZE_STEPS`, `label: sizeLabel(level)`, `labels`, `max: cap`, and `note`: C86 when stretching; C87/C88 when not ready; C89 at the top; C90 when the Abacus cap bites (`cap < SIZE_STEPS` because of rods, and `level === cap`); C91 when Visualize or Linear stand at Abacus's level.
- **The trace** (`summary.composition.parts[].level`, A28.9) carries that `LevelInfo`, note included, so `get_practice_plan` shows, per part, the size level and why it is or is not stretching. The stored part's `size` says what was built. No new trace field.
- **Standing's `code` list** is unchanged; nothing sits out because of size.

## N4. The generator: wide terms within budget

**Measured (this worktree, 2026-11-29, `generateSingleProblemWithDiagnostics` as today, terms 3–5, 100 attempts, cache cleared per run; a temporary test, deleted).**

| Allowed skills | 2-digit, ms/problem | 3-digit | 4-digit |
|---|---|---|---|
| all six `basic.*` | 4.9 | 58.2 | 889 |
| basic + five complements (add and sub) | 3.3 | 58.7 | 733 |
| everything incl. ten complements | 3.9 | 62.8 | 1,083 |

Simulations per 20 problems: ~7,000 at 2 digits, ~87,000 at 3, ~140,000 for 3 problems at 4. One simulation (`analyzeStepSkillsMemoized`, cold) costs 6 µs at 2 digits, 12 µs at 3, 17 µs at 4. Of random (running value, term) pairs, the share whose step uses only the allowed skills: basics only 18 % / 9 % / 4 % at 2 / 3 / 4 digits; basic + five 29 % / 16 % / 9 %; everything 100 % for addition, ~50 % for subtraction (the rest would go negative).

**Decision: sample, do not enumerate.** Enumeration is the ×10 per digit (`collectValidTerms`, `problemGenerator.ts:889-898`); a stretch slot at 3 digits would cost 60 ms, at 4 digits a second each. Sampling `K` candidates a step costs `K × 2 × simulation`: at 3 digits with K = 120, about 3 ms a step, 15 ms a problem (5 terms), with about 10 valid additions and 10 valid subtractions expected even for a basics-only kid (9 %); at 4 digits with K = 200, about 7 ms a step, 35 ms a problem, 8 + 8 expected. These are derived from the measured rates; PR 1's benchmark measures them directly (N9.1). A narrow solid set at an awkward running value (789 with basics only: 5 valid additions in 999) is covered by subtraction, which every solid set has (the basics stage is all six, and the frontier needs the whole stage).

```ts
// utils/problemGenerator.ts — ProblemConstraints gains
export interface ProblemConstraints {
  …
  /** The first term's own range (a stretch problem's wide lead); absent = numberRange */
  firstTermRange?: { min: number; max: number }
  /** Draw this many candidate terms at random (uniform, with replacement, then deduplicated) per sign instead of enumerating numberRange; absent = enumerate */
  sampleCandidates?: number
}
```

- `generateSequence` passes the term index to `findValidNextTermWithTrace`, which passes it to `collectValidTerms`; the range for term 0 is `firstTermRange ?? numberRange`, for the rest `numberRange`. With `sampleCandidates` set, `collectValidTerms` draws `K` terms per sign (`min + floor(random() × (max − min + 1))`), deduplicates, and runs `processTerm` on each, exactly as the enumerating loop does; steps 2 to 5 of `findValidNextTermWithTrace` are untouched, so the preference for target skills, the inverse filter and the uniform pick stay. **The enumerating path makes no new random call**: the draws happen only on the sampled path, before the step-5 pick. The golden plan (N9) is the proof.
- `lib/curriculum/problem-generator.ts:116-121` maps `digitRange.min` to `firstTermRange: { min: 10 ** (min − 1), max: maxValue }` (today's min is 1 → `{ 1, maxValue }`: the same as `numberRange`, and the generator treats an equal `firstTermRange` as absent, so today's constraints give today's problems) and copies `sampleCandidates`.
- **No column notion in the budget.** A step's cost is the sum over its distinct skills (`skillComplexity.ts:170-180`); the simulation of a wide step emits one skill per column move it needs, so a term that needs three different complements costs three, and one that needs the same complement in three columns costs one. That is the right order: the second is one idea applied thrice. Solid skills have confident BKT at high `pKnown`, so their multiplier is near 1.0 (`BKT_INTEGRATION_CONFIG.minMultiplier`); three distinct ten complements cost about 6 against the max of 7 on the abacus and 5 in Visualize. Measured before release on the census kids' solid sets (N9.4): the share of stretch slots whose sampled candidates all exceed the budget. If it is material the first change is K, the second the stretch slot's max; a column factor would double-count what the per-column skills already say.
- **Fallback, never a failed session.** `generateProblemFromConstraints` throws `ProblemGenerationError` after 100 failed attempts. For a stretch slot the builder catches it, rebuilds the slot as a `focus` slot with the part's focus constraints and no `stretch`, and counts it in the part's `size.stretch.count` (what was actually built) and in a debug line. A part whose every stretch slot fell back is written without `size` when its level is 1.
- **Not changed**: `maxSum`/`minSum` stay unused; `analyzeStepSkills` and the unified step generator are the only judge of a wide step's skills (no column-wise re-derivation).

## N5. Caps: rods, and Visualize and Linear behind Abacus

> **Corrected 2026-11-29 (the groundwork's review):** the kid's own rods are NOT a new column. They are the existing `player_abacus_identity.columns` (migration 0138; Abacus Studio's saved "my abacus", 1–21, written by an explicit save through `PUT /api/players/[id]/abacus-identity`). `abacusRodsOf(playerId)` = that row's `columns` when the kid has one, else the account's `physical_abacus_columns`, else 4. Wherever this file says `players.abacus_rods`, read that record; a grown-up changes it in Abacus Studio.

> **Amended 2026-11-29, the owner's answer:** rods are per kid, not per account (his two kids share an account; one abacus has 4 rods, the other 17). `abacusRodsOf(playerId)` answers the kid's own `players.abacus_rods` when set (a new nullable column, built in the groundwork pull request), else the account's `physical_abacus_columns`, else 4. Where the text below says the cap never bites or points a grown-up at Settings → Abacus, read: the cap is the kid's own, and the line points at the kid's own setting.

```ts
// lib/curriculum/abacus-rods.ts (server leaf; the one home for "rods this kid may use"; multiply/divide and counting-by read it too)
export const DEFAULT_ABACUS_RODS = 4
/** The rods of the physical abacus of the account the player belongs to: abacus_settings.physical_abacus_columns of players.userId; DEFAULT_ABACUS_RODS with no row */
export async function abacusRodsOf(playerId: string): Promise<number>
/** The widest term that still leaves a rod for the answer */
export function widestTermDigitsOf(rods: number): number          // rods − 1, at least 1
// parts/kind.ts — KidFacts gains
export interface KidFacts { …; /** rods of the kid's abacus (N5), published by arithmetic */ abacusRods?: number }
```

- **What the setting is, honestly.** `physical_abacus_columns` was added for the camera reader ("for vision detection", `db/schema/abacus-settings.ts:69-70`); in production it is 4 in 1,571 of 1,571 rows: nobody has set it. It is per account, not per kid. So the cap reads it as *the only number we have*, not as a fact about the kid's abacus, and never silently. The Abacus cap level is `capAbacus = max(1, count of SIZES[i] ≤ widestTermDigitsOf(rods))`: with 4 rods and `SIZES = [2, 3]` the cap is 2 = `SIZE_STEPS`: **it does not bite for anyone in the first release** (3-digit terms, answers to 7,992, fit four rods). It bites at 3 rods or fewer (no account today) and at the third step (N10). When it bites the Abacus panel's note is C90, pointing at the setting; a grown-up changes the setting and the next build reads it. Nothing moves by itself.
- **Visualize and Linear.** `capHead = levelAbacusFromHistory` — `nextLevel(sizeLevelSessionsOf(rows, 'abacus'), 1, SIZE_STEPS)` with **no nudge**: a Harder on Abacus lifts the head only once an Abacus session has actually run wider, and an Easier on Abacus does not pull the head down (owner question Q1: whether a plan with no Abacus part should be held at 2 digits for ever, which this rule does). Their level is `min(nextLevel(own history, 1, SIZE_STEPS, own nudge), capHead)`; they stretch only while `level < capHead`. So the head trails the beads by a width and can catch up to it, never pass it. Linear is not capped by Visualize (the owner named Abacus only).
- **`KidFacts.abacusRods`** is published by arithmetic from the leaf (both of its loads read it once) so Set the abacus (K11, A34.3 "capped by the columns the kid's abacus has") reads it as a fact and imports nothing. Multiply/divide, in arithmetic's own folder, import the leaf.

## N6. What a family sees

- **The kid, during the part:** a wider problem, drawn by the same card. Its dot is the Challenge colour it already has as a challenge slot; no new mark mid-item (a badge on the problem is the first cut, Q4). The vertical and linear layouts, the keypad, the dock abacus and the help overlay take 3-digit terms and 4-digit answers today (the reading); PR 3 photographs them at 390 and 1180 wide and fixes what wraps.
- **The summary and browse:** a stretch problem's card carries a small tag C92 `Wider` beside its Challenge label (new bundle; the previous bundle shows the Challenge label alone). The "Perfect!" rule and the misread list are unchanged: a missed stretch problem is listed as any miss.
- **No end-of-part line.** The level moves when the next session is built, by the server; the session that earned it does not know. The next start screen's panel shows it.
> **Amended 2026-11-30 (PR 3's review).** A `note`, when the kind sends one, is the kind's whole account of how its level moves and **replaces** the panel's fixed line ("Moves up by itself after 9 right out of 10."), rather than sitting under it; a kind that sends no note keeps the fixed line exactly as before. The note is about the level the server reported, so a different level a grown-up just chose shows no note (and so the fixed line) until the refetch after the save; a chosen level above the panel's cap (`max ?? of`) shows the server's own level, label and note instead.

- **The start screen (K6b's `PartPanel` → shared `LevelPanel`)**, for Abacus, Visualize and Linear with the flag on: `LEVEL n OF 2`, Easier, Harder, the label (C85), and under the panel's fixed line a `note` (new, kind-blind, `LevelPanel` draws `LevelInfo.note` when present). Harder is disabled at `level >= (max ?? of)`. One line, plain words, for each state:
  - stretching (C86): `Every fifth problem or so reaches into 3-digit numbers. Nine right out of ten makes that the usual size.`
  - not ready, skills (C87): `Wider numbers open when ${frontier.name} are practiced and mastered. ${solidCount} of ${total} there.`
  - not ready, length (C88a / C88b): `Wider numbers open once problems of five or more numbers go well. ${count} of 10 so far.` / `… ${right} of the last 10 right; 9 needed.`
  - at the top (C89): `The widest numbers this practice has.`
  - rods (C90): `Numbers wider than ${digits} digits need an abacus with more than ${rods} rods.` (Amended 2026-11-30: Abacus's `LevelInfo` carries `rods: { count, saved }` and the level panel draws the kid's rods with a grown-up's control to set them under the note, so the note no longer says where to change them.)
  - behind Abacus (C91): `Visualize goes wider once Abacus has.` / `Linear goes wider once Abacus has.`
- **Settings.** `abacus` and `visualization` gain `settings: { defaults: {}, parse: parseSizeSettings }`; `parseLinearSettings` accepts `level` beside `abacus`. `parseSizeSettings(value)` answers `{ level }` for a well-formed nudge (`parsePacedSettings`' rule with `SIZE_STEPS`), `null` for anything else, **and `null` for an object with no `level`**, so `canonicalize` writes no `settings: {}` on a part that has none (A30 (14) compares canonical plans for Start's reuse). A nudge saved with the flag off is kept and ignored until the flag is on.
- **Nothing for a kid whose flag is off**, and for a kid whose plan has only Flash, Listening, Read the abacus or Friends.

## N7. Evidence

- A stretch try is an ordinary arithmetic try: `snapshotOf` stores the top-level snapshot (`problem`, `skillsExercised = problem.skillsRequired`, `studentAnswer`) as today and `evidenceOf` answers `{ skills, presentation }` (`server.ts:88-96`). BKT, the dashboard, the skill speeds, the pace, the song and `widestAnswerDigits` read it as they read any try. The owner asked for problems "according to their skill and accuracy levels like we do with other problem types"; counting them is that.
- **Care, named.** (1) A miss on a wide problem is most often a place slip, and BKT books it against a solid skill; the solid set can shrink for a while and a reinforce slot may target that skill. Self-correcting, visible in the dashboard; the census after release (N9.4) reports solid-set changes on the kids who stretched. (2) Wide problems take longer; the pace (`getPaceAssessment`) rises a little and the next part has slightly fewer problems; a part with one in five wide runs a few per cent over its estimate (no change to `secondsPerItem`; measured after release). (3) `widestAnswerDigits` rises to 4 for a kid working 3-digit terms, which places Read the abacus at 4 columns: right.
- The ladder itself reads only `payload.size` on first tries: it never reads the skill model (document §7).

## N8. Flag, wire, storage, old tabs, release order

- **Flag** `practice_kinds.number_size`, seeded off by a migration in PR 2 (`INSERT OR IGNORE`, as `0151` did for the four kind flags), config `{ "stretchShare": 0.2, "minTerms": 5 }`, read in both of arithmetic's loads beside `FLASH_FLAG`. With it off: `level()` is `null` for the three presentations, no history is read for it, no stretch is built, no `size` is written: today's bytes.
- **Wire, additive only**: `ProblemSlot.stretch`, `ProblemConstraints.sampleCandidates` and the meaning of `digitRange.min`, `SessionPart.size`, a stretch try's `payload.size`, `LevelInfo.note` and `LevelInfo.max`, `KidFacts.abacusRods`. A tab on the previous bundle: ignores `stretch`, `size`, `note`, `max`; draws a stretch slot as a Challenge problem (its purpose); shows wider numbers in layouts that are dynamic; records tries through `record_try`, and the server writes `payload.size` from the slot whatever the tab sent, so the ladder reads an old tab's session correctly. A watcher on the previous bundle sees the problem as any problem. The previous bundle's `LevelPanel` shows no note and enables Harder up to `of`; a nudge above the cap is clamped by the planner (`min(level, cap)`), so it does nothing harmful.
- **Stored about the kid: nothing new.** Levels are read from the tries. The one write is the grown-up's nudge in the plan part's `settings`, as for every ladder.
- **Release order**: PR 1 (generator, inert) → PR 2 (server, flag off) → PR 3 (browser). Each leaves main releasable; a tab from before PR 3 with the flag on is the "previous bundle" above.

## N9. Pull requests and acceptance

### N9.1 PR 1: the generator can sample a wide range (inert)

- *Scope.* `utils/problemGenerator.ts` (`firstTermRange`, `sampleCandidates`, the term index through `generateSequence` → `findValidNextTermWithTrace` → `collectValidTerms`); `lib/curriculum/problem-generator.ts` (the mapping of `digitRange.min` and `sampleCandidates`); `db/schema/session-plans.ts` (`ProblemConstraints.sampleCandidates`, the comment on `digitRange.min`); `utils/__tests__/sessionGenerationBenchmark.test.ts` (digits 3 and 4, enumerated and sampled, the three skill sets of N4, reporting ms/problem, simulations, and the share of steps with no valid candidate).
- *Acceptance.* **Random-call sequence**: with `Math.random` pinned (`SeededRandom`), 200 problems at today's constraints (`digitRange {1, 2}`, no `sampleCandidates`) give the same terms before and after the change, for each of the three skill sets. **Golden plan** full matrix (`GOLDEN_PLAN_FULL=1`, `golden-plan.test.ts` and `golden-plan-ramp.test.ts`) with all three snapshots untouched. **Sampled**: `digitRange {3, 3}` with `sampleCandidates 120` gives, in 200 problems per skill set, a first term ≥ 100 every time, every step's skills within the allowed set, no `ProblemGenerationError` for the basics-only set; the benchmark reports ≤ 25 ms a problem at 3 digits and ≤ 60 ms at 4 on a laptop (the derived numbers of N4 are 15 and 35; the acceptance leaves room; if the measured number is over, K is lowered and the yield re-checked before PR 2). **Unit**: `firstTermRange` equal to `numberRange` is treated as absent; dedup of sampled candidates (a range of 3 values with K = 120 gives at most 3 candidates per sign); `digitRange.min` 1 maps to today's `numberRange`.

### N9.2 PR 2: the size level on the server (flag off)

- *Scope.* `lib/curriculum/abacus-rods.ts` (new leaf); `parts/kind.ts` (`LevelInfo.note`, `LevelInfo.max`, `KidFacts.abacusRods`); `parts/arithmetic/size/` (new: `levels.ts`, `entry.ts`, `history.ts`, `settings.ts`, `build.ts` — the stretch slots and the fallback); `parts/arithmetic/plan.ts` (`buildSessionPartAsync` takes an optional `stretch: { digits, count, constraints }` and appends the slots; the shuffle rule with `shufflePurposes` off); `parts/arithmetic/planner.ts` (the flag and its config, `abacusRodsOf`, the solid set and the entry per presentation, `level()` for the three presentations, `size` on the part, `facts.abacusRods`); `parts/arithmetic/server.ts` (`snapshotOf` writes `payload.size` for a slot with `stretch`); `parts/arithmetic/presentations.ts` (settings for `abacus` and `visualization`; `parseLinearSettings` with `level`); `presentations/paced/history-query.ts` (read when this flag is on too); `db/schema/session-plans.ts` (`ProblemSlot.stretch`, `SessionPart.size`); a migration seeding the flag off; `lib/mcp/tools.ts` description of `get_practice_plan` names the size level; `scripts/number-size-census.ts` (N9.4). Kind-folder and kind-blind gates: `abacus-rods.ts` is a leaf like `session-history.ts`; the new folder is inside `parts/arithmetic/`.
- *Acceptance.* **Golden plan, flag off**: full matrix, snapshots untouched. **Golden plan, flag on, not ready**: the same matrix run once more with the flag on (a test-only switch in the ephemeral database): every seeded profile that `sizeEntry` answers not-ready for all three presentations (the recording's own list, asserted non-empty) gives **byte-identical part and slot lines** to the flag-off recording; what differs is only `summary.composition.parts[].level` (now a `LevelInfo`) and nothing else in the stored plan. A seeded profile the entry answers ready for (the recording lists which; Advanced is expected, A30 (11) made its answers right on some runs, so the test seeds it deterministically ready) gets `round(0.2 × n)` slots with `stretch.digits 3`, `purpose 'challenge'`, a first term ≥ 100 in each, every term < 1000, every skill of every step in its solid set, `size: { level: 1, digits: 2, stretch: { digits: 3, count } }` on the part, and an Abacus part under 3 rods gets none and `size` absent. **Entry** (`entry.test.ts`): no solid skills → C87 with the frontier's progress; solid skills and 6 long problems → C88a `6 of 10`; 10 long problems 8 right → C88b; 10 long problems 9 right → ready; `minTerms 0` → ready with no long problems; per presentation (ready on `abacus`, not on `visualization` from the same history). **History** (`history.test.ts`): a session with no `payload.size` try is skipped; the level is the first stretch try's; a session on the previous bundle (client payload without `size`) still counts because the server wrote it. **Ladder** (`planner.test.ts`, on the ephemeral database): 9 of 10 stretch right → level 2 and `stretch: null` (the top); 5 of 10 → stays 1 (the floor); Visualize at level 1 with Abacus at 1 → `max 1`, no stretch, C91; Abacus moved to 2 by history → Visualize stretches; Abacus nudged to 2 with no session since → Visualize does not; a nudge restarts the window. **Settings**: `parseSizeSettings({})` is null; `{ level: { level: 2, at } }` parses; `{ level: { level: 3, at } }` is refused; Linear keeps `abacus` and gains `level`; `canonicalize` writes no `settings` on an Abacus part without a nudge. **Fallback**: a solid set the generator cannot build wide with (a planted set) gives focus slots in the stretch slots' places and a session that starts. **Rods**: `abacusRodsOf` answers the account's setting and 4 with no row; `widestTermDigitsOf(4) === 3`. **Recorder** (`server.test.ts`): a stretch try's stored payload is `{ kind: 'arithmetic', size: { level, digits } }` whatever the client sent; an ordinary try's is `{ kind: 'arithmetic' }`. **Conformance**: the suite with the real kind unchanged. **Golden replay** unchanged.

### N9.3 PR 3: what the family sees

- *Scope.* `components/practice/start-screen/LevelPanel.tsx` (`note`, `max`); `start-screen/PartPanel.tsx` (passes them; `shownLevel` keeps a nudged level at or under `max`); `DetailedProblemCard.tsx` and the browse card (C92 on `slot.stretch`); photographs of a 3-digit vertical Abacus item, a 3-digit Linear item, the dock abacus and the help overlay at 390 and 1180 wide; the dev route gains a preset `number-size` (an Abacus part at level 1 with two stretch slots, `size` written) and a `sizeLevel` option for a debug kid.
- *Acceptance.* `LevelPanel` renders the note and disables Harder at `max`; a part without `note`/`max` renders as today (K7's and K8's panels unchanged, their tests green). `SummaryStretchCard.test.tsx`: a stretch problem's card shows `Wider`; an ordinary challenge card does not. e2e `number-size-part` (flag on, dev preset): the kid answers a stretch problem; the stored try's `payload.size` is the server's; the summary shows the tag; the start screen afterwards shows `LEVEL 1 OF 2` and C86. Flag-off e2e unchanged.

### N9.4 Before the flag goes on: the census over the real kids

`scripts/number-size-census.ts`, read-only against the production database copy, prints one row per real kid per presentation: solid skills (count, frontier name, `solidCount of total`), the length window (`right of count` long problems), `sizeEntry`'s answer with its code, the kid's current term range (the newest completed session's `termCountExplanation.finalRange`), `widestAnswerDigits`, rods, and the Abacus level the history gives (1 for all today). The owner sees who would be offered stretch tomorrow, who is held back by which rule, and that no kid is held by rods. The flag goes on on his word. After a week on: the same script adds, per kid who stretched, the stretch window (`right of count`), the level, the share of stretch slots that fell back, the solid set's change, and the part's run time against its estimate.

## N10. Risks, cuts, follow-ups

- **Risks.** (1) The length rule locks out a kid who handles width: the census shows it before the flag; `minTerms` is a flag edit. (2) The step up makes ordinary problems harder than the stretch was (N1): Easier is one tap; Q2 asks whether the ladder should read the ordinary problems too. (3) BKT misreads a place slip as a skill miss (N7): visible, self-correcting, measured. (4) The budget rejects most sampled candidates for some solid set: the fallback keeps the session; the census measures the fallback share; K and the stretch max are the knobs. (5) A 3-digit vertical problem wraps on a narrow phone: PR 3's photographs. (6) Bouncing between levels 1 and 2 every few sessions for a kid at the edge: the shared ladder's known behaviour (Flash has it); a nudge settles it.
- **Cut first**, in order: the `Wider` tag (PR 3's card change); the length rule (`minTerms: 0`); Visualize and Linear (Abacus alone first: with their cap behind Abacus they cannot stretch before Abacus has moved anyway, so cutting them from PR 2 costs nothing in the first weeks).
- **Follow-ups, not in these PRs.** The third step, `SIZES = [2, 3, 4]`: needs `numberToClipIds` to say numbers to 99,999 (the clips exist: `number-12` … `number-thousand` …), and the owner's answer on rods (Q1 below; the setting is 4 everywhere and means nothing yet; a store soroban has 13 or more, his printed kits have 4). A ladder that also reads the ordinary problems at the current width (Q2). Flash and Listening at 3 digits (their own ladders; `PacedItemView` `MAX_DIGITS = 4` would move).

## N11. Questions for the owner (plain words)

- **Q1. Rods.** How many rods do the kids' abacuses have? The app's setting says 4 for every family because nobody has ever changed it. With 4 the first two widths work; 4-digit numbers need 5 or more. Should the settings page ask families this plainly, or should we assume a full soroban unless told otherwise?
- **Q2. Going back down.** The size moves up when the stretch problems go well. Should it also move back down by itself when the ordinary problems at the new width go badly, or is Easier enough for that?
- **Q3. Length of a stretch problem.** A stretch problem has as many numbers as the kid's other problems. Would you rather it had fewer (the shortest the kid gets), so width is tried on short problems first?
- **Q4. A mark for the kid.** A wider problem looks like any other while the kid works it; it is tagged `Wider` only in the summary afterwards. Do you want the kid to see a mark on it while it is up?
- **Q5. No Abacus in the plan.** A kid whose plan has no Abacus part stays at 2-digit numbers in Visualize and Linear, because they never go wider than Abacus. Is that what you want, or should the head be allowed to go wider on its own when there is no abacus part?

## N12. What this did with the research note (`research-curriculum-order.md`)

- **Adopted**: length before width, as a second entry condition at the first exam's length (5 numbers), measured on the kid's own problems with the ladder's own marks (N3); mixed width in a stretch problem, Zenshuren's "2–3 digit" shape (N0.3, N2), which also raises the generator's yield (N4).
- **Not adopted**: Nissho's literal order (width only after 10-number problems): our ceiling is 8 numbers; and every grade's widths grow in all three presentations together, which here the Abacus-first cap replaces, because the owner's rule is that the head never goes wider than the beads.
- **For the other writers**: `abacusRodsOf` / `widestTermDigitsOf` in `lib/curriculum/abacus-rods.ts`, and `KidFacts.abacusRods` (N5).
