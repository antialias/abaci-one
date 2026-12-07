/**
 * Flash's level as three dials (A47): how many numbers flash, how long each
 * shows, and how hard the sums are, each found separately. The tables, the
 * bounds a kid's ready skills set, the generator constraints a problem at a
 * set of dials is made with, and the one rule that moves the dials after
 * every counted first try, in both modes:
 *
 * - Finding (on screen "Find the level"): one dial at a time, numbers, then
 *   seconds each, then sums. A right answer steps that dial one harder; a
 *   miss steps it back one and finds it; a right answer at its last step
 *   finds it too. Found where the kid was just right, the next dial steps
 *   harder at once (the owner's run: 2 ✓ 3 ✓ 4 ✓ 5 ✗, then 1.5 s ✓ 1 s ✗,
 *   then 7 + 8 ✓ 23 + 50 ✗: eight problems). Every start first finds a
 *   foothold, the easiest included: while the kid misses, one dial steps
 *   easier per miss, in turn, where there is room, and nothing is found;
 *   at the easiest a miss changes nothing. The level it lands on is always
 *   one the kid has just answered right. All three found → everyday.
 * - Everyday: points for right answers (quick 2, slow or watched again 1; a
 *   miss zeroes them) step one dial harder in turn; two misses in a row step
 *   one dial easier at once, undoing the latest step harder first.
 *
 * A right answer never moves a kid down (A38.2); a give-up is a miss. The
 * run's dials are always those the next slot was made at (`settleDials`).
 * Listening and Read the abacus keep the shared ladder. Pure, client-safe:
 * the start screen and the summary import it.
 */

import type { GeneratedProblem, ProblemConstraints } from '@/db/schema/session-plans'
import { ANSWER_SECONDS, FLASH_LEVELS, FLASH_STEPS, flashLevel } from './levels'

// ---------------------------------------------------------------------------
// The dials and their steps
// ---------------------------------------------------------------------------

/** How many numbers flash */
export type FlashNumbers = 2 | 3 | 4 | 5 | 6 | 7
/** How long each number's interval lasts, ms */
export type FlashPerTermMs = 2000 | 1500 | 1000 | 700
/** How hard each sum is: `3 + 5`, `7 + 8`, `23 + 50`, `67 + 14` */
export type FlashSums = 1 | 2 | 3 | 4

/** One Flash level: a value on each dial (decisions §3's names, everywhere) */
export interface FlashDials {
  numbers: FlashNumbers
  perTermMs: FlashPerTermMs
  sums: FlashSums
}

export type FlashDialId = keyof FlashDials

/** The dials' one order: finding finds them in it, everyday goes round it, a foothold steps it */
export const FLASH_DIAL_ORDER: readonly FlashDialId[] = ['numbers', 'perTermMs', 'sums']

/** One sums step: its example, its digits, and whether carrying is kept out or asked for */
export interface FlashSumsStep {
  sums: FlashSums
  /** The example a grown-up sees (decisions §5) */
  label: string
  /** Digits in a number: 1, or 2 with the first number two-digit */
  digits: 1 | 2
  /** `forbid`: no ten crossed, adding or taking away; `target`: at least one carry or borrow */
  carry: 'forbid' | 'target'
}

/** Each dial's steps, easiest first, with the labels the panel shows (decisions §5) */
export const FLASH_DIALS = {
  numbers: [2, 3, 4, 5, 6, 7],
  perTermMs: [2000, 1500, 1000, 700],
  sums: [1, 2, 3, 4],
} as const satisfies { [K in FlashDialId]: readonly FlashDials[K][] }

export const FLASH_NUMBERS_LABELS: Readonly<Record<FlashNumbers, string>> = {
  2: '2',
  3: '3',
  4: '4',
  5: '5',
  6: '6',
  7: '7',
}

export const FLASH_PER_TERM_LABELS: Readonly<Record<FlashPerTermMs, string>> = {
  2000: '2',
  1500: '1.5',
  1000: '1',
  700: '0.7',
}

