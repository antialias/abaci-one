# Multiplication and division on the soroban: build spec (draft, 2026-11-29)

Status: **draft for the owner.** Three new practice kinds, written to the shape of plan-of-record A34/A36 and
built the way K7–K10 were (a folder, three registry lines, a flag off by default, recorded not counted). The
pedagogy is `research-multiply-divide-method.md` and `research-curriculum-order.md` in this folder; where this
spec departs from the sources it says so and why (D7, D11).

**Names and screens accepted by the owner, 2026-11-29 ("yes these are good"):** *Times tables*, *Multiply*
and *Divide* (kind ids `times_tables`, `multiply`, `divide`), and the six screen concepts in
`../design/multiply-divide/` (1 multiply, 2 divide with a remainder, 3 a wrong answer names the slip, 4 the
problem comes back with Show me, 5 one step of Show me, 6 times tables against the clock). The concepts are
the layout spec for the browser work; in picture 5 the beads are a sketch (the real picture is `HelpAbacus`,
bead-exact), and picture 6's keypad also has Backspace. Nothing else in the app is renamed.

**The owner's words** this answers: "abacus multiplication and division drills"; "look up online how it's taught
using soroban pedagogy"; "Order: all at once, but we make the problems according to their skill and accuracy
levels like we do with other problem types."

Numbering: decisions **D**, interfaces **I**, ladders **L**, copy **TT/MU/DV/SH**, acceptance **T**, pull
requests **PR**. A builder or a reviewer cites these.

**Checked against the code and amended by the coordinator, 2026-11-29** (each is in place below):
1. Divide's rod need is exact per problem (k + 1 when the divisor is bigger than the leading digits), which
   gives a 4-rod abacus one more level: Divide has **ten** levels (L3 level 8 is new).
2. The help draws with the shared `HelpAbacus` (`components/practice/HelpAbacus.tsx`). Arithmetic's
   `PracticeHelpOverlay` lives in arithmetic's kind folder and no other kind may import it.
3. All three kinds are `autoPause: false`. That flag's only reader is `isSelfPacedTry`
   (`parts/presentations.ts:45`); the auto-pause timer itself is arithmetic's own
   (`useProgressiveAssistance`). So these tries are out of every pace reader with **no host rule added**
   (the draft's `pacedTries` change is dropped), and Multiply and Divide carry their own idle pause (§10).
4. The generator takes an injected `random: () => number`, as `friendsItems` does
   (`parts/friends/plan.ts:27`); there is no plan-id seed and no `PlanSpec.seed`.
5. The skill filter reads the product steps only (`add`, `subtract`, the add-back). `set`, `clear` and
   `quotient` put a digit on an empty rod or take a whole digit off and are not filtered: a `clear` is a
   subtraction to the bead engine, and the draft's filter would have refused every Multiply problem for a
   kid whose allowed set held addition skills only.
6. `quotient-too-high` is `quotient === q + 1`, and rod-off is tested first (§9): the draft's test also
   matched every rod-off answer, so neither would ever have been named.
7. The score no longer reads the kind's own misses (a missed 23 × 47 does not say which table line slipped).

**Amended from PR 1's review, 2026-11-30** (the code is the record; the sections below are not rewritten):
8. **The estimate as built.** In `first-digit` mode a quotient digit is
   `min(9, floor((10·rod[p+1] + rod[p+2]) / f₀))`, read off the two rods right of the quotient rod. It never
   under-shoots (tested over every 2-digit ÷ 2-digit). When the window is smaller than the divisor the digit
   is 0 and the step says DV-Q3 ("this answer rod stays 0"): no guess, no revise, so no digit is ever
   revised to 0 (164 ÷ 15 is tested board by board).
9. **Revisions belong to the generator, and T3 is corrected.** The engine revises as often as the estimate
   needs: up to 5 times on one digit for a divisor in the teens (90 ÷ 19), up to 2 for a first digit 2–9;
   a 3 ÷ 2 problem revises up to 9 times over its two digits (850 ÷ 19). The generator keeps each level's rule: level 6 none, level 7 exactly one,
   level 10 at most one. Level 6 is a `first-digit` level too, so "estimate exact" can be filtered.
10. **Divide's allowed skills** include Multiply's three addition skills: a give-back is an addition.
11. **Multiply 5 means carries.** Level 5 is the 2 × 1 problems with at least one carrying `add` step (a
    `tenComplements.*` or `advanced.cascadingCarry` skill), level 4 those without; the two are disjoint (the
    draft's 16 × 4 does not carry and is level 4's). `multiplySkillFit(allowed)` (`parts/soroban/levels.ts`) is
    4 when the allowed set holds no `tenComplements.` addition skill, else 8; the Multiply kind caps its
    ladder at `min(fit(rods), multiplySkillFit(allowed))` and says so in the panel's note. When no carrying
    problem passes the kid's skills, any carrying one is taken and marked `relaxed`.
12. **The generator fits and never throws.** The level is clamped into 1 … the levels that fit (for Multiply
    also `multiplySkillFit`); a level that is not a number is 1; every item has `rodsOf(problem) <= rods`;
    when not even level 1 fits, the part has no items. An item a fallback took is marked `relaxed`.
13. **The slip tie.** An answer that is both one rod off and a one-digit product put down without its 0
    (2 × 3 typed 60; 20 × 3 typed 600) names `leading-zero`, the likelier story at those levels.
14. **"Lean to the easier half" (§5) is not built**: the score defines no easiness.
15. **The help's picture** is the board's rightmost `max(rodsOf(problem), 4)` rods, at most 9, the left edge
    faded when the board is wider; it takes no `abacusRods`.

**Amended from the real-kid readout (§4.4, T20), 2026-11-30:**
16. **The gates read learned skills, not Linear's members.** The readout showed kids with long histories
    at "not yet, 1 of 3" for Multiply (and Divide the same): `solidSkillIds` was the explanation's
    `readyBeforeVetoSkillIds`, Linear's MEMBERSHIP test (mastery + volume + recent accuracy over the last
    15 problems holding the skill). Every problem holds `basic.directAddition`, so its "recent accuracy"
    is the kid's accuracy on whole, harder problems (0.53 for a kid at pKnown 0.995 over 800
    opportunities, far past Basic). Membership answers "may this skill go into number sentences"; the
    gates ask "does the kid know these bead moves", which is the frontier's requirement, per skill. The
    explanation now carries `learnedSkillIds` (every skill in practice with real evidence meeting the
    policy's frontier requirement, mastery + volume by default, whatever its stage or the frontier), and
    the fact is renamed `KidFacts.learnedSkillIds` (`solidSkillIds` below reads as it); the generator's
    `ProblemInputs.solid` is `learned`, and the dev route's `facts.solid` is `facts.learned` (the old name
    still read). It contains Linear's set whenever the frontier requirement is no stricter than
    membership (the default). The gates' sentences are unchanged. Number size keeps its own
    `solidSkillIds` (the membership set, right there). Risk 3's `practiceLevel: 'visual'` fallback is
    superseded by this.

---

## 0. In one paragraph

Three tiles behind three flags. **Times tables** is a keypad fact drill like Friends (the kuku 2×2 … 9×9, by
table, then mixed, then against a clock); it needs nothing and feeds the other two the facts the kid knows.
**Multiply** is the standard Japanese school method with only the multiplicand set on the rods (the screen
holds the multiplier), eight levels in the ministry's order from 2×3 to 72×68. **Divide** is shojoho with only
the dividend set, ten levels from 6÷2 to 552÷24, remainders from level 2. The kid works on the physical
abacus and types the answer. Each problem's bead work is a list of additions and subtractions on one board
number, so the existing bead-move analysis says which complements it needs; the generator chooses problems
whose table lines the kid knows and whose bead moves the kid has solid or is practising. The same step list is
the help: rod by rod, with the table line said the way the sources say it, tested against every worked
example in the research. Entry is per skill and per fact, never one bar. Every ladder is bounded by the rods
the kid's own abacus has (`KidFacts.abacusRods`); a 4-rod abacus reaches 1×2, 2-digit ÷ 2-digit and
315 ÷ 7 with the whole method inside, a 17-rod soroban climbs every level, and a grown-up opens a capped ladder by saying
how many rods the kid's abacus has, in the setting that already holds it.

---

## 1. Decisions

- **D1 Three kinds, one family.** `times_tables` (presentation `quickfire`), `multiply` (presentation
  `abacus`), `divide` (presentation `abacus`). All three `family: 'abacus'`, as Friends is (A34.1): the table
  is what the kid recites while multiplying on the rods, and a fact drill beside its abacus kind joins it with
  no game between (readiness §5). Registry order: Times tables, Multiply, Divide. A separate table tile, not
  Multiply's first levels: the drill has no abacus, its own pace (5 s a fact) and its own ladder, and a kid who
  knows the tables from school must not run it inside every Multiply part.
  Amended 2026-11-30: presentation ids are unique across kinds: `tables`, `multiply`, `divide` (readers
  look a presentation up by id alone; `parts/__tests__/presentations.test.ts` checks no id has two kinds).
- **D2 Division facts are not a level of the table drill.** The sources drill the kuku only; in shojoho the
  kid says the *multiplication* line ("4・7 28") after estimating. Divide's levels 1–2 (one-digit quotient,
  6÷2, 28÷7, 7÷2) are the division-fact drill, on the abacus, where the method begins.
