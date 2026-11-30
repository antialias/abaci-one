/**
 * Multiply's and Divide's problems from the kid's skills and facts
 * (multiply-divide §6). Pure but for the random draws and the ids, which are
 * injected as Friends' `friendsItems` has them (`parts/friends/plan.ts`):
 * the same inputs and the same `random` give the same items. Never throws.
 *
 * Per item: draw up to 12 candidates uniformly from the level's shape; work
 * each through the engine (`multiplySteps`, `divideSteps`); keep those whose
 * product steps (`add`, `subtract`, and a revision's add-back) use only
 * allowed bead skills, whose table lines are not shaky, that fit the rods,
 * that are not the previous item, and that keep the level's own rule; score
 * them toward the skills the kid practises; the first best wins.
 *
 * The level is clamped into the levels the rods fit (and, for Multiply, the
 * levels the kid's skills reach: `multiplySkillFit`); a level that is not a
 * number is level 1, and an abacus too narrow for level 1 gets no items.
 * Every item fits the rods. An item taken by a fallback, not passing the
 * filter, is marked `relaxed`.
 */

import {
  DIVIDE_LEVELS,
  DIVIDE_NEEDS,
  fit as levelsFit,
  MULTIPLY_LEVELS,
  MULTIPLY_NEEDS,
  multiplySkillFit,
} from './levels'
import { divideSteps, multiplySteps, rodsOf, type Worked } from './steps'

export interface MultiplyItem {
  itemId: string
  /** The multiplicand, set on the rods */
  a: number
  /** The multiplier, held on the screen */
  b: number
  /** Taken by a fallback: it does not pass the kid's skill or table filter (or the level's rule) */
  relaxed?: true
}

export interface DivideItem {
  itemId: string
  dividend: number
  divisor: number
  /** Taken by a fallback: it does not pass the kid's skill or table filter (or the level's rule) */
  relaxed?: true
}

export interface ProblemInputs {
  /** The level, 1-based, on the kind's ladder (`MULTIPLY_LEVELS`, `DIVIDE_LEVELS`); clamped into what fits */
  level: number
  /** `facts.abacusRods`: every item fits it */
  rods: number
  /** `facts.learnedSkillIds` */
  learned: ReadonlySet<string>
  /** `facts.practisingSkillIds` */
  practising: ReadonlySet<string>
  /** `facts.tableFacts`, as sets of kuku line ids (`kukuLineId`); null without a history */
  tableFacts: { known: ReadonlySet<string>; shaky: ReadonlySet<string> } | null
  count: number
}

/** Candidates scored per item (§6.2 step 5) */
const CANDIDATES = 12
/**
 * Draws after the scored ones that look for the first candidate passing the
 * filter, before an item is taken that does not (a level whose passing
 * problems are rare for this kid: a part is still built, and on its rules)
 */
const FALLBACK_DRAWS = 200

type Pair = readonly [number, number]

/** A kuku line's id, as the Times tables history keys it: `'3x4'` (3 fours) */
export const kukuLineId = (a: number, b: number) => `${a}x${b}`

/** The kuku lines a worked problem says, by id (both numbers 2–9; lines with a 0 or a 1 are not table lines) */
export function tableLinesOf(worked: Worked): string[] {
  const lines = new Set<string>()
  for (const step of worked.steps) {
    const t = step.table
    if (t && t.a >= 2 && t.a <= 9 && t.b >= 2 && t.b <= 9) lines.add(kukuLineId(t.a, t.b))
  }
  return [...lines]
}

/** The steps whose bead work is a product: the filter and the score read these only (§6.1) */
export const productSteps = (worked: Worked) =>
  worked.steps.filter((s) => s.kind === 'add' || s.kind === 'subtract')

// ============================================================================
// The levels' shapes (L2, L3), each listed once and drawn from uniformly
// ============================================================================

const range = (lo: number, hi: number) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)

function pairs(
  as: readonly number[],
  bs: readonly number[],
  keep: (a: number, b: number) => boolean
) {
  const out: Pair[] = []
  for (const a of as) for (const b of bs) if (keep(a, b)) out.push([a, b])
  return out
}

const all = () => true
const tens = (n: number) => Math.floor(n / 10) % 10
const leading = (n: number) => Number(String(n)[0])

/** A carrying `add` step: a ten complement or a cascading carry (level 5's rule) */
const carries = (worked: Worked) =>
  worked.steps.some(
    (s) =>
      s.kind === 'add' &&
      s.skills.some(
        (skill) => skill.startsWith('tenComplements.') || skill === 'advanced.cascadingCarry'
      )
  )

const multiplyWorked = (a: number, b: number) =>
  multiplySteps(a, b, rodsOf({ op: 'multiply', multiplicand: a, multiplier: b }))