/** Decisions §1: steps 1 and 3 keep every ten out; steps 2 and 4 ask for one the kid has ready */
export const FLASH_SUMS: readonly FlashSumsStep[] = [
  { sums: 1, label: '3 + 5', digits: 1, carry: 'forbid' },
  { sums: 2, label: '7 + 8', digits: 1, carry: 'target' },
  { sums: 3, label: '23 + 50', digits: 2, carry: 'forbid' },
  { sums: 4, label: '67 + 14', digits: 2, carry: 'target' },
]

/** A dial value's label, as the panel shows it */
export function flashDialLabel(id: FlashDialId, value: number): string {
  if (id === 'numbers') return FLASH_NUMBERS_LABELS[value as FlashNumbers] ?? String(value)
  if (id === 'perTermMs') return FLASH_PER_TERM_LABELS[value as FlashPerTermMs] ?? String(value)
  return FLASH_SUMS.find((s) => s.sums === value)?.label ?? String(value)
}

/** The easiest of all three: a first Flash starts here */
export const FLASH_EASIEST: FlashDials = { numbers: 2, perTermMs: 2000, sums: 1 }

/** The everyday rule's numbers (A47 §5), in one place */
export const FLASH_EVERYDAY = {
  /** Points of right answers that step one dial harder */
  runGoal: 10,
  /** A quick right: within `quickMs`, no Watch again, not idle-capped */
  quickPoints: 2,
  /** A right but slow, or right after Watch again (A43.1 keeps it right) */
  slowPoints: 1,
  /** From the moment the last number went blank (A33 §5) */
  quickMs: 5000,
  /** Misses in a row that step one dial easier at once */
  missesForEasier: 2,
  /** The session's first problem: this many numbers fewer (never below the dial's easiest) */
  warmUpFewer: 1,
} as const

/** Finding's rules' numbers, in one place */
export const FLASH_FINDING = {
  /** Days since the last Flash that turn finding on (`gap`) */
  gapDays: 21,
  /**
   * Give-ups among one session's counted first tries that turn finding on
   * for the next (`gave-up`). A single one is a miss like any other and
   * changes nothing about the next start (the owner, 2026-12-06: an
   * inviting button must not make one tap restart the finding)
   */
  giveUps: 2,
  /**
   * The most counted first tries finding takes once the kid has answered
   * one right (that try included), from any start and any answers: every
   * try from then on steps the dial being found harder (at most 5 + 3 + 3
   * = 11, a dial climbing only while it is being found) or finds one (3),
   * so 14. Before the first right answer finding can last as long as the
   * kid misses (it never lands on a level not answered right; review F4).
   */
  maxTriesFromFirstRight: 14,
} as const

// ---------------------------------------------------------------------------
// Bounds: what this kid's ready skills can make
// ---------------------------------------------------------------------------

/**
 * What a kid's ready skills let Flash ask, fixed for a part. Decisions §1:
 * the numbers end at 5 while sums is `3 + 5` (one-digit numbers never
 * crossing a ten cannot be strung longer reliably), at 7 otherwise, for
 * every kid; the carrying steps are offered only with an adding
 * ten-complement ready (`sums` lists the steps offered, ascending).
 */
export interface FlashBounds {
  /** The numbers dial's last step at each sums step (index = sums − 1) */
  numbersMaxAtSums: readonly [number, number, number, number]
  /** The sums steps offered, ascending: [1, 3] or [1, 2, 3, 4] */
  sums: readonly FlashSums[]
}

export const FLASH_NUMBERS_MAX_AT_SUMS = [5, 7, 7, 7] as const

/** The ten-crossing skills' categories: carrying and borrowing (decisions §1) */
const TEN_CATEGORIES = ['tenComplements', 'tenComplementsSub'] as const
const CASCADING = ['cascadingCarry', 'cascadingBorrow'] as const

/**
 * The bounds a kid's ready skill ids set. Steps 2 and 4 need an adding
 * ten-complement (`tenComplements.*`) ready: a one-digit sum cannot borrow
 * without first carrying past nine, so a borrowing skill alone cannot make
 * step 2 (the generator then silently gives a sum with no ten crossed).
 */