- **D3 Only the first number is set on the rods.** Multiplicand only (片落とし); dividend only. The sources'
  reason for a beginner to set the multiplier is to keep it in view; here the problem stays on the screen
  the whole time. This halves the rods a problem needs (23 × 4: 4 rods instead of 7; 23 × 47: 5 instead
  of 9) and is what makes a 4-rod abacus useful at all (§3). A kid with more rods may set the second number
  if they like; nothing checks the board.
- **D4 The board is one number.** Every step of either method is `board ← board ± d × 10^x`: setting the
  multiplicand, adding a two-digit partial product at its rods, clearing a used digit, setting a quotient
  digit, subtracting a product. So the help and the skill analysis both run on
  `generateUnifiedInstructionSequence(before, after)` and `analyzeStepSkills(before, delta)`
  (`utils/unifiedStepGenerator.ts`, `utils/problemGenerator.ts:243`), unchanged. No new bead engine.
- **D5 Clear-after in the help; nothing to accept.** The help clears a multiplicand digit after its last
  product (Kojima, Heffelfinger, the Otaru pseudocode). The app judges the typed answer only, so the
  ministry's clear-first order needs no acceptance rule. (Camera reading of the board, when it comes,
  would need to accept both.)
- **D6 Server judges; the browser checks optimistically** for display, as every kind. The answer for
  Multiply is a number; for Divide `{ quotient, remainder }` (I9).
- **D7 Ladders are rod-monotone.** The ministry teaches 3×1 before 1×2 and 3÷1 before 2-digit divisors.
  Here 1×2 comes before 3×1 and 2÷2 before 3÷1, because 1×2 and 2÷2 fit 4 rods and 3×1, 3÷1 need 5: the
  rod cap is then a prefix of each ladder, and a 4-rod kid climbs to the last level that fits. Every other
  step keeps the ministry's order. The swap is small (both are "the next thing after 2×1"), and 1×2 teaches
  the second-multiplier-digit shift that 2×2 needs. A 3-digit dividend whose first digit is smaller than
  the divisor (315 ÷ 7, 240 ÷ 6) needs only 4 rods (§3.2), so it is its own level, Divide 8, ahead of the
  two 5-rod levels.
- **D8 Entry per skill and per fact.** Multiply opens on three named addition skills being solid (each by
  the per-skill test Linear and Flash already use); Divide opens on Multiply's level plus three named
  subtraction skills. Times tables is always ready. No rule reads an overall accuracy (§4).
- **D9 Problems from the kid's skills and facts** (§6): a candidate's every step must use only skills the kid
  has solid or in practice; candidates are scored toward the practising skills; table lines the drill shows
  shaky are avoided; unseen lines are allowed (the tables are assumed known at school, as the sources
  assume). Deterministic under an injected random source (§6.1).
- **D10 Recorded, not counted** (`evidenceOf` null), as K7–K10. The partial-product additions are genuine
  complement evidence, but a wrong typed answer cannot be attributed to a bead move rather than a table or
  placement slip, and counting only right answers would bias BKT. Recommendation: revisit when the camera
  reads the board (§10).
- **D11 Rods are the kid's own, read through one helper, never changed by the app.** The owner's two kids
  share one account: one abacus has 4 rods, the other is a 17-rod soroban. The kid may use
  `KidFacts.abacusRods` rods, from `abacusRodsOf(playerId)` (`src/lib/curriculum/abacus-rods.ts`, the
  groundwork PR: the kid's saved `player_abacus_identity.columns` when there is one, else the account's old setting, else 4). Both ends
  must be good (§3.3). A capped ladder tells the grown-up, in the part's panel, where to say how many rods
  the abacus has (§3.4).
- **D12 One layout for everyone: the screen holds the second number.** A 17-rod kid could set the
  multiplier and divisor at the left as the school's beginners do; the app teaches the one layout anyway, so
  the two kids' steps look the same on both abacuses, the help has one picture to draw, and a kid moving
  between abacuses relearns nothing. Nothing stops a wide-abacus kid setting the second number at the left
  by hand (no product or quotient ever reaches those rods); the help neither asks for it nor draws it. If
  the owner wants the school's full layout offered on wide abacuses later, it is a second `layout` setting
  on Multiply and Divide, not a change to the engine (the board number is the same; the picture widens).
- **D13 One shared leaf, three kind folders.** `parts/soroban/` (added to the kind-folder gate's
  `NOT_KINDS`) holds the board, the kuku and the two step engines. No kind imports another's folder; facts
  cross through `KidFacts`.
- **D14 Least help first**: the step list with the shared `HelpAbacus`
  (`components/practice/HelpAbacus.tsx`) drawing each step's bead arrows (its `currentValue`/`targetValue`
  are the step's before and after, `columns` the rods drawn). Not arithmetic's `PracticeHelpOverlay`: that
  file is in arithmetic's kind folder. Speech, a live board read, idle-triggered help wait (§8.6).

---

## 2. Registration

| | Times tables | Multiply | Divide |
|---|---|---|---|
| kind / presentation | `times_tables` / `tables` | `multiply` / `multiply` | `divide` / `divide` |
| plan key | `times_tables:tables` | `multiply:multiply` | `divide:divide` |
| label | Times tables | Multiply | Divide |
| emoji (owner to confirm) | 🔢 | ✖️ | ➗ |
| family | abacus | abacus | abacus |
| startingMinutes | 2 | 4 | 4 |
| needsPhysicalAbacus | false | true | true |
| autoPause | false (own clock at levels 6–7) | false (own idle pause, §10) | false (same) |
| masteryMode | null | null | null |
| axes | layer `quickfire`, modality `symbolic`, abacusAvailable false, input `keypad` | layer `abacus`, modality `symbolic`, abacusAvailable true, input `keypad` | same as Multiply |
| sentence | TT1 | MU1 | DV1 |
| settings | `{ level?: Nudge }` | `{ level?: Nudge }` | `{ level?: Nudge }` |
| flag | `practice_kinds.times_tables` | `practice_kinds.multiply` | `practice_kinds.divide` |
| cursor | shared `retryRoundsCursor` (two retry rounds) | same | same |
| folder | `parts/times-tables/` | `parts/multiply/` | `parts/divide/` |

Each folder has `content.ts`, `presentations.ts`, `levels.ts`, `plan.ts`, `planner.ts`, `history.ts`,
`server.ts`, `browser.tsx`, `browser/{ItemView,ObserverView,TryCard,ItemCard,types}.tsx`, `__tests__/`,
exactly as `parts/friends/`. Registry lines: `registry.ts`, `planner-registry.ts`, `browser-registry.ts`.

---

## 3. Rods

### 3.1 The one helper (groundwork PR; this spec defines none of its own)