/** Multiply's shapes: `[multiplicand, multiplier]` */
function multiplyShapeOf(level: number): Pair[] {
  switch (level) {
    case 1:
      return pairs(range(1, 9), range(1, 9), (a, b) => a * b < 10 && a * b > 1)
    case 2:
      return pairs(range(2, 9), range(2, 9), (a, b) => a * b >= 10)
    case 3:
      return pairs(
        range(1, 9).map((t) => t * 10),
        range(2, 9),
        all
      )
    case 4: // 2 × 1 without a carry on the board
      return pairs(
        range(11, 99),
        range(2, 9),
        (a, b) => a % 10 !== 0 && !carries(multiplyWorked(a, b))
      )
    case 5: // 2 × 1 with at least one carry: level 4's complement
      return pairs(
        range(11, 99),
        range(2, 9),
        (a, b) => a % 10 !== 0 && carries(multiplyWorked(a, b))
      )
    case 6:
      return pairs(range(2, 9), range(10, 99), all)
    case 7:
      return pairs(range(100, 999), range(2, 9), all)
    case 8:
      return pairs(range(10, 99), range(10, 99), all)
    default:
      throw new RangeError(`Multiply has no level ${level}`)
  }
}

/** Divide's shapes: `[dividend, divisor]` */
function divideShapeOf(level: number): Pair[] {
  switch (level) {
    case 1: // one-digit quotient, no remainder
      return pairs(range(2, 81), range(2, 9), (n, d) => n % d === 0 && n / d <= 9)
    case 2: // one-digit quotient with a remainder
      return pairs(
        range(3, 89),
        range(2, 9),
        (n, d) => n % d !== 0 && Math.floor(n / d) >= 1 && n / d < 10
      )
    case 3: // tens ÷ 1, no remainder
      return pairs(
        range(1, 9).map((t) => t * 10),
        range(2, 9),
        (n, d) => (n / 10) % d === 0
      )
    case 4: // 2 ÷ 1, each digit divides: no carried-down remainder, none at the end
      return pairs(
        range(11, 99),
        range(2, 9),
        (n, d) => n % 10 !== 0 && tens(n) % d === 0 && (n % 10) % d === 0
      )
    case 5: // 2 ÷ 1 with a two-digit answer, not level 3's or 4's
      return pairs(
        range(10, 99),
        range(2, 9),
        (n, d) => leading(n) >= d && !(tens(n) % d === 0 && (n % 10) % d === 0)
      )
    case 6:
    case 7: // 2 ÷ 2
      return pairs(range(10, 99), range(10, 99), (n, d) => n >= d)
    case 8: // 3 ÷ 1 with a two-digit answer
      return pairs(range(100, 999), range(2, 9), (n, d) => leading(n) < d)
    case 9: // 3 ÷ 1 with a three-digit answer
      return pairs(range(100, 999), range(2, 9), (n, d) => leading(n) >= d)
    case 10: // 3 ÷ 2
      return pairs(range(100, 999), range(10, 99), all)
    default:
      throw new RangeError(`Divide has no level ${level}`)
  }
}

const shapes = new Map<string, readonly Pair[]>()

/** Multiply's level shape, every problem of it once (listed once per process; 18 lists in all) */
export function multiplyShape(level: number): readonly Pair[] {
  const key = `multiply:${level}`
  let shape = shapes.get(key)
  if (!shape) shapes.set(key, (shape = multiplyShapeOf(level)))
  return shape
}

/** Divide's level shape, every problem of it once */
export function divideShape(level: number): readonly Pair[] {
  const key = `divide:${level}`
  let shape = shapes.get(key)
  if (!shape) shapes.set(key, (shape = divideShapeOf(level)))
  return shape
}

// ============================================================================
// Choosing
// ============================================================================

interface Judged {
  pair: Pair
  /** Fits the rods, keeps the level's rule, and is not the previous item */
  shapeOk: boolean
  /** And every product step's skills are allowed, and no table line is shaky */
  passes: boolean
  score: number
}

/**
 * §6.2 step 5: the first best of 12; else the first that passes; else the
 * first of the shape that keeps its rules; else the first drawn. `relaxed`
 * when the one taken does not pass.
 */
function choose(draw: () => Pair, judge: (pair: Pair) => Judged): { pair: Pair; relaxed: boolean } {
  let best: Judged | null = null
  let firstShaped: Judged | null = null
  let first: Judged | null = null
  for (let i = 0; i < CANDIDATES; i++) {
    const j = judge(draw())
    first ??= j
    if (j.shapeOk) firstShaped ??= j
    if (j.passes && (!best || j.score > best.score)) best = j
  }
  if (best) return { pair: best.pair, relaxed: false }
  for (let i = 0; i < FALLBACK_DRAWS; i++) {
    const j = judge(draw())
    if (j.passes) return { pair: j.pair, relaxed: false }
    if (j.shapeOk) firstShaped ??= j
  }
  return { pair: (firstShaped ?? first)!.pair, relaxed: true }
}

/**
 * The level to draw from: a non-number is 1, else it is clamped into
 * 1 … `top`; null when `top` is 0 (no level fits)
 */
export function clampLevel(level: unknown, top: number): number | null {
  if (top < 1) return null
  const n = typeof level === 'number' && Number.isFinite(level) ? Math.floor(level) : 1
  return Math.min(top, Math.max(1, n))
}