export function boundsOf(readySkillIds: Iterable<string>): FlashBounds {
  let carries = false
  for (const id of readySkillIds) {
    if (id.startsWith('tenComplements.')) carries = true
  }
  return {
    numbersMaxAtSums: FLASH_NUMBERS_MAX_AT_SUMS,
    sums: carries ? [1, 2, 3, 4] : [1, 3],
  }
}

/** Whether every dial is a step these bounds offer */
export function withinBounds(dials: FlashDials, bounds: FlashBounds): boolean {
  return (
    (FLASH_DIALS.numbers as readonly number[]).includes(dials.numbers) &&
    (FLASH_DIALS.perTermMs as readonly number[]).includes(dials.perTermMs) &&
    bounds.sums.includes(dials.sums) &&
    dials.numbers <= bounds.numbersMaxAtSums[dials.sums - 1]
  )
}

/**
 * The nearest dials these bounds offer: sums down to the nearest offered
 * step at most it (the easiest offered when none is), then numbers down to
 * that step's last; an unknown value on a dial takes the nearest step
 */
export function clampDials(dials: FlashDials, bounds: FlashBounds): FlashDials {
  const sums = [...bounds.sums].reverse().find((s) => s <= dials.sums) ?? bounds.sums[0]
  const nearest = <T extends number>(steps: readonly T[], value: number): T =>
    steps.reduce((best, s) => (Math.abs(s - value) < Math.abs(best - value) ? s : best))
  const numbers = Math.min(
    nearest(FLASH_DIALS.numbers, dials.numbers),
    bounds.numbersMaxAtSums[sums - 1]
  ) as FlashNumbers
  return { numbers, perTermMs: nearest(FLASH_DIALS.perTermMs, dials.perTermMs), sums }
}

/** A dial's steps these bounds offer, easiest first, given the other dials */
function stepsOf(id: FlashDialId, bounds: FlashBounds): readonly number[] {
  return id === 'sums' ? bounds.sums : FLASH_DIALS[id]
}

/**
 * The dials with one dial a step harder (+1) or easier (−1), or null when
 * that step is not offered (the dial is at its end, or the other dials'
 * bounds forbid it: sums cannot go back to `3 + 5` while 6 or 7 numbers)
 */
export function stepDial(
  dials: FlashDials,
  id: FlashDialId,
  direction: 1 | -1,
  bounds: FlashBounds
): FlashDials | null {
  const steps = stepsOf(id, bounds)
  const at = steps.indexOf(dials[id])
  const value = at < 0 ? undefined : steps[at + direction]
  if (value === undefined) return null
  const next = { ...dials, [id]: value } as FlashDials
  return withinBounds(next, bounds) ? next : null
}

/**
 * Every dial's steps, easiest first, each with its label and whether it is
 * offered with the other dials where they are (for the start screen's
 * stepper rows; the panel orders them as it shows them)
 */
export function dialOptionsOf(
  dials: FlashDials,
  bounds: FlashBounds
): Record<FlashDialId, { value: number; label: string; offered: boolean }[]> {
  const optionsOf = (id: FlashDialId) =>
    (FLASH_DIALS[id] as readonly number[]).map((value) => ({
      value,
      label: flashDialLabel(id, value),
      offered: withinBounds({ ...dials, [id]: value } as FlashDials, bounds),
    }))
  return {
    numbers: optionsOf('numbers'),
    perTermMs: optionsOf('perTermMs'),
    sums: optionsOf('sums'),
  }
}

/** A stored value as dials, when it is one (a grown-up's `settings.dials`, a part's run) */
export function parseFlashDials(value: unknown): FlashDials | null {
  if (typeof value !== 'object' || value === null) return null
  const { numbers, perTermMs, sums } = value as Record<string, unknown>
  if (!(FLASH_DIALS.numbers as readonly unknown[]).includes(numbers)) return null
  if (!(FLASH_DIALS.perTermMs as readonly unknown[]).includes(perTermMs)) return null
  if (!(FLASH_DIALS.sums as readonly unknown[]).includes(sums)) return null
  return { numbers, perTermMs, sums } as FlashDials
}