> **Corrected 2026-11-29 (the groundwork's review):** the kid's own rods are NOT a new column. They are the existing `player_abacus_identity.columns` (migration 0138; Abacus Studio's saved "my abacus", 1–21, written by an explicit save through `PUT /api/players/[id]/abacus-identity`). `abacusRodsOf(playerId)` = that row's `columns` when the kid has one, else the account's `physical_abacus_columns`, else 4. Wherever this file says `players.abacus_rods`, read that record; a grown-up changes it in Abacus Studio.

```ts
// src/lib/curriculum/abacus-rods.ts (server leaf, being built in the groundwork pull request)
export async function abacusRodsOf(playerId: string): Promise<number>
//   the kid's own player_abacus_identity.columns when the kid has a row (Abacus Studio's "my abacus"), else the account's
//   abacus_settings.physical_abacus_columns, else 4

// parts/kind.ts — published by arithmetic's planner from the leaf, as number-size.md N5 has it (one publisher)
export interface KidFacts { …; abacusRods?: number }
```

Three kinds read `facts.abacusRods`; none loads it (absent → 4, the leaf's own default). Every account held the old default 4 on 2026-11-29, so
a 4 is a default unless the kid's own column is set. The two other drafts in this folder use the same names.

The browser draws pictures from the same number: the session's facts are not on the client, so the part's
content carries `rods` (the value the server built with, I5/I7), and every picture reads the part.

### 3.2 What a problem needs

- Multiply, m-digit × n-digit, multiplicand only (D12): **m + n + 1 rods** (the answer's unit rod is the
  multiplicand's unit rod + n + 1; no product ever lands left of the multiplicand's leading rod).
- Divide, k-digit dividend, l-digit divisor, dividend only: **k + 2 rods when the divisor fits in the
  dividend's l leading digits** (the first quotient digit sits two rods left of the leading digit),
  **k + 1 when it does not** (one rod left): 84 ÷ 4 needs 4, 28 ÷ 7 needs 3, 315 ÷ 7 needs 4, 486 ÷ 2
  needs 5. The quotient's unit rod is the dividend's unit rod − (l + 1), which never reaches further.

`rodsOf(problem)` is the engine's (exact, the rule above); `rodsFor` in each ladder table (§5) is the most
any problem of the level's shape needs. `fit(levels, rods)` = the number of leading levels whose
`rodsFor ≤ rods`; by D7 that is a prefix.

### 3.3 Both ends

**A 4-rod kid.**
- Multiply levels 1–6 fit: 1×1 (one- and two-digit products), tens × 1, 2×1 without and with carries,
  1×2 (5×30, 3×46). Levels 7–8 (3×1, 2×2) need 5 rods.
- Divide levels 1–8 fit: one-digit quotients with and without remainder, tens ÷ 1, 2÷1 easy and hard, 2÷2
  round and plain, 2÷2 with a revised trial quotient (81÷27), and 3÷1 with a two-digit answer (315÷7).
  Levels 9–10 (3÷1 with a three-digit answer, 3÷2) need 5 rods.
- Times tables: all seven levels (no rods).
- The whole method is inside the prefix: placement, two-digit products with the leading zero, clearing,
  carries, the shift for a second multiplier digit, trial quotients and their revision. What is missing is
  width only. The level panel at the cap reads `LEVEL 6 OF 8` (Multiply) or `LEVEL 8 OF 10` (Divide) with
  Harder disabled and the note SH1 under it (§3.4).

**A 17-rod kid.** The whole of both ladders (the hardest step needs 5 rods). The kid works at the right end
of the soroban; the help's picture draws the rightmost 9 rods of their 17 with the working rods marked
(§8.4). They may set the second number at the left by hand (D12).

### 3.4 The cap, honestly shown; the offer

- `level()` returns `of` = the full ladder and `max: fit(levels, rods)` (`LevelInfo.max`, the kind-blind
  field number-size.md adds; `LevelPanel` disables Harder at `level >= (max ?? of)`), so the panel shows the
  whole ladder and where this abacus stops. `nextLevel` is called with `steps = fit`. The trace's `level`
  carries both.
- When `fit < levels.length`, `LevelInfo.note` (the same drafts' kind-blind optional field, drawn by
  `LevelPanel` under the labels) is SH1:
  `Levels past {fit} need a wider abacus. {Name}'s abacus is set to {rods} rods — if it has more, change it
  in Abacus Studio.` with "Abacus Studio" a link to `/create/abacus` with the kid picked (where the kid's
  "my abacus" record is saved). Offer, never
  change: the app neither guesses nor alters the setting.
  **Amended 2026-11-30:** SH1 is now `Levels past {fit} need a wider abacus.`; `level()` also returns
  `rods: { count, saved }` (`LevelInfo.rods`, kind-blind), and `LevelPanel` draws the rods line with a
  grown-up's control to set the kid's `columns` right there (§16 SH1).
- **Looks-mastered is only at the full top.** `heldTop` at a capped top does not make a `looks-mastered`
  offer (the right next step is a wider abacus, not removal): standing stays `ready`, and the note says why.
- When the rods grow, `fit` grows and the ladder continues from the level the kid is at; nothing is reset.
  When they shrink (a kid switches to the small abacus), `nextLevel` clamps to the new `fit` and the part
  stores the level it ran, as A33 F1's step-down does.

---

## 4. Entry rules (pure functions)

```ts
// parts/kind.ts — facts arithmetic and the new kinds publish (additive)
export interface KidFacts {
  …
  /** Skills the kid has learned (mastery + volume, the explanation's `learnedSkillIds`; amendment 16); absent when none */
  learnedSkillIds?: readonly string[]
  /** Kuku facts by standing from the Times tables history (`'3x4'`); absent without a history */
  tableFacts?: { known: readonly string[]; shaky: readonly string[] }
  /** Multiply's level by its ladder (`nextLevel`, no nudge); absent with no Multiply history = 1 */
  multiplyLevel?: number
}
```

- `learnedSkillIds` is published by arithmetic from the Linear readiness explanation it already computes
  (A28.7, A33 (3)): the skills meeting the frontier requirement, not Linear's members (amendment 16).
  Nothing new is measured.
- `tableFacts` is published by the Times tables planner from its history (§4.1).
- `multiplyLevel` is published by Multiply's planner.

### 4.1 Times tables: always ready

```ts
timesTablesStanding(ctx): Standing   // 'looks-mastered' when heldTop(history, 7); else 'ready'
```

A fact's standing from the kid's history (all Times tables first tries, newest first, the last 3 of that
fact): `known` = three seen and all right; `shaky` = seen and not known; `unseen` = never asked. A timeout is a
wrong first try.
Amended 2026-11-30: `shaky` = at least one wrong (a timeout is wrong) among the fact's newest three counted
first tries; a fact seen once or twice and never wrong is in neither set (treated as unseen: weight 1 in the
drill, allowed in Multiply and Divide). `known` is unchanged.

### 4.2 Multiply

```ts
const MULTIPLY_NEEDS = ['basic.directAddition', 'basic.heavenBead', 'basic.simpleCombinations'] as const
multiplyStanding(ctx, facts): Standing
//   solid = MULTIPLY_NEEDS.filter(id => facts.learnedSkillIds?.includes(id))
//   solid.length < 3 → { state: 'not-yet', code: 'not-ready', reason: MU2, progress: { done: solid.length, of: 3 } }
//   heldTop(history, fit) && fit === MULTIPLY_LEVELS.length → looks-mastered (SH2)
//   else ready
```

Why these three and nothing more: level 1 sets digits on empty rods, which is exactly those skills; from
level 4 the partial products need complements, and the generator bounds each problem to the complements the
kid has solid or in practice (§6), so a kid with no ten-complement yet still gets Multiply, with problems
that never carry. The curriculum's "sure 2-digit addition with both complements" is met by the generator per
problem, not by a bar at the door. The table drill is **not** a gate: the sources assume the kuku and the
app can only avoid lines the drill has shown shaky.

### 4.3 Divide

```ts
const DIVIDE_NEEDS = ['basic.directSubtraction', 'basic.heavenBeadSubtraction', 'basic.simpleCombinationsSub'] as const
const DIVIDE_NEEDS_MULTIPLY_LEVEL = 6     // Multiply's "1×2" step: the kid has done 2×1 with carries
divideStanding(ctx, facts): Standing
//   solid = DIVIDE_NEEDS ∩ facts.learnedSkillIds; level = facts.multiplyLevel ?? 1
//   level < 6 → not-yet, code 'not-ready', reason DV2 (names the Multiply level), progress { done: min(level, 6), of: 6 }
//   else solid.length < 3 → not-yet, reason DV3, progress { done: solid.length, of: 3 }
//   heldTop at the full top → looks-mastered; else ready
```

> **Amended 2026-11-30:** Divide's planner declares `needs: ['multiply']` (`PartPlanner.needs`); `availableKinds()` counts Divide on only while Multiply is registered and on as well, so Divide is never offered, and its context never loaded, while Multiply's level can never come.

Curriculum: division one grade after multiplication, "because each step subtracts a kuku product"; the
ministry's readiness is 1×1 and 2×1 multiplication, which is Multiply level 5 done, so level 6 reached.
Progress for DV2 is Multiply's level, as above; DV3's is the subtraction skills, `{ done, of: 3 }`.

### 4.4 Run over the real kids before any flag is on

`scripts/practice-kinds/standing-readout.ts <kind>` (new, like the readout promised in readiness §2): for
every real player, the three standings with their reasons and progress, the rods, Multiply's `fit`, and the
table facts known/shaky. The owner sees who would be offered what; a rule that locks out a kid who plainly
multiplies is changed before the flag turns. (**T20**.)

---

## 5. Ladders

Shared rule A28.8: window 10 first tries at the level, up at 9 right, down at 5 or fewer; between sessions;
a nudge restarts the window; each try records `payload.level`. New kids start at level 1 on all three (no
other practice places them; a grown-up uses Harder). `steps` passed to `nextLevel` = `fit(levels, rods)`.

### L1 Times tables (7 steps; `secondsPerItem` 6, 6, 6, 6, 6, 6, 5)

| Level | Facts drawn | Clock | Label (TT3) |
|---|---|---|---|
| 1 | 2s and 5s (a × b, a ∈ {2,5}, b 2–9, both orders) | none | `2s and 5s` |
| 2 | 3s and 4s | none | `3s and 4s` |
| 3 | 6s and 7s | none | `6s and 7s` |
| 4 | 8s and 9s | none | `8s and 9s` |
| 5 | all 64 lines 2×2 … 9×9 | none | `All tables` |
| 6 | all | 5 s | `All tables, 5 seconds each` |
| 7 | all | 3 s | `All tables, 3 seconds each` |

"Both orders": 3×4 and 4×3 are separate lines, as the kuku has them. A level's "known" set for Multiply is by
line.

### L2 Multiply (8 steps; `secondsPerItem` by level: 20, 20, 25, 30, 35, 40, 50, 60)

| Level | Ministry step | Shape | Examples | Rods | Label (MU3) |
|---|---|---|---|---|---|
| 1 | 1 | 1×1, one-digit product (`a·b < 10`) | 2×3, 3×1, 4×2 | 3 | `One digit times one digit` |
| 2 | 2 | 1×1, two-digit product | 2×7, 6×4 | 3 | `One digit times one digit, bigger` |
| 3 | 3 | tens × 1 | 20×3, 70×8 | 4 | `Tens times one digit` |
| 4 | 4a | 2×1, no carry in the sum of products | 21×3, 34×2 | 4 | `Two digits times one, no carries` |
| 5 | 4b | 2×1 with a carry | 16×4, 42×3, 75×4 | 4 | `Two digits times one, with carries` |
| 6 | 6 | 1×tens, then 1×2 | 5×30, 3×12, 3×46 | 4 | `One digit times two` |
| 7 | 5 | 3×1 (hundreds × 1 first in the mix) | 300×5, 140×6, 312×3, 537×3 | 5 | `Three digits times one` |
| 8 | 7 | 2×tens, then 2×2 | 16×30, 12×23, 72×68 | 5 | `Two digits times two` |

"No carry" at level 4 is decided by the engine, not by eye: no `add` step's skills include a
`tenComplements.*` or `advanced.cascadingCarry` skill. Within a level the first items of a part lean to the
easier half of the shape (hundreds × 1 before 312×3; 1×tens before 3×46) by the score in §6.3.

### L3 Divide (10 steps; `secondsPerItem` 25, 30, 30, 35, 45, 45, 60, 50, 55, 70)

| Level | Ministry step | Shape | Examples | Remainder shown | Rods | Label (DV4) |
|---|---|---|---|---|---|---|
| 1 | 1 | one-digit quotient, no remainder | 6÷2, 28÷7 | no | 3 | `One-digit answers` |
| 2 | 2 | one-digit quotient, with remainder | 7÷2, 14÷3 | **yes, from here** | 3 | `One-digit answers with a remainder` |
| 3 | 3 | tens ÷ 1 | 80÷4 | yes (0) | 4 | `Tens divided by one digit` |
| 4 | 4a | 2÷1, no carried-down remainder, no final remainder | 68÷2, 93÷3 | yes (0) | 4 | `Two digits by one, easy` |
| 5 | 4b, 4c | 2÷1 with a carried-down remainder, then harder forms and a zero quotient digit | 52÷4, 86÷4, 76÷3, 62÷3 | yes | 4 | `Two digits by one, harder` |
| 6 | 6a, 6b | 2÷2, round divisors then plain, estimate exact | 60÷20, 72÷24, 96÷32 | yes | 4 | `Two-digit divisors` |
| 7 | 6c | 2÷2 where the first-digit estimate is one too high | 81÷27, 62÷21 | yes | 4 | `Two-digit divisors, fixing a guess` |
| 8 | 5 (part) | 3÷1 where the first digit is smaller than the divisor: a two-digit answer | 240÷6, 315÷7, 156÷4, 317÷5 | yes | 4 | `Three digits by one, two-digit answers` |
| 9 | 5 | hundreds ÷ 1, then 3÷1 with a three-digit answer | 600÷3, 486÷2, 736÷4 | yes | 5 | `Three digits by one` |
| 10 | 6d | 3÷2 | 552÷24, 546÷21 | yes | 5 | `Three digits by two` |

From level 2 the remainder box is on screen at every level (so a 0 remainder is typed, or left as its "0"
placeholder); at level 1 there is no box and the answer is the quotient alone. The kid is told at level 2
(DV5, once per part, as the item's note): `Some of these leave a remainder.`

---

## 6. Making problems from the kid's skills and facts

### 6.1 Inputs

```ts
// parts/soroban/generate.ts (pure)
export interface ProblemInputs {
  level: MultiplyLevel | DivideLevel
  rods: number                                   // facts.abacusRods (the level already fits, §3)
  learned: ReadonlySet<string>                   // facts.learnedSkillIds
  practising: ReadonlySet<string>                // facts.practisingSkillIds (K9's fact)
  tableFacts: { known: ReadonlySet<string>; shaky: ReadonlySet<string> } | null
  count: number
}
export function multiplyItems(inputs: ProblemInputs, random?: () => number, newId?: () => string): MultiplyItem[]
export function divideItems(inputs: ProblemInputs, random?: () => number, newId?: () => string): DivideItem[]
//   `random` defaults to Math.random and `newId` to crypto.randomUUID, as friendsItems has them
//   (parts/friends/plan.ts:27); a test passes a seeded source. No seed is stored and no plan id is read.
```

Allowed bead skills = `solid ∪ practising ∪ the kind's own gate skills` (`MULTIPLY_NEEDS`, `DIVIDE_NEEDS`,
§4): with no facts at all (a brand-new kid: arithmetic publishes neither) that is the three `basic`
addition skills (Multiply) or the three `basic` subtraction skills (Divide), so a part is always built and
never carries or borrows. The allowed set is tested against the **product steps only**: `add`, `subtract`
and the add-back of a revision. `set`, `clear` and `quotient` are never filtered: each puts a digit on an
empty rod or takes a whole digit off its own rod (shown: no partial product reaches the multiplicand digit
being worked, and a quotient rod is empty when its digit is set), and the bead engine files a `clear` under
the subtraction skills, which a Multiply kid's allowed set need not hold.

### 6.2 Algorithm, per item

1. **Domain.** The level's shape gives the digit ranges (L2/L3 tables). Draw a candidate `(a, b)` uniformly
   from the shape with `random`.
2. **Steps.** `multiplySteps(a, b, rods)` or `divideSteps(a, b, rods, mode)` (§8). Each `add`/`subtract`/
   `clear`/`set` step carries `skills = analyzeStepSkillsMemoized(before, delta)`.
3. **Filter.** Reject when any product step's skill (`add`, `subtract`, add-back; §6.1) is outside the
   allowed set; when the problem needs more rods than the kid has (`rodsOf`, §3.2); when any table line used
   (`'3x4'`, both operands 2–9) is in `tableFacts.shaky`; when the same `(a, b)` was the previous item;
   when the level is Multiply 4 and a step carries a ten-complement (the shape's own rule); when the level
   is Divide 7 and the engine emitted not exactly one `revise` step, Divide ≤ 6 and it emitted any, or
   Divide 10 and it emitted more than one.
4. **Score** = `3 × (product steps whose skills meet practising) + 1 × (distinct skills)`, so problems lean
   to the complements the kid is practising. Shaky table lines are kept out by the filter, from the Times
   tables facts alone; this kind's own misses are not read (a missed 23 × 47 does not say which line
   slipped).
5. **Choose.** Up to 12 candidates; the first with the best score so far is kept when a later one does not
   beat it; a level with no passing candidate in 12 draws falls back to the first candidate that passes
   the filter alone, then to the first candidate at all (never a throw; A33 F1's spirit: a session never
   fails to start because of these kinds).

Determinism: the same inputs and the same `random` source give the same items (**T8**); production passes
neither, as Friends does.

### 6.3 Cost

A 24-item Multiply part at level 8: 24 × ≤ 12 candidates × ≤ 9 steps ≈ 2,600 step analyses, most repeated
and served from the memo (`analyzeStepSkillsMemoized`). Budget: **under 400 ms** for a 24-item part at the
hardest level on the CI box after warm-up (**T9**); a build that exceeds it reduces candidates to 6 before it
reduces anything else. `plan_part_complete` reports the time, as every planner does.

### 6.4 Times tables items

As Friends' `friendsItems`: shuffled passes over the level's lines, a line never twice in a row, with
weights: a `shaky` line appears three times in a pass, others once. Count = `max(2, floor(minutes × 60 /
secondsPerItem))`.

---
## 7. The item on screen

### 7.1 Times tables

The line, large: `3 × 4 = ▢`. Under it arithmetic's answer box and the shared `NumericKeypad` (digits,
Backspace, Enter; a physical keyboard is listened for as K7 does). Answers are one or two digits, so **Enter
or ✓ submits** (not Friends' one-digit auto-submit). Levels 6–7 run Friends' clock: a bar under the line
empties over the limit, runs only while `showing`, restarts in full when the item shows again (counted in
`payload.replays`), and at zero calls `channel.timeout` (the server stores outcome `timeout`, judged wrong,
TT4 shown). The clock hook moves from `parts/friends/browser/useItemClock.ts` to
`components/practice/session/useItemClock.ts` (a move, imports only; Friends keeps using it; never fork).

### 7.2 Multiply

- The problem, large and horizontal, multiplicand first: `23 × 4`. Nothing else is set on the rods but the
  23, so the 4 stays on the screen the whole item (D12).
- Under it the answer box and keypad; Enter or ✓ submits the product. The kid works on the physical abacus
  (`needsPhysicalAbacus` true: the host's abacus notice before the part and the put-away after it work as
  for arithmetic's Abacus presentation).
- Right: the shared feedback. Wrong with rounds left: `Not quite.` and the slip line when one is named
  (§9), for the shell's ordinary feedback time; then the shell slides on, as for every kind. A kind's view
  cannot hold the shell's advance (`slidePending` is the shell's flag to the view, `SessionShell.tsx:822`;
  the same finding as counting-by.md CB3), so **no button sits on the feedback card**. Wrong in the last
  round: `The answer was 92`. Three tries in all (first pass + two retry rounds, the shared cursor), as
  Friends and arithmetic.
- **`Show me` is on the item when it comes back** (a retry round, `round ≥ 1`): a small grey line over the
  problem repeats last time's slip when one was named (MU5 `Last time: {slip line}`, read from the item's
  previous try in the plan's results, so a reload shows it again), and the button MU4 `Show me` sits under
  the answer box. It opens the help (§8) in the item's place; Close returns to the answer box with the
  problem still up. Nothing offers help on the first pass (least help first, D14; help after an idle waits,
  §8.6).
- Opening the help marks the try `hadHelp: true, helpTrigger: 'manual'`, as arithmetic's help does; a
  helped item's later right answer is recorded as the cursor records any retry.

### 7.3 Divide

- `84 ÷ 4`, then the answer: at level 1 one box (the quotient); from level 2 two boxes, `▢ r ▢`, the second
  labelled `r` with the placeholder `0`. Keypad digits go to the box with focus; Enter in the quotient box
  moves to the remainder box; Enter there (or ✓) submits. An empty remainder box submits 0. Tapping a box
  focuses it.
- The answer sent is always `{ quotient, remainder }` (level 1 sends `remainder: 0`): one shape on the wire.
- Feedback as Multiply's. The slip line names, where honest, a remainder not smaller than the divisor, a
  quotient one rod off, a right quotient with the remainder forgotten (§9).

### 7.4 The watcher and the cards

- The watcher's view (the kind's `ObserverView`) shows the problem, the kid's typed answer as it grows, the
  verdict, and the slip line; no board (the app cannot see it). The broadcast is the shared `BroadcastState`
  with `currentProblem.terms = [a, b]` and `answer` the product or quotient, plus
  `presentationState: { op: '×' | '÷', remainder?: number }` (A33's opaque field; an older watcher draws the
  two numbers with a plus between until it reloads — accepted, as A29 (28)).
- `TryCard` (summary misses, browse): `23 × 4 = 92` with the kid's answer struck through when wrong
  (`920`), `86 ÷ 4 = 21 r 2` with `21 r 6`; a timeout (Times tables) marked ⏱. `ItemCard` compact cell:
  `23×4`; large cell: the line with the answer.

---

## 8. Step-by-step help that follows the standard method

### 8.1 The engine (pure, shared, `parts/soroban/`)

```ts
// parts/soroban/board.ts
export type Board = readonly number[]                 // one digit per rod, left to right; rods.length = R
export const boardValue = (b: Board) => number        // the board as one number (rightmost rod = 10^0)
export const boardOf = (value: number, rods: number) => Board
export const placeValue = (rod: number, rods: number) => 10 ** (rods - 1 - rod)   // rod 0-based from the left

// parts/soroban/steps.ts
export type StepKind = 'set' | 'add' | 'clear' | 'quotient' | 'subtract' | 'revise' | 'read'
export interface Step {
  kind: StepKind
  /** The rods the step touches, 0-based from the left of the R-rod picture (`set`: the first number's rods) */
  rods: readonly number[]
  /** The signed change to the board number; 0 for `read` */
  delta: number
  before: number; after: number                       // board numbers (the overlay's currentValue/targetValue)
  boardAfter: Board
  /** The kuku line said, as the sources say it (multiplicand digit first; quotient digit first), or null */
  table: { a: number; b: number; product: number } | null
  /** What is said, for a seven-year-old (§8.5) */
  say: string
  /** Bead skills of the step (`analyzeStepSkillsMemoized(before, delta)`); [] for `read` */
  skills: readonly string[]
}
export interface Worked { rods: number; steps: readonly Step[]; answer: number; remainder?: number; unitRod: number }

export function multiplySteps(multiplicand: number, multiplier: number, rods: number): Worked
export function divideSteps(dividend: number, divisor: number, rods: number, estimate: 'exact' | 'first-digit'): Worked
```

Both throw `RodsError` when the problem needs more rods than given (`rodsOf`, §3.2; the generator never
asks; the test does). `rodsOf(problem)` is exported beside them.

**Multiply** (m digits × n digits, R ≥ m + n + 1; the multiplicand left-aligned on rods 0 … m−1 so the
answer's unit rod is R − 1, the rightmost):
1. `set`: the multiplicand on rods 0 … m−1 (`delta = multiplicand × 10^(R−m)`).
2. For each multiplicand digit from the **last** (rod i = m−1 down to 0), skipping a 0 digit entirely: for
   each multiplier digit from the **first** (j = 0 … n−1), skipping a 0 digit (the rod shift still counts):
   `add` the two-digit product `d_i × e_j` with its tens on rod `p = i + 1 + j` and units on `p + 1`
   (`delta = product × placeValue(p + 1, R)`; a one-digit product is `0x`: the tens rod gets nothing).
   Then `clear` rod i (`delta = −d_i × placeValue(i, R)`), clear-after (D5).
3. `read`: the answer on rods (R − 1 − digits + 1) … R − 1, unit rod R − 1.

**Divide** (k-digit dividend, l-digit divisor, R ≥ `rodsOf` = k + 2 or k + 1, §3.2, which is exactly
`p_first ≥ 0` below; the dividend right-aligned so its unit rod is R − 1):
1. `set`: the dividend on rods R − k … R − 1.
2. The quotient rods run from `p_first` to `p_last = R − l − 2`. `s` = the dividend's leading rod (R − k).
   If divisor ≤ the l leading digits of the dividend, `p_first = s − 2`, else `p_first = s − 1`.
3. For each quotient rod p: the **window** is the (l + 1)-digit number on rods p + 1 … p + l + 1 of the
   current board. `q = floor(window / divisor)` (exact mode) or the first-digit estimate (§8.2); if q = 0 no
   step is emitted for this rod (a zero digit in the quotient). Otherwise `quotient`: set q on rod p
   (`delta = q × placeValue(p, R)`); then for each divisor digit j = 0 … l−1 `subtract` the two-digit product
   `q × f_j` with its tens on rod p + j + 1 (`delta = −product × placeValue(p + j + 2, R)`); a `0` digit of
   the divisor emits nothing.
4. `read`: the quotient on rods p_first … p_last (leading zeros dropped, unit rod p_last); the remainder on
   rods p_last + 1 … R − 1, read with the dividend's unit rod R − 1.

### 8.2 The trial quotient and its revision (`estimate: 'first-digit'`, Divide levels 7 and 10)

The ministry's estimate: strip the window's leading zeros; if its first digit a ≥ the divisor's first digit
f, `q = min(9, floor(a / f))`, else `q = min(9, floor(ab / f))` from the first two digits. For a one-digit
divisor this is the exact quotient, so levels 1–5, 8 and 9 use `exact` and see no difference. For a two-digit
divisor the estimate never under-shoots (shown: the fractional part of a/f plus b/(10f) is under 1), so the
engine revises **down only**, one at a time, exactly as the textbook does:

- After the first digit's product comes off, if the next product is larger than the window digits it must
  come from: `revise` (q − 1 on rod p; `say` DV-R1), then `add` back `1 × f_j` for each divisor digit already
  subtracted, at the same rods (DV-R2), then continue the `subtract` loop with the new q. Repeat if needed
  (the level-7 generator picks problems that revise exactly once).
- Worked, 81 ÷ 27, R = 4 (dividend rods 2–3): 27 ≤ 81 → p_first = 0; window rods 1–3 = 081; a = 8 ≥ 2 →
  q = 4. `quotient` +4000 → `4 0 8 1`. `subtract` 4·2 = 08 tens rod 1 → −80 → `4 0 0 1`. 4·7 = 28 tens rod 2:
  28 > 01 → `revise` −1000 → `3 0 0 1`; `add` back 1·2 = 02 at tens rod 1 → +20 → `3 0 2 1`; `subtract`
  3·7 = 21 at tens rod 2 → −21 → `3 0 0 0`. Answer 3 r 0. Matches the ministry's words ("put 4, subtract 8,
  leaving 1; 28 can't come off; take 1 from the quotient, add 2 back two rods right; 21 − 21").

### 8.3 The worked examples as tests (T1)

Every example in `research-multiply-divide-method.md`, with the research's boards re-lettered to the
working rods (the multiplier/divisor rods and their two empty rods dropped, D12). Each row is one test: the
engine's `boardAfter` at the named steps and its answer.

| Problem | R | Boards after each step (digits left → right) | Answer |
|---|---|---|---|
| 23 × 4 | 4 | set `2 3 0 0`; +12 at rods 2–3 `2 3 1 2`; clear rod 1 `2 0 1 2`; +08 at 1–2 `2 0 9 2`; clear rod 0 `0 0 9 2` | 92 |
| 47 × 6 | 4 | `4 7 0 0`; `4 7 4 2`; `4 0 4 2`; +24 at 1–2 `4 2 8 2`; `0 2 8 2` | 282 |
| 75 × 4 | 4 | `7 5 0 0`; +20 `7 5 2 0`; `7 0 2 0`; +28 at 1–2: rod 2 reaches 10 → `7 3 0 0`; `0 3 0 0` | 300 |
| 306 × 7 | 5 | `3 0 6 0 0`; +42 at 3–4 `3 0 6 4 2`; clear rod 2 `3 0 0 4 2`; rod 1 is 0: no steps; +21 at 1–2 `3 2 1 4 2`; clear rod 0 `0 2 1 4 2` | 2142 |
| 23 × 47 | 5 | `2 3 0 0 0`; +12 at 2–3 `2 3 1 2 0`; +21 at 3–4 `2 3 1 4 1`; clear rod 1 `2 0 1 4 1`; +08 at 1–2 `2 0 9 4 1`; +14 at 2–3 `2 1 0 8 1`; clear rod 0 `0 1 0 8 1` | 1081 |
| 84 ÷ 4 | 4 | `0 0 8 4`; q 2 on rod 0 `2 0 8 4`; −08 at 1–2 `2 0 0 4`; q 1 on rod 1 `2 1 0 4`; −04 at 2–3 `2 1 0 0` | 21 r 0 |
| 96 ÷ 3 | 4 | `0 0 9 6`; `3 0 9 6`; `3 0 0 6`; `3 2 0 6`; `3 2 0 0` | 32 r 0 |
| 315 ÷ 7 | 5 | `0 0 3 1 5`; 7 > 3 → p_first 1; q 4 on rod 1 `0 4 3 1 5`; −28 at 2–3 `0 4 0 3 5`; q 5 on rod 2 `0 4 5 3 5`; −35 at 3–4 `0 4 5 0 0` | 45 r 0 |
| 315 ÷ 7 | 4 | `0 3 1 5`; p_first 0; q 4 on rod 0 `4 3 1 5`; −28 at 1–2 `4 0 3 5`; q 5 on rod 1 `4 5 3 5`; −35 at 2–3 `4 5 0 0` | 45 r 0 |
| 552 ÷ 24 | 5 | `0 0 5 5 2`; 24 ≤ 55 → p_first 0; q 2 `2 0 5 5 2`; −04 at 1–2 `2 0 1 5 2`; −08 at 2–3 `2 0 0 7 2`; q 3 on rod 1 `2 3 0 7 2`; −06 at 2–3 `2 3 0 1 2`; −12 at 3–4 `2 3 0 0 0` | 23 r 0 |
| 81 ÷ 27 (first-digit) | 4 | as §8.2 | 3 r 0 |
| 62 ÷ 3 | 4 | `0 0 6 2`; q 2 `2 0 6 2`; −06 `2 0 0 2`; rod 1: window 02 → q 0, nothing | 20 r 2 |
| 7 ÷ 2 | 3 | `0 0 7`; q 3 on rod 0 `3 0 7`; −06 at 1–2 `3 0 1` | 3 r 1 |
| 60 ÷ 20 | 4 | `0 0 6 0`; q 3 `3 0 6 0`; −06 at 1–2 `3 0 0 0`; 3·0: nothing | 3 r 0 |

Plus: every `add`/`subtract` step's `skills` is non-empty and `boardValue(boardAfter) === after`; the
multiplication answer reads on rods ending at R − 1; `RodsError` for 23 × 47 at R = 4, 486 ÷ 2 at R = 4
and 315 ÷ 7 at R = 3; `rodsOf` is 4 for 84 ÷ 4, 3 for 28 ÷ 7, 4 for 315 ÷ 7, 5 for 486 ÷ 2 and 552 ÷ 24.

### 8.4 Where the first number goes on the kid's own abacus

The picture (`Picture.tsx`, the kind's own, read-only, the kid's abacus style as Read the abacus draws it)
shows **min(rods, 9)** rods: the whole abacus when it has 9 or fewer, else its rightmost 9 with a faded left
edge meaning "and more to the left". The working R rods are the rightmost R of the picture and are marked
(a tint under them). The app does not know which rods of a real soroban carry unit dots (makers differ), so
the help never says "the dotted rod"; it counts from the right edge:

- `set` for Multiply (n multiplier digits): MU-S1 `Put {multiplicand} on the abacus so its last digit sits
  {n + 1} rods in from the right edge. Leave the {n + 1} rods to its right empty: the answer will land
  there.` On a 4-rod abacus for 23 × 4 that is "2 rods in", the picture showing `2 3 _ _`. On a 17-rod
  soroban the picture shows nine rods with `2 3 _ _` at the right end and the rest empty.
- `set` for Divide: DV-S1 `Put {dividend} at the right edge, its last digit on the very last rod. The answer
  will grow on the empty rods to its left.`
- A wide-abacus kid who likes the school's layout may set the other number far to the left; the help never
  mentions it (D12).

### 8.5 What is said (a seven-year-old; the table line the sources' way)

The kuku line is said multiplicand digit first in multiplication (ministry: 「３・４ 12」) and quotient digit
first in division (「４・７ 28」); in English `3 fours are 12`, with a one-digit product said as two digits
after it (`2 threes are 6 — that's 06`).

| Step | Copy id | Said |
|---|---|---|
| set (×) | MU-S1 | as §8.4 |
| add, two-digit product | MU-A1 | `{d} {e}s are {product}. Put {product} on these two rods: the {tens} here, the {units} next to it.` |
| add, one-digit product | MU-A2 | `{d} {e}s are {product} — that's 0{product}. Nothing on this rod, {product} on the next.` |
| add with a carry (a ten-complement skill in `skills`) | MU-A3 | MU-A1 + ` This rod fills up: carry one to the left.` |
| skip a zero multiplier digit | MU-A4 | `The {e} is a 0: skip one rod and keep going.` (emitted as `say` on the next `add`, prefix) |
| clear | MU-C1 | `The {d} is finished. Take it off.` |
| read (×) | MU-R1 | `Read the answer from the right edge: {answer}.` |
| set (÷) | DV-S1 | as §8.4 |
| quotient, two left | DV-Q1 | `{divisor} fits into {lead}. Guess how many: {q}. Put {q} two rods left of the {lead digit}.` |
| quotient, one left | DV-Q2 | `{divisor} is bigger than {lead}, so look at {window}. {q} {divisor}s fit. Put {q} one rod left of the {lead digit}.` |
| subtract | DV-T1 | `{q} {f}s are {product}. Take {product} off these two rods.` |
| subtract, one-digit product | DV-T2 | `{q} {f}s are {product} — that's 0{product}. Take {product} off the second rod.` |
| subtract with a borrow | DV-T3 | DV-T1 + ` Not enough here: borrow one from the left.` |
| revise | DV-R1 | `{q} {f}s are {product} — too big to take off. The guess was one too many: make the {q} a {q − 1}.` |
| add back | DV-R2 | `Give back the {f} we took: put {f} back on this rod.` |
| zero quotient digit | DV-Q3 | `{divisor} doesn't fit into {window}: this answer rod stays 0.` |
| read (÷) | DV-R3 | `The answer is on the left: {quotient}. What's left on the right is the remainder: {remainder}.` (no remainder: `Nothing is left over.`) |

### 8.6 The help on screen; what ships first and what waits

- **First (this build):** MU4/DV6 `Show me`, on an item that has come back after a wrong try (§7.2), opens
  the help in the item's place: the picture
  (§8.4) is the shared `HelpAbacus` with `currentValue = before`, `targetValue = after`, `columns` = the
  rods drawn, not interactive (so the bead arrows are the existing ones), the `say` line under it,
  and Back / Next. The kid steps through at their own pace; the last step is `read`. Close returns to the
  answer box with the problem still up. No clock, no auto-advance.
- **Waits:** speaking the steps (the TTS skill; the kuku line is a natural clip set), help offered after an
  idle (arithmetic's progressive assistance thresholds), the camera reading the board to find which step the
  kid is on, and a worked "check by multiplying back" step after a division (the ministry has children do
  it on the same board: a Divide item's help could end with the Multiply steps of `quotient × divisor +
  remainder`; cheap to add once both engines exist, so a candidate for the first follow-up).

---

## 9. Naming the slip from the typed answer

A slip is named only when one candidate wrong answer matches exactly; two matching candidates name nothing
(the line stays `Not quite.`). All from the typed answer alone; nothing reads the board.

```ts
// parts/soroban/slips.ts (pure)
export type MultiplySlip = 'rod-off' | 'leading-zero' | 'digit-skipped'
export type DivideSlip = 'remainder-too-big' | 'quotient-rod-off' | 'remainder-forgotten' | 'quotient-too-high'
export function multiplySlipOf(a: number, b: number, typed: number): MultiplySlip | null
export function divideSlipOf(dividend: number, divisor: number, typed: { quotient: number; remainder: number }): DivideSlip | null
```

| Slip | Detected when | Copy |
|---|---|---|
| × product one rod off | `typed === answer × 10 \|\| typed × 10 === answer` | MU-E1 `Right digits, wrong rod: the answer ends on the very last rod.` |
| × one-digit product placed without its 0 | typed equals the answer with exactly one one-digit partial product placed one rod left (the candidate set from `multiplySteps`) | MU-E2 `{d} {e-words} are {product} — that's 0{product}: nothing on the first rod, {product} on the next.` (Amended 2026-11-30: the table line in number words, as the help says it, `3 fours are 12`, `1 four is 4`; the engine's `tableLine`) |
| × a multiplicand digit's products skipped | typed equals the answer minus all of one digit's partial products | MU-E3 `The {d} was never used. Each digit of {multiplicand} gets its turn.` |
| × a carry slip | not named (a difference of 10^x matches too many stories) | — |
| ÷ remainder not smaller than the divisor | `divisor ≤ remainder < 2 × divisor && quotient × divisor + remainder === dividend` (Amended 2026-11-30: was `remainder ≥ divisor`; with two or more divisors left over the line's "fits one more time" is false, so no slip is named and the kid gets the plain "Not quite.") | DV-E1 `{remainder} is not smaller than {divisor}: {divisor} fits one more time.` |
| ÷ quotient one rod off (tested first) | `(quotient === q × 10 \|\| quotient × 10 === q) && remainder === r` | DV-E2 `Right digits, wrong rod: the answer's last digit sits {l + 1} rods in from the right edge.` |
| ÷ remainder forgotten | `quotient === q && remainder === 0 && r !== 0` | DV-E3 `The answer is right. Something is still on the rods — that's the remainder.` |
| ÷ quotient one too high (the trial quotient left unrevised) | `quotient === q + 1` | DV-E4 `{quotient} {divisor}s are {quotient × divisor} — more than {dividend}. Try one fewer.` |
| ÷ zero digit misread (62÷3 as 2 r 2) | `quotient × 10 === q` is caught by DV-E2; nothing more | — |

The slip is stored on the try (`payload.slip`) so the summary card and the song can use it; the server
computes it, never the client.

---
## 10. Evidence

- **Recorded, not counted** (D10): `evidenceOf` null for all three kinds; `masteryMode` null;
  `skillsExercised: []` on the row. No reader of `getRecentSessionResults`, BKT, the dashboard or Linear
  readiness sees a try of theirs. All three kinds are `autoPause: false`, so `isSelfPacedTry` (A33 F2,
  `parts/presentations.ts:43`, the flag's one reader) keeps their tries out of pace, Review Timings and the
  auto-pause statistics with no reader naming a kind and **no host rule added**: a 2-digit × 1-digit
  problem takes 30–60 s and must never pull the kid's "slow" flag.
- **The idle pause is the kind's own** (arithmetic's auto-pause timer lives in arithmetic's folder and is
  not the shell's). Multiply and Divide: while the item is `showing` and the tab is visible, a timer of
  `max(90 s, 3 × the level's secondsPerItem)` restarts at every key press, box tap and help step; when it
  runs out the view calls `channel.pause({ reason: 'auto-timeout' })`, as Counting by does (CB5). Times
  tables needs none (levels 1–5 are quick keypad items; 6–7 run the clock).
- **Per-fact and per-level history in the try payload.** Each try carries `level`, `rods`, the item, the
  typed answer (`studentAnswer` = product or quotient; `payload.said.remainder` for Divide), `slip`, the
  step skills of the item (`payload.item.skills`, as K7 keeps place-value tags), and for Times tables the
  line. The three planners' histories read only these rows.
- **Recommendation, not built:** the partial-product additions are honest evidence for the complement skills
  when the answer is right (every step was done, in some order). Counting right answers only would bias BKT
  upward; counting wrong ones would blame bead skills for table slips. When the camera reads the board,
  each step is observed and attribution is honest; then `evidenceOf` can return the step skills for
  observed steps. Until then: recorded. The data to count later is on every row (A32 (1)'s backfill note
  applies).

---

## 11. Report, summary and song

- **`describe`** (MCP, logs, the song's line): Times tables `3 × 4 = 12` / `3 × 4 as 15` / `ran out of time
  on 3 × 4`; Multiply `23 × 4 = 92` / `23 × 4 as 920`; Divide `86 ÷ 4 = 21 r 2` / `86 ÷ 4 as 21 r 6`
  (`r 0` omitted when the remainder is 0 and the level shows none).
- **`storyOf`**: `answer` = product or quotient, `kidAnswer` as typed (quotient for Divide), `itemSkills` =
  the item's step skills, `strategySteps` = the help's `say` lines in order (so a song can sing "3 fours are
  12"), `complexity` = the step count, `helpTags: ['step-help']` when the help was opened. Times tables:
  `strategySteps: []`.
- **`itemFacts`**: `ItemFacts` gains an optional, additive `operator?: '×' | '÷'` and `remainder?: number`
  in the contract file. The two readers that format `operands` as a sum (`song-share/sessionFacts.ts:60
  formatProblem`, `observer-report.ts:106` → `ObservedResult.terms`) honour `operator` in the same PR
  (`23 × 4 = 92`, `86 ÷ 4 = 21 r 2`); `ObservedResult` carries `operator` too. Absent operator = `+`, so
  every existing kind reads as before. (The alternative, no `itemFacts` as Friends does, would leave the
  share card and the observer's list blank for the two kinds a grown-up most wants to see.)
- **The summary**: the kind's `TryCard` lists misses with the slip line under each; "Perfect!" needs every
  first try right, as for every kind (A32 B). The grown-up's one line per part (`PresentationStyle.summary`):
  `Times tables`, `Multiply on the abacus`, `Divide on the abacus`.
- **The song's facts** gain nothing new: right/wrong counts include these tries; speed facts skip them
  (§10); problem moments come from `storyOf`.

---

## 12. Flags, presets, wire and storage, old tabs, release order

### 12.1 Flags

`practice_kinds.times_tables`, `practice_kinds.multiply`, `practice_kinds.divide`, each `PartPlanner.flag`,
read only when a session is built or `/offers` is read (`availableKinds()`); seeded off by a migration
(`INSERT OR IGNORE`, as `0151_seed_practice_kind_flags`). Each is turned on only on the owner's word, after
the real-kid readout (§4.4) and photographs.

### 12.2 Debug presets (`app/api/debug/practice-session/route.ts`)

`times-tables`, `multiply`, `divide`: one part of the kind, built directly (no standing, no flag, as the
`listening` preset builds its part), 2 minutes, a game break off. Body options: `level` (1 … steps),
`rods` (1 … 21, the value the part is built with; it does not touch the kid's setting), `playerId` (the
viewer's own kid, else a fresh debug kid), `facts` (`{ learned?: string[]; practising?: string[] }` to drive
the generator). The e2e specs use them.

### 12.3 Storage (I5–I9)

```ts
// I5 parts/multiply/content.ts
export interface MultiplyItem { itemId: string; a: number; b: number }        // a × b, a the multiplicand
export interface MultiplyContent { level: number; rods: number; items: MultiplyItem[] }
export interface MultiplyPart extends StoredPart { kind: 'multiply'; presentation: 'multiply'; content: MultiplyContent }
// I6 the try's payload, built by the server from the part (whatever the client sent)
export interface MultiplyPayload extends TryPayload {
  kind: 'multiply'; presentation: 'multiply'; level: number; rods: number
  item: { a: number; b: number; skills: string[] }
  slip?: MultiplySlip; help?: boolean
}
// I7 parts/divide/content.ts
export interface DivideItem { itemId: string; dividend: number; divisor: number }
export interface DivideContent { level: number; rods: number; showRemainder: boolean; items: DivideItem[] }
export interface DividePart extends StoredPart { kind: 'divide'; presentation: 'divide'; content: DivideContent }
// I8 its payload adds
//   item: { dividend, divisor, skills }, said?: { quotient: number; remainder: number }, slip?: DivideSlip
// I9 the Divide answer on the wire: { quotient: number; remainder: number }, both integers ≥ 0;
//   anything else is refused as malformed (400, A32 E3's way); studentAnswer stores the quotient
// Times tables: presentation 'tables'; content { level, items: [{ itemId, a, b }] },
//   payload { kind, presentation, level, limitMs, item: { a, b }, replays? }
```

A 24-item part is well under the 16 KB content limit (§6.6 of the plan; T13 checks).

### 12.4 Old tabs and release order

- A tab on an older bundle that starts a session with one of these parts reaches a kind its
  `browser-registry` does not have: the shell shows loading at that part (`browserKindOf` → undefined,
  `browser-registry.ts:55`). Same as K7–K10; accepted, and moot while the flags are off. Server and browser
  ship in one image; nothing here is a client-only change.
- New wire shapes (`operator` on `ItemFacts`/`ObservedResult`; the Divide answer object;
  `presentationState.op`) are all read by the same image that writes them, or additive with a default. No
  server-first release is needed beyond "the groundwork PR lands first" (§14).
- `/offers` from an older bundle's start screen lists the new kinds once their flag is on; the older bundle
  draws them from the server's answer (label, emoji, sentence), with no panel of its own, as K6b designed.

---

## 13. Acceptance tests

Unit (vitest), the kind-conformance suite, one browser spec per kind. Gates once per slice (the house rule):
the full unit suite and the browser set after the review's fixes; builders run what reaches their change.

| # | Test | Where |
|---|---|---|
| T1 | The engine against every worked example (§8.3's thirteen rows), `boardValue(boardAfter) === after` at every step, `RodsError` where named | `parts/soroban/__tests__/steps.test.ts` |
| T2 | Multiply: a zero multiplier digit shifts a rod and adds nothing (78 × 503 from Kojima, R = 6 — a test, not a level); a zero multiplicand digit adds and clears nothing | same |
| T3 | Divide first-digit estimate never under-shoots over every 2-digit ÷ 2-digit problem with a nonzero quotient (exhaustive, 10–99 by 10–99) and revises down at most twice; levels 7's generator finds problems that revise exactly once | same |
| T4 | Every step's `skills` ⊆ the skill-id vocabulary of `SkillSet`; a level-4 problem never carries | same |
| T5 | `rodsFor` for every level = the most `rodsOf` gives over the level's shape (exhaustive for Divide 1–8, sampled above); `fit` is a prefix for both ladders at rods 3 … 21; at 3 rods Multiply 2, Divide 2; at 4 rods Multiply 6, Divide 8; at 5 the whole | `parts/soroban/__tests__/rods.test.ts` |
| T6 | Standing, pure: Multiply not-yet 0/3, 2/3, ready; capped heldTop stays ready with SH1; full-top heldTop looks-mastered; Divide not-yet by Multiply level, then by subtraction skills; Times tables always ready | each `__tests__/planner.test.ts` |
| T7 | Generator: every item's product steps use only allowed skills (`set`/`clear`/`quotient` not filtered: a kid with addition skills only still gets a Multiply part); no item needs more rods than given; shaky lines never drawn; same `(a, b)` never twice running; a brand-new kid (no facts) gets a part with no complements; never throws for any level × rods ≥ `rodsFor` | `parts/soroban/__tests__/generate.test.ts` |
| T8 | Determinism: same inputs and the same seeded `random` → same items; a different one → different items | same |
| T9 | Budget: a 24-item part at Multiply 8 and at Divide 10, measured and printed (no timing assertion: CI runs under coverage); the builder reports the number against the 400 ms room | same |
| T10 | Slips: each row of §9 names itself and nothing else; an answer matching two candidates names nothing | `parts/soroban/__tests__/slips.test.ts` |
| T11 | Times tables facts standing from history (known / shaky / unseen; a timeout is a wrong first try); `tableFacts` published | `parts/times-tables/__tests__/` |
| T12 | Judge and `snapshotOf`: payload built from the part; malformed Divide answers refused; `studentAnswer` is the quotient; slip stored | each `server.test.ts` |
| T13 | Kind conformance for the three kinds (`legacyRow: null`, `doOverAfterDivulged: 'refused'`), content under 16 KB | `test/kind-conformance/fixtures.ts` |
| T14 | Registry and contract tests learn the kinds: `presentations.test.ts`, `planner-contract.test.ts` (three flags read), `stub-kind.test.ts` | existing files |
| T15 | Kind-folder gate: `soroban` in `NOT_KINDS`; no kind folder imports another; the clock hook's move | `test/kind-folder-gate.test.ts` |
| T16 | Golden plan and replay untouched (no arithmetic change) | existing |
| T17 | `isSelfPacedTry` is true for a try of each of the three kinds (through `autoPause: false`, no new rule); the idle pause fires at `max(90 s, 3 × secondsPerItem)` and restarts on a key press (fake timers) | `parts/presentations` tests; each kind's `ItemView` test |
| T18 | `formatProblem` and the observer report honour `operator`; absent = `+` | `lib/song-share/__tests__`, `observer-report` tests |
| T19 | e2e, one per kind, flag on by PATCH and restored: `times-tables-part.spec.ts` (preset, one right, one wrong, one timeout at level 6, summary); `multiply-part.spec.ts` (preset level 5 at 4 rods: `Not quite.` and a named slip for `× 10` with no button on the feedback; the item comes back with `Last time: …` and `Show me`; step through to `read`, close, answer right, summary card); `divide-part.spec.ts` (level 5: remainder box, Enter moves focus, a `remainder-too-big` slip, the help's revise path at level 7, summary) | `e2e/` |
| T20 | The real-kid readout script runs on a prod snapshot and prints every kid's three standings | `scripts/practice-kinds/standing-readout.ts` |

---

## 14. Pull requests and what runs side by side

Each PR leaves main releasable (flags off; nothing user-visible until a flag turns).

| PR | Contents | Depends on | Builder |
|---|---|---|---|
| **PR 0** (coordinator's groundwork, in flight) | `abacusRodsOf` (reads `player_abacus_identity.columns`), `KidFacts.abacusRods` | — | — |
| **PR 1 Shared leaf** | `parts/soroban/` (board, steps with both engines, slips, generate, kuku line ids) with T1–T5, T7–T10; `NOT_KINDS` gains `soroban`; `KidFacts.solidSkillIds`, now `learnedSkillIds` (amendment 16; arithmetic publishes it from the explanation it computes), `tableFacts`, `multiplyLevel` (types; publishers come with their kinds); `LevelInfo.note` and `LevelInfo.max` + `LevelPanel` draws them (shared with number-size; whichever PR lands first adds them); `ItemFacts.operator`/`remainder` + the two readers (T18); `useItemClock` move (T15); the three flags' migration | PR 0 | one capable builder |
| **PR 2 Times tables** | the kind folder, registry lines, presets, T6/T11/T12/T13/T14, e2e | PR 1 | builder A |
| **PR 3 Multiply** | the kind folder (uses `multiplySteps`, slips, generate, the help view), registry lines, preset, tests, e2e | PR 1 | builder B |
| **PR 4 Divide** | the kind folder (`divideSteps`, the two-box answer, the revise help), registry lines, preset, tests, e2e | PR 1 (reads `multiplyLevel`; absent = level 1 = not yet, so it builds and tests without PR 3) | builder C |
| **PR 5 Readout** | `standing-readout.ts`, run on a prod snapshot, the owner's table | PR 2–4 | fast |

PR 2, 3 and 4 run in parallel after PR 1. They collide only on the one line each adds to `registry.ts`,
`planner-registry.ts`, `browser-registry.ts`, the conformance fixtures list and the three tests that
enumerate kinds (T14): trivial merges, in landing order. The help view (`StepHelp.tsx`: picture + overlay +
say + Back/Next) is wanted by PR 3 and PR 4: it goes in **PR 1** under `components/practice/session/` as a
kind-neutral view taking a `Worked`, so neither kind folder owns it and neither forks it. Review each PR at
the tier that built it; one review per PR, then ship.

---

## 15. Risks, and what to cut first

1. **The help's bead arrows on a wide board.** `HelpAbacus` is used at 3–5 columns today; at 9 it may
   be cramped on a phone. Measure in PR 1 with Storybook at 390 px; if it fails, the picture shows only the
   working R rods (≤ 5) and says "the right-hand rods". Cut first if it costs more than a day.
2. **The first-digit estimate at level 10 (3÷2)** can need two revisions on some problems; the generator
   filters to ≤ 1 (T3). If the filter starves a level, the level draws from exact mode (no revise step)
   and loses the lesson, not the session.
3. **Solid-skill facts for a kid with little arithmetic history**: `solidSkillIds` may be empty for a kid
   who plainly adds, locking Multiply out. The readout (§4.4) caught it, for kids with long histories too;
   amendment 16 (the gates read `learnedSkillIds`) is the fix, and supersedes the `practiceLevel: 'visual'`
   fallback once named here.
4. **Per-kid rods depend on PR 0**; until it lands, the kinds build against the account's setting through
   the same fact name, and the two owner kids both read 4. Nothing else in this spec moves.
5. **Three new tiles on the start screen at once** lengthen the + Add list; K6b's list already scrolls.
   No change proposed.
6. **Cut order** if time runs short: the Times tables clock levels (6–7) → Divide level 10 → the slips (keep
   `Not quite.`) → Divide altogether (Multiply alone is a release; the owner asked for both, so this is last).

---

## 16. Copy (ids for the plan-of-record merge to renumber as C-rows)

| Id | Text |
|---|---|
| TT1 sentence | `Quick times-table facts, from the 2s to the 9s.` |
| TT2 not yet | — (always ready) |
| TT3 levels | as L1 |
| TT4 time up | `Time's up.` (= C56) |
| MU1 sentence | `Multiply on the abacus, the way soroban schools teach it.` |
| MU2 not yet | `opens when adding on the abacus is solid: {done} of 3 skills.` |
| MU3 levels | as L2 |
| MU4 button | `Show me` (on an item that has come back) |
| MU5 / DV7 last time | `Last time: {slip line}` |
| MU7 not yet, too few rods | `Multiply needs an abacus with at least {min} rods; {name}'s has {rods}.` (Amended 2026-11-30: when the kid's rods fit no level, `fit(rods) = 0`; `{min}` is level 1's `rodsFor`. No `Levels past…` note goes with it, and the planner builds no part.) |
| MU-S1, MU-A1 … MU-R1 | as §8.5 |
| MU-E1 … MU-E3 | as §9 |
| DV1 sentence | `Divide on the abacus, with remainders.` |
| DV2 not yet | `opens when Multiply reaches level 6. Multiply is at level {n}.` |
| DV3 not yet | `opens when taking away on the abacus is solid: {done} of 3 skills.` |
| DV4 levels | as L3 |
| DV5 note | `Some of these leave a remainder.` |
| DV6 button | `Show me` |
| DV8 not yet, too few rods | `Divide needs an abacus with at least {min} rods; {name}'s has {rods}.` (Added 2026-11-30, MU7's form: when the kid's rods fit no level, `fit(rods) = 0`; `{min}` is level 1's `rodsFor`. It stands before DV2 and DV3; no `Levels past…` note goes with it, and the planner builds no part.) |
| DV-S1, DV-Q1 … DV-R3 | as §8.5 |
| DV-E1 … DV-E4 | as §9 |
| SH1 cap note | `Levels past {fit} need a wider abacus.` (Amended 2026-11-30: the level panel draws the rods as their own line under it, `{Name}'s abacus: {rods} rods`, with `(not set yet)` when they are not saved for the kid, and a grown-up's Change/Set that saves the kid's `columns` in place (`LevelInfo.rods`); the note no longer sends anyone to Abacus Studio. Was: `… {Name}'s abacus is set to {rods} rods — if it has more, change it in Abacus Studio.`) |
| SH2 looks mastered | = C15 `At the top level for three sessions in a row.` |

---

## 17. Questions only the owner can answer

1. **The names.** Answered 2026-11-29: Times tables, Multiply, Divide.
2. **Which abacus is each kid's**: save each kid's abacus in Abacus Studio (4 and 17 columns), since the
   ladders are bounded by it and nobody else can say.
3. **Whether a kid with a wide abacus should ever be shown the school's full layout** (the second number set
   at the left). This spec says no, one layout for everyone (D12); it is a setting later if he wants it.
4. **Whether to turn Times tables on for a kid before Multiply** (it has no prerequisite): the drill makes
   Multiply's problems better aimed, but it is a fourth keypad drill on the screen.

---

## 18. What this spec did not verify

- `HelpAbacus` at 9 columns on a phone (risk 1).
- That `analyzeStepSkillsMemoized` answers a non-empty list for every product step at 5-rod board values
  (it returns `[]` when the unified sequence throws, `utils/problemGenerator.ts:243`); T1's "skills
  non-empty" is the check, and an empty list on a product step is treated by the filter as outside the
  allowed set.
- The readiness explanation's `readyBeforeVetoSkillIds` includes `basic.*` skills for real kids (the
  readout, §4.4, found it often does not; amendment 16 moved the gates to `learnedSkillIds`).