interface Judging {
  rods: number
  allowed: ReadonlySet<string>
  practising: ReadonlySet<string>
  shaky: ReadonlySet<string>
}

/** The filter's skill and table halves, and the score (§6.2 steps 3–4) */
function skillsJudged(worked: Worked, { allowed, practising, shaky }: Judging) {
  const products = productSteps(worked)
  const allowedSkills = products.every(
    (s) => s.skills.length > 0 && s.skills.every((skill) => allowed.has(skill))
  )
  const steady = tableLinesOf(worked).every((line) => !shaky.has(line))
  const distinct = new Set(products.flatMap((s) => s.skills))
  const aimed = products.filter((s) => s.skills.some((skill) => practising.has(skill))).length
  return { passes: allowedSkills && steady, score: 3 * aimed + distinct.size }
}

const withShape = (shapeOk: boolean, judged: { passes: boolean; score: number }) => ({
  passes: shapeOk && judged.passes,
  score: judged.score,
})

function judging(inputs: ProblemInputs, needs: readonly string[]): Judging {
  return {
    rods: inputs.rods,
    allowed: new Set([...inputs.learned, ...inputs.practising, ...needs]),
    practising: inputs.practising,
    shaky: inputs.tableFacts?.shaky ?? new Set(),
  }
}

/** Each problem worked once per call (the engine is pure; board values do not depend on R ≥ `rodsOf`) */
function memo<T>(work: (a: number, b: number) => T): (a: number, b: number) => T {
  const seen = new Map<string, T>()
  return (a, b) => {
    const key = `${a}:${b}`
    let worked = seen.get(key)
    if (worked === undefined) seen.set(key, (worked = work(a, b)))
    return worked
  }
}

/** `count` Multiply problems at `inputs.level` */
export function multiplyItems(
  inputs: ProblemInputs,
  random: () => number = Math.random,
  newId: () => string = () => crypto.randomUUID()
): MultiplyItem[] {
  const rules = judging(inputs, MULTIPLY_NEEDS)
  // Every problem of a level within `fit` fits the rods (`rodsFor` is the level's most)
  const level = clampLevel(
    inputs.level,
    Math.min(levelsFit(MULTIPLY_LEVELS, inputs.rods), multiplySkillFit(rules.allowed))
  )
  if (level === null) return []
  const shape = multiplyShape(level)
  const worked = memo(multiplyWorked)
  const items: MultiplyItem[] = []
  let previous: Pair | null = null
  while (items.length < inputs.count) {
    const last = previous
    const {
      pair: [a, b],
      relaxed,
    } = choose(
      () => shape[Math.floor(random() * shape.length)],
      (pair) => {
        const [x, y] = pair
        const w = worked(x, y)
        const shapeOk =
          rodsOf({ op: 'multiply', multiplicand: x, multiplier: y }) <= rules.rods &&
          !(last && last[0] === x && last[1] === y)
        return { pair, shapeOk, ...withShape(shapeOk, skillsJudged(w, rules)) }
      }
    )
    items.push({ itemId: newId(), a, b, ...(relaxed ? { relaxed: true as const } : {}) })
    previous = [a, b]
  }
  return items
}

/** `count` Divide problems at `inputs.level` */
export function divideItems(
  inputs: ProblemInputs,
  random: () => number = Math.random,
  newId: () => string = () => crypto.randomUUID()
): DivideItem[] {
  const level = clampLevel(inputs.level, levelsFit(DIVIDE_LEVELS, inputs.rods))
  if (level === null) return []
  const shape = divideShape(level)
  const estimate = DIVIDE_LEVELS[level - 1].estimate
  // A revision gives back with an addition: Divide's kid opened Multiply, on its three
  const rules = judging(inputs, [...DIVIDE_NEEDS, ...MULTIPLY_NEEDS])
  const worked = memo((n, d) =>
    divideSteps(n, d, rodsOf({ op: 'divide', dividend: n, divisor: d }), estimate)
  )
  const items: DivideItem[] = []
  let previous: Pair | null = null
  while (items.length < inputs.count) {
    const last = previous
    const {
      pair: [dividend, divisor],
      relaxed,
    } = choose(
      () => shape[Math.floor(random() * shape.length)],
      (pair) => {
        const [n, d] = pair
        const w = worked(n, d)
        const revisions = w.steps.filter((s) => s.kind === 'revise').length
        const shapeOk =
          rodsOf({ op: 'divide', dividend: n, divisor: d }) <= rules.rods &&
          !(last && last[0] === n && last[1] === d) &&
          (level === 7 ? revisions === 1 : level === 10 ? revisions <= 1 : revisions === 0)
        return { pair, shapeOk, ...withShape(shapeOk, skillsJudged(w, rules)) }
      }
    )
    items.push({
      itemId: newId(),
      dividend,
      divisor,
      ...(relaxed ? { relaxed: true as const } : {}),
    })
    previous = [dividend, divisor]
  }
  return items
}