export function sameDials(a: FlashDials, b: FlashDials): boolean {
  return a.numbers === b.numbers && a.perTermMs === b.perTermMs && a.sums === b.sums
}

// ---------------------------------------------------------------------------
// The problem at a set of dials
// ---------------------------------------------------------------------------

type SkillSet = NonNullable<ProblemConstraints['allowedSkills']>

/** Every ten-crossing skill, ready or not: steps 1 and 3 forbid them all */
function allTenSkills(): SkillSet {
  const tens: Record<string, Record<string, boolean>> = {
    tenComplements: {},
    tenComplementsSub: {},
    advanced: { cascadingCarry: true, cascadingBorrow: true },
  }
  for (let n = 1; n <= 9; n++) {
    tens.tenComplements[`${n}=10-${10 - n}`] = true
    tens.tenComplementsSub[`-${n}=+${10 - n}-10`] = true
  }
  return tens as SkillSet
}

/** The ready ten-crossing skills among the allowed ones: steps 2 and 4 target them */
function readyTenSkills(allowed: SkillSet | undefined): SkillSet {
  const target: Record<string, Record<string, boolean>> = {}
  const allowedByCategory = (allowed ?? {}) as Record<string, Record<string, boolean> | undefined>
  for (const category of TEN_CATEGORIES) {
    for (const [skill, on] of Object.entries(allowedByCategory[category] ?? {})) {
      if (on) target[category] = { ...target[category], [skill]: true }
    }
  }
  for (const skill of CASCADING) {
    if (allowedByCategory.advanced?.[skill]) {
      target.advanced = { ...target.advanced, [skill]: true }
    }
  }
  return target as SkillSet
}

function mergeSkills(a: SkillSet | undefined, b: SkillSet): SkillSet {
  const merged: Record<string, Record<string, boolean>> = {}
  for (const set of [a ?? {}, b] as Record<string, Record<string, boolean> | undefined>[]) {
    for (const [category, skills] of Object.entries(set)) {
      merged[category] = { ...merged[category], ...skills }
    }
  }
  return merged as SkillSet
}

/**
 * The generator constraints a problem at these dials is made with (decisions
 * §1): the base's allowed skills (the kid's linear-ready set, as today,
 * take-away numbers included); exactly `numbers` terms; one digit, or two
 * with the first number two-digit; steps 1 and 3 forbid every ten-crossing
 * skill (adding and taking away, and the cascading ones), steps 2 and 4
 * target the kid's ready ones among them. The pace is not a constraint.
 */
export function constraintsOf(
  dials: FlashDials,
  base: Pick<ProblemConstraints, 'allowedSkills' | 'forbiddenSkills'>
): ProblemConstraints {
  const step = FLASH_SUMS[dials.sums - 1]
  return {
    allowedSkills: base.allowedSkills,
    targetSkills: step.carry === 'target' ? readyTenSkills(base.allowedSkills) : {},
    forbiddenSkills:
      step.carry === 'forbid'
        ? mergeSkills(base.forbiddenSkills, allTenSkills())
        : (base.forbiddenSkills ?? {}),
    termCount: { min: dials.numbers, max: dials.numbers },
    digitRange: { min: step.digits, max: step.digits },
  }
}

/**
 * Whether adding `term` (negative: taking it away) to `total` crosses a ten
 * in some column: a carry or a borrow, what a ten-complement does on the
 * abacus
 */
export function crossesTen(total: number, term: number): boolean {
  const size = Math.abs(term)
  for (let place = 10; place <= 10 * Math.max(total, size, 1); place *= 10) {
    const low = total % place
    const add = size % place
    if (term >= 0 ? low + add >= place : low < add) return true
  }
  return false
}

/**
 * Whether a problem fits its dials, read from its terms alone: exactly the
 * dial's numbers, each of the step's digits at most (the first two-digit at
 * steps 3 and 4), the running total never below zero, its answer their sum,
 * and no ten crossed at steps 1 and 3 or at least one at steps 2 and 4
 */
export function fits(
  problem: Pick<GeneratedProblem, 'terms' | 'answer'>,
  dials: FlashDials
): boolean {
  const step = FLASH_SUMS[dials.sums - 1]
  const { terms } = problem
  if (terms.length !== dials.numbers) return false
  const most = 10 ** step.digits - 1
  if (!terms.every((t) => Number.isInteger(t) && t !== 0 && Math.abs(t) <= most)) return false
  if (step.digits === 2 && terms[0] < 10) return false
  let total = 0
  let crossings = 0
  for (const term of terms) {
    if (crossesTen(total, term)) crossings++
    total += term
    if (total < 0) return false
  }
  if (total !== problem.answer) return false
  return step.carry === 'forbid' ? crossings === 0 : crossings > 0
}

/** Seconds one item takes at these dials: the flash, then the answer (sizes the part) */
export function secondsPerItemOf(dials: FlashDials): number {
  return (dials.numbers * dials.perTermMs) / 1000 + ANSWER_SECONDS
}

// ---------------------------------------------------------------------------
// The old nine-step ladder (old parts, old tries, an old `settings.level`)
// ---------------------------------------------------------------------------

/**
 * The dials an old level meant: its numbers and seconds, and sums 3, nearest
 * to the old parts' one- or two-digit numbers with carrying neither kept out
 * nor asked for
 */
export function dialsOfLegacyLevel(level: number): FlashDials {
  const { terms, perTermMs } = flashLevel(level)
  return { numbers: terms as FlashNumbers, perTermMs: perTermMs as FlashPerTermMs, sums: 3 }
}

/**
 * The old level nearest these dials (an older bundle's "Level n of 9"): the
 * fewest steps apart on the numbers and seconds dials, the easier on a tie;
 * every old level's own dials give it back
 */
export function legacyLevelOf(dials: FlashDials): number {
  const numbersAt = (n: number) => (FLASH_DIALS.numbers as readonly number[]).indexOf(n)
  const msAt = (ms: number) => (FLASH_DIALS.perTermMs as readonly number[]).indexOf(ms)
  let best = 1
  let bestDistance = Number.POSITIVE_INFINITY
  for (const { level, terms, perTermMs } of FLASH_LEVELS) {
    const distance =
      Math.abs(numbersAt(terms) - numbersAt(dials.numbers)) +
      Math.abs(msAt(perTermMs) - msAt(dials.perTermMs))
    if (distance < bestDistance) {
      best = level
      bestDistance = distance
    }
  }
  return Math.min(FLASH_STEPS, best)
}

// ---------------------------------------------------------------------------
// The run: the engine's state on the part
// ---------------------------------------------------------------------------

/** Why finding turned itself on (approved spec §2's table, plus old Flash history) */
export type FlashReason =
  | 'first'
  | 'hand'
  | 'gap'
  | 'gave-up'
  | 'unfinished'
  | 'switch'
  | 'new-dials'

/**
 * How a dial was found, recorded in the step that found it (the summary's
 * card reads it): a miss at `at` (the dial's value in the try missed); no
 * step harder because the dial was at its hardest (`top`), because numbers
 * was at the cap for its sums step while a harder sums step allows more
 * (`sums`), or because this kid's skills offer none (`skills`, also when the
 * generator could not make the step)
 */
export type FlashFoundHow =
  | { by: 'miss'; at: number }
  | { by: 'top' }
  | { by: 'sums' }
  | { by: 'skills' }

export type FlashFoundHows = { [K in FlashDialId]?: FlashFoundHow }

export interface FlashFindingRun {
  mode: 'finding'
  reason: FlashReason
  dials: FlashDials
  found: { [K in FlashDialId]: boolean }
  /** How each found dial was found; absent on a run stored before it was recorded */
  how?: FlashFoundHows
  /** For `gap`: whole weeks since the last Flash, as the start worked them out */
  gapWeeks?: number
  /** False until the first right answer: before it a miss only steps a dial easier */
  foothold: boolean
  /** The dial a foothold's next miss steps easier (they take turns) */
  footholdNext: FlashDialId
  /** The dials of the newest right answer while finding: a miss that steps back to them moves on */
  lastRight: FlashDials | null
  bounds: FlashBounds
}

export interface FlashEverydayRun {
  mode: 'everyday'
  dials: FlashDials
  /** Points toward the next step harder */
  run: number
  missesInRow: number
  /** The latest step harder, while no step easier has come since: easier undoes it first */
  lastHarder: FlashDialId | null
  /** The dial the next step harder tries first */
  next: FlashDialId
  bounds: FlashBounds
  /** When finding last found the level; null when it never has */
  foundAt: string | null
  /** Set only on the part where finding ended: why it looked (the summary's card) */
  foundBy?: FlashReason
  /**
   * Set only on the part where finding ended, beside `foundBy`: the level
   * found and how each dial was (absent on a run stored before it was recorded)
   */
  found?: { dials: FlashDials; how: FlashFoundHows }
  /** Kept from the finding run with `foundBy` `gap` */
  gapWeeks?: number
}

/** The engine's state as it stands, stored on the part and rewritten with each counted first try */
export type FlashRun = FlashFindingRun | FlashEverydayRun

/** How a counted first try went, as the engine reads it */
export interface FlashVerdict {
  right: boolean
  /** Right within `quickMs`, with no Watch again and not idle-capped */
  quick: boolean
  /** The kid gave up: a miss, whatever else it says */
  gaveUp?: boolean
}

/** A counted first try as the engine's verdict (A47 §5's quick; a give-up is never right) */
export function flashVerdictOf(t: {
  isCorrect: boolean
  responseTimeMs?: number | null
  again?: number | null
  wasIdleCapped?: boolean | null
  gaveUp?: boolean | null
}): FlashVerdict {
  const gaveUp = t.gaveUp === true
  const right = t.isCorrect && !gaveUp
  const quick =
    right &&
    typeof t.responseTimeMs === 'number' &&
    t.responseTimeMs <= FLASH_EVERYDAY.quickMs &&
    !t.again &&
    !t.wasIdleCapped
  return { right, quick, ...(gaveUp ? { gaveUp: true } : {}) }
}

/** A finding run starting at these dials, its foothold still to find (from the easiest too) */
export function findingRunOf(
  reason: FlashReason,
  dials: FlashDials,
  bounds: FlashBounds
): FlashFindingRun {
  const start = clampDials(dials, bounds)
  return {
    mode: 'finding',
    reason,
    dials: start,
    found: { numbers: false, perTermMs: false, sums: false },
    foothold: false,
    footholdNext: 'numbers',
    lastRight: null,
    bounds,
  }
}

/** An everyday run at these dials, its points and misses at zero */
export function everydayRunOf(
  dials: FlashDials,
  bounds: FlashBounds,
  carried?: Pick<FlashEverydayRun, 'lastHarder' | 'next' | 'foundAt'>
): FlashEverydayRun {
  const start = clampDials(dials, bounds)
  const keepsLastHarder = carried?.lastHarder && sameDials(start, dials)
  return {
    mode: 'everyday',
    dials: start,
    run: 0,
    missesInRow: 0,
    lastHarder: keepsLastHarder ? (carried?.lastHarder ?? null) : null,
    next: carried?.next ?? 'numbers',
    bounds,
    foundAt: carried?.foundAt ?? null,
  }
}

function after(id: FlashDialId): FlashDialId {
  return FLASH_DIAL_ORDER[(FLASH_DIAL_ORDER.indexOf(id) + 1) % FLASH_DIAL_ORDER.length]
}

/** The dials in turn from `first`, round once */
function inTurnFrom(first: FlashDialId): FlashDialId[] {
  const i = FLASH_DIAL_ORDER.indexOf(first)
  return [...FLASH_DIAL_ORDER.slice(i), ...FLASH_DIAL_ORDER.slice(0, i)]
}

/**
 * The finding run with the first dial not yet found stepped one harder from
 * dials the kid has just answered right; a dial with no step harder is found
 * there and the next one tries (a right answer at a dial's last step finds
 * it). All found: everyday at these dials, a combination just answered right.
 */
/** Why a dial has no step harder from these dials */
function stopOf(dials: FlashDials, id: FlashDialId, bounds: FlashBounds): FlashFoundHow {
  const steps = FLASH_DIALS[id] as readonly number[]
  if (dials[id] === steps[steps.length - 1]) return { by: 'top' }
  if (
    id === 'numbers' &&
    dials.numbers === bounds.numbersMaxAtSums[dials.sums - 1] &&
    bounds.sums.some((s) => s > dials.sums && bounds.numbersMaxAtSums[s - 1] > dials.numbers)
  ) {
    return { by: 'sums' }
  }
  return { by: 'skills' }
}

function climb(
  run: FlashFindingRun,
  dials: FlashDials,
  found: FlashFindingRun['found'],
  at: string,
  how: FlashFoundHows = run.how ?? {}
): FlashRun {
  const nowFound = { ...found }
  const nowHow = { ...how }
  for (const id of FLASH_DIAL_ORDER) {
    if (nowFound[id]) continue
    const harder = stepDial(dials, id, 1, run.bounds)
    if (harder) {
      return {
        ...run,
        dials: harder,
        found: nowFound,
        how: nowHow,
        foothold: true,
        lastRight: dials,
      }
    }
    nowFound[id] = true
    nowHow[id] = stopOf(dials, id, run.bounds)
  }
  return toEveryday(run, dials, at, nowHow)
}

function stepFinding(run: FlashFindingRun, verdict: FlashVerdict, at: string): FlashRun {
  const right = verdict.right && !verdict.gaveUp
  const { bounds } = run
  if (right) return climb(run, run.dials, run.found, at)

  // No foothold yet: each miss steps the next dial in turn one easier,
  // nothing found; at the easiest a miss changes nothing (finding stays on)
  if (!run.foothold) {
    for (const id of inTurnFrom(run.footholdNext)) {
      const easier = stepDial(run.dials, id, -1, bounds)
      if (easier) return { ...run, dials: easier, footholdNext: after(id) }
    }
    return run
  }

  // A miss steps the dial being found back one (or holds it at its first step): found
  const dial = FLASH_DIAL_ORDER.find((id) => !run.found[id])
  if (!dial) return toEveryday(run, run.dials, at, run.how ?? {})
  const dials = stepDial(run.dials, dial, -1, bounds) ?? run.dials
  const found = { ...run.found, [dial]: true }
  const how: FlashFoundHows = { ...run.how, [dial]: { by: 'miss', at: run.dials[dial] } }
  // Back where the kid was just right: the next dial climbs from there at once
  if (run.lastRight && sameDials(dials, run.lastRight)) return climb(run, dials, found, at, how)
  if (FLASH_DIAL_ORDER.every((id) => found[id])) return toEveryday(run, dials, at, how)
  return { ...run, dials, found, how, foothold: true }
}

function toEveryday(
  run: FlashFindingRun,
  dials: FlashDials,
  at: string,
  how: FlashFoundHows
): FlashEverydayRun {
  return {
    mode: 'everyday',
    dials,
    run: 0,
    missesInRow: 0,
    lastHarder: null,
    next: 'numbers',
    bounds: run.bounds,
    foundAt: at,
    foundBy: run.reason,
    found: { dials, how },
    ...(run.gapWeeks !== undefined ? { gapWeeks: run.gapWeeks } : {}),
  }
}

function stepEveryday(run: FlashEverydayRun, verdict: FlashVerdict): FlashEverydayRun {
  const right = verdict.right && !verdict.gaveUp
  const { bounds } = run
  if (right) {
    const points =
      run.run + (verdict.quick ? FLASH_EVERYDAY.quickPoints : FLASH_EVERYDAY.slowPoints)
    if (points < FLASH_EVERYDAY.runGoal) return { ...run, run: points, missesInRow: 0 }
    // One dial harder, in turn, skipping a dial at its end
    for (const id of inTurnFrom(run.next)) {
      const harder = stepDial(run.dials, id, 1, bounds)
      if (harder) {
        return { ...run, dials: harder, run: 0, missesInRow: 0, lastHarder: id, next: after(id) }
      }
    }
    return { ...run, run: 0, missesInRow: 0 }
  }
  const misses = run.missesInRow + 1
  if (misses < FLASH_EVERYDAY.missesForEasier) return { ...run, run: 0, missesInRow: misses }
  // One dial easier at once: the latest step harder undone, else numbers, seconds, sums
  const order = run.lastHarder
    ? [run.lastHarder, ...FLASH_DIAL_ORDER.filter((id) => id !== run.lastHarder)]
    : FLASH_DIAL_ORDER
  for (const id of order) {
    const easier = stepDial(run.dials, id, -1, bounds)
    if (easier) return { ...run, dials: easier, run: 0, missesInRow: 0, lastHarder: null }
  }
  return { ...run, run: 0, missesInRow: 0, lastHarder: null }
}

/**
 * The run after one counted first try (`at` is its time, stamped as
 * `foundAt` when finding ends). Pure: the try's write may re-run it. A run
 * whose dials its bounds no longer offer is first brought within them.
 */
export function stepDials(run: FlashRun, verdict: FlashVerdict, at: string): FlashRun {
  const dials = clampDials(run.dials, run.bounds)
  const within = sameDials(dials, run.dials) ? run : { ...run, dials }
  return within.mode === 'finding'
    ? stepFinding(within, verdict, at)
    : stepEveryday(within, verdict)
}

/**
 * The run once the next slot is made (A47, review F3), given the dials that
 * slot was actually made at: the run's dials are always those. When the
 * kid's skills could not make a problem at the run's dials (the slot fell
 * back to easier ones, `./make.ts`):
 *
 * - finding, after a right answer: the dial being found could not step
 *   harder, a bound met at run time, so it is found where the kid was just
 *   right and the next dial climbs from there at once (as at a table's
 *   bound); the caller makes the slot again at the new dials;
 * - finding before a right answer: the run takes the made dials;
 * - everyday: the run takes the made dials and its points start over, so it
 *   does not try the same step on every problem.
 *
 * Each settle in finding either takes the made dials or finds a dial, so
 * making and settling in turn ends within a few rounds. Pure.
 */
export function settleDials(run: FlashRun, made: FlashDials, at: string): FlashRun {
  if (sameDials(made, run.dials)) return run
  if (run.mode === 'everyday') return { ...run, dials: made, run: 0, lastHarder: null }
  const dial = FLASH_DIAL_ORDER.find((id) => !run.found[id])
  if (run.lastRight && dial && run.dials[dial] !== run.lastRight[dial]) {
    return climb(run, run.lastRight, { ...run.found, [dial]: true }, at, {
      ...run.how,
      [dial]: { by: 'skills' },
    })
  }
  return { ...run, dials: made }
}

/**
 * The session's first problem's dials in everyday mode (A47 §5, decisions
 * §6): one number fewer, a warm-up; null when there is none (finding, or
 * numbers already at its first step). Its try moves the run as any other;
 * the run's dials stay at the level.
 */
export function warmUpDialsOf(run: FlashRun): FlashDials | null {
  if (run.mode !== 'everyday') return null
  const steps = FLASH_DIALS.numbers as readonly number[]
  const at = steps.indexOf(run.dials.numbers)
  if (at < FLASH_EVERYDAY.warmUpFewer) return null
  return { ...run.dials, numbers: steps[at - FLASH_EVERYDAY.warmUpFewer] as FlashNumbers }
}
