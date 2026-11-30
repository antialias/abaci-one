/**
 * Multiplication and division worked the way Japanese soroban schools teach
 * them (multiply-divide §8, research-multiply-divide-method.md), step by step
 * on one board number. Pure.
 *
 * Only the first number is set on the rods (D3): the multiplicand, or the
 * dividend; the screen holds the other. Every step is `board ← board ± d ×
 * 10^x` (D4), so each step's bead skills are the existing bead engine's for
 * `before → before + delta` (`analyzeStepSkills`, un-memoized: board values
 * are wide and the memoized twin's map is process-wide and never evicts).
 *
 * Multiply (the standard school method): the multiplicand's digits from the
 * last, the multiplier's from the first; each one-digit by one-digit product
 * is two digits ("03") with its tens one rod right of the multiplicand digit
 * and one rod further right for each later multiplier digit; a multiplicand
 * digit is cleared after its last product (D5). Divide (shojoho): a quotient
 * digit two rods left of the leading digits when the divisor fits into them,
 * one rod left when it does not; then the products of the quotient digit and
 * each divisor digit come off, the first with its tens one rod right of the
 * quotient digit. A trial quotient from the first digits (`'first-digit'`)
 * is revised down one at a time, giving back what was taken (§8.2).
 */

import { analyzeStepSkills } from '@/utils/problemGenerator'
import { type Board, boardOf, digitsOf, placeValue } from './board'

export type StepKind = 'set' | 'add' | 'clear' | 'quotient' | 'subtract' | 'revise' | 'read'

export interface Step {
  kind: StepKind
  /** The rods the step touches, 0-based from the left of the R-rod picture (`set`: the first number's rods) */
  rods: readonly number[]
  /** The signed change to the board number; 0 for `read` */
  delta: number
  /** The board number before the step (the help's `currentValue`) */
  before: number
  /** The board number after the step (the help's `targetValue`) */
  after: number
  boardAfter: Board
  /**
   * The kuku line said, as the sources say it (multiplicand digit first;
   * quotient digit first), or null
   */
  table: { a: number; b: number; product: number } | null
  /** What is said, for a seven-year-old (§8.5) */
  say: string
  /** Bead skills of the step (`analyzeStepSkills(before, delta)`); [] for `read` */
  skills: readonly string[]
}

export interface Worked {
  /** The working rods R the steps are drawn on */
  rods: number
  steps: readonly Step[]
  /** The product, or the quotient */
  answer: number
  /** Divide only */
  remainder?: number
  /** The rod the answer's last digit reads on (0-based from the left) */
  unitRod: number
}

/** A multiplication or a division by its numbers */
export type SorobanProblem =
  | { op: 'multiply'; multiplicand: number; multiplier: number }
  | { op: 'divide'; dividend: number; divisor: number }

/** The problem needs more rods than were given */
export class RodsError extends Error {
  readonly needed: number
  readonly given: number
  constructor(needed: number, given: number) {
    super(`The problem needs ${needed} rods; ${given} were given`)
    this.name = 'RodsError'
    this.needed = needed
    this.given = given
  }
}

const isWhole = (n: number) => Number.isInteger(n) && n >= 1

/** The leading `count` digits of `n` as a number */
const leadingDigits = (n: number, count: number) => Number(String(n).slice(0, count))

/**
 * The rods a problem needs with only its first number set (§3.2): m + n + 1
 * for m-digit × n-digit; for a k-digit dividend by an l-digit divisor, k + 2
 * when the divisor fits into the dividend's l leading digits (the first
 * quotient digit sits two rods left of them), else k + 1.
 */
export function rodsOf(problem: SorobanProblem): number {
  if (problem.op === 'multiply') {
    return String(problem.multiplicand).length + String(problem.multiplier).length + 1
  }
  const k = String(problem.dividend).length
  const l = String(problem.divisor).length
  return problem.divisor <= leadingDigits(problem.dividend, l) ? k + 2 : k + 1
}

// ============================================================================
// What is said (§8.5)
// ============================================================================

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
const PLURALS = [
  'zeros',
  'ones',
  'twos',
  'threes',
  'fours',
  'fives',
  'sixes',
  'sevens',
  'eights',
  'nines',
]

/** "3 fours", "1 four", "2 24s" */
function times(count: number, of: number): string {
  if (of < 10) return `${count} ${count === 1 ? ONES[of] : PLURALS[of]}`
  return `${count} ${of}s`
}

/** "3 fours are 12", "1 four is 4": a table line in number words, for the help and the slips */
export const tableLine = (a: number, b: number) =>
  `${times(a, b)} ${a === 1 ? 'is' : 'are'} ${a * b}`

const hasCarry = (skills: readonly string[]) =>
  skills.some((s) => s.startsWith('tenComplements.') || s === 'advanced.cascadingCarry')

const hasBorrow = (skills: readonly string[]) =>
  skills.some((s) => s.startsWith('tenComplementsSub.') || s === 'advanced.cascadingBorrow')

// ============================================================================
// The step list, built on one board number
// ============================================================================

interface Draft {
  kind: StepKind
  rods: readonly number[]
  delta: number
  table: Step['table']
  /** The line, from the step's skills */
  say: (skills: readonly string[]) => string
}

class Steps {
  readonly steps: Step[] = []
  board = 0
  /** Said before the next step (a skipped zero has no step of its own) */
  private pending = ''

  constructor(readonly rods: number) {}

  push({ kind, rods, delta, table, say }: Draft): void {
    const before = this.board
    const after = before + delta
    const skills = kind === 'read' ? [] : analyzeStepSkills(before, delta, after)
    this.steps.push({
      kind,
      rods,
      delta,
      before,
      after,
      boardAfter: boardOf(after, this.rods),
      table,
      say: this.pending + say(skills),
      skills,
    })
    this.pending = ''
    this.board = after
  }

  /** A line for the next step to open with */
  sayNext(line: string): void {
    this.pending += `${line} `
  }

  digits(): Board {
    return boardOf(this.board, this.rods)
  }
}

/** The number on rods `from` … `to` of a board (inclusive) */
function rodsNumber(board: Board, from: number, to: number): number {
  let value = 0
  for (let rod = from; rod <= to; rod++) value = value * 10 + (board[rod] ?? 0)
  return value
}

const rodRange = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i)

/**
 * 23 × 4 on 4 rods: set `2 3 0 0`; 3 fours are 12 on rods 2–3; clear the 3;
 * 2 fours are 08 on rods 1–2; clear the 2; read 92. Throws `RodsError` when
 * the problem needs more than `rods` rods. The multiplicand sits so that the
 * answer's last digit reads on the rightmost rod.
 */
export function multiplySteps(multiplicand: number, multiplier: number, rods: number): Worked {
  if (!isWhole(multiplicand) || !isWhole(multiplier)) {
    throw new RangeError(
      `multiplySteps takes whole numbers from 1, not ${multiplicand} × ${multiplier}`
    )
  }
  const needed = rodsOf({ op: 'multiply', multiplicand, multiplier })
  if (rods < needed) throw new RodsError(needed, rods)
  const ds = digitsOf(multiplicand)
  const es = digitsOf(multiplier)
  const m = ds.length
  const n = es.length
  // The multiplicand's first rod: its last digit has n + 1 rods to its right
  const offset = rods - needed
  const work = new Steps(rods)

  work.push({
    kind: 'set',
    rods: rodRange(offset, offset + m - 1),
    delta: multiplicand * placeValue(offset + m - 1, rods),
    table: null,
    say: () =>
      `Put ${multiplicand} on the abacus so its last digit sits ${n + 1} rods in from the right edge. ` +
      `Leave the ${n + 1} rods to its right empty: the answer will land there.`,
  })

  for (let i = m - 1; i >= 0; i--) {
    const d = ds[i]
    // A zero multiplicand digit has no products and nothing to clear
    if (d === 0) continue
    const rod = offset + i
    for (let j = 0; j < n; j++) {
      const e = es[j]
      if (e === 0) {
        // The rod shift still counts: the next product lands one rod further right
        work.sayNext(`${multiplier} has a 0 here: skip one rod and keep going.`)
        continue
      }
      const product = d * e
      const tens = rod + 1 + j
      work.push({
        kind: 'add',
        rods: [tens, tens + 1],
        delta: product * placeValue(tens + 1, rods),
        table: { a: d, b: e, product },
        say: (skills) => {
          const line =
            product >= 10
              ? `${tableLine(d, e)}. Put ${product} on these two rods: the ${Math.floor(product / 10)} here, the ${product % 10} next to it.`
              : `${tableLine(d, e)} — that's 0${product}. Nothing on this rod, ${product} on the next.`
          return hasCarry(skills) ? `${line} This rod fills up: carry one to the left.` : line
        },
      })
    }
    work.push({
      kind: 'clear',
      rods: [rod],
      delta: -d * placeValue(rod, rods),
      table: null,
      say: () => `The ${d} is finished. Take it off.`,
    })
  }

  const answer = multiplicand * multiplier
  if (work.board !== answer) {
    throw new Error(`multiplySteps(${multiplicand}, ${multiplier}) left ${work.board} on the board`)
  }
  const width = String(answer).length
  work.push({
    kind: 'read',
    rods: rodRange(rods - width, rods - 1),
    delta: 0,
    table: null,
    say: () => `Read the answer from the right edge: ${answer}.`,
  })
  return { rods, steps: work.steps, answer, unitRod: rods - 1 }
}

/**
 * 84 ÷ 4 on 4 rods: set `0 0 8 4`; 2 on rod 0, take 08 off rods 1–2; 1 on
 * rod 1, take 04 off rods 2–3; read 21 r 0. The dividend sits at the right
 * edge. `'exact'` sets each quotient digit right first time; `'first-digit'`
 * estimates it from the first digits, as a kid does, and revises it down
 * when a product cannot come off (§8.2). Throws `RodsError` when the problem
 * needs more than `rods` rods.
 */
export function divideSteps(
  dividend: number,
  divisor: number,
  rods: number,
  estimate: 'exact' | 'first-digit'
): Worked {
  if (!isWhole(dividend) || !isWhole(divisor)) {
    throw new RangeError(`divideSteps takes whole numbers from 1, not ${dividend} ÷ ${divisor}`)
  }
  const needed = rodsOf({ op: 'divide', dividend, divisor })
  if (rods < needed) throw new RodsError(needed, rods)
  const fs = digitsOf(divisor)
  const k = String(dividend).length
  const l = fs.length
  if (k < l || dividend < divisor) {
    throw new RangeError(
      `divideSteps needs a dividend at least the divisor, not ${dividend} ÷ ${divisor}`
    )
  }
  const work = new Steps(rods)
  const pFirst = rods - needed
  const pLast = rods - l - 2

  work.push({
    kind: 'set',
    rods: rodRange(rods - k, rods - 1),
    delta: dividend,
    table: null,
    say: () =>
      `Put ${dividend} at the right edge, its last digit on the very last rod. ` +
      'The answer will grow on the empty rods to its left.',
  })

  for (let p = pFirst; p <= pLast; p++) {
    const board = work.digits()
    // The window: the (l + 1) rods right of the quotient rod
    const window = rodsNumber(board, p + 1, p + l + 1)
    // A window smaller than the divisor holds no digit: 0, never a guess (DV-Q3)
    let q =
      estimate === 'exact' || window < divisor
        ? Math.floor(window / divisor)
        : Math.min(9, Math.floor((10 * board[p + 1] + board[p + 2]) / fs[0]))
    if (q === 0) {
      work.sayNext(`${divisor} doesn't fit into ${window}: this answer rod stays 0.`)
      continue
    }
    // Where the kid looks: the leading digits right of the quotient rod
    const twoLeft = board[p + 1] === 0
    const leadRod = twoLeft ? p + 2 : p + 1
    const lead = rodsNumber(board, leadRod, leadRod + l - 1)
    const leadDigit = board[leadRod]
    const where = `${twoLeft ? 'two rods' : 'one rod'} left of the ${leadDigit}`
    const guess = q
    work.push({
      kind: 'quotient',
      rods: [p],
      delta: q * placeValue(p, rods),
      table: null,
      say: () => {
        if (lead >= divisor) {
          return `${divisor} fits into ${lead}. Guess how many: ${guess}. Put ${guess} ${where}.`
        }
        const look = rodsNumber(board, leadRod, Math.min(leadRod + l, rods - 1))
        const fit =
          estimate === 'exact' ? `${times(guess, divisor)} fit.` : `Guess how many: ${guess}.`
        return `${divisor} is bigger than ${lead}, so look at ${look}. ${fit} Put ${guess} ${where}.`
      },
    })

    let j = 0
    while (j < l && q > 0) {
      const f = fs[j]
      if (f === 0) {
        j++
        continue
      }
      const product = q * f
      // It comes off when the rods from the window's left up to its units rod hold it
      const available = rodsNumber(work.digits(), p + 1, p + j + 2)
      if (available < product) {
        const was = q
        work.push({
          kind: 'revise',
          rods: [p],
          delta: -placeValue(p, rods),
          table: { a: was, b: f, product },
          say: () =>
            `${tableLine(was, f)} — too big to take off. The guess was one too many: make the ${was} a ${was - 1}.`,
        })
        q--
        // Give back one of each divisor digit already taken, at its rods
        for (let i = 0; i < j; i++) {
          const given = fs[i]
          if (given === 0) continue
          work.push({
            kind: 'add',
            rods: [p + i + 1, p + i + 2],
            delta: given * placeValue(p + i + 2, rods),
            table: null,
            say: () => `Give back the ${given} we took: put ${given} back on this rod.`,
          })
        }
        continue
      }
      const qNow = q
      work.push({
        kind: 'subtract',
        rods: [p + j + 1, p + j + 2],
        delta: -product * placeValue(p + j + 2, rods),
        table: { a: qNow, b: f, product },
        say: (skills) => {
          const line =
            product >= 10
              ? `${tableLine(qNow, f)}. Take ${product} off these two rods.`
              : `${tableLine(qNow, f)} — that's 0${product}. Take ${product} off the second rod.`
          return hasBorrow(skills) ? `${line} Not enough here: borrow one from the left.` : line
        },
      })
      j++
    }
  }

  const end = work.digits()
  const answer = rodsNumber(end, pFirst, pLast)
  const remainder = rodsNumber(end, pLast + 1, rods - 1)
  if (answer !== Math.floor(dividend / divisor) || remainder !== dividend % divisor) {
    throw new Error(
      `divideSteps(${dividend}, ${divisor}, ${estimate}) read ${answer} r ${remainder} off the board`
    )
  }
  work.push({
    kind: 'read',
    rods: rodRange(pFirst, rods - 1),
    delta: 0,
    table: null,
    say: () =>
      `The answer is on the left: ${answer}. ` +
      (remainder > 0
        ? `What's left on the right is the remainder: ${remainder}.`
        : 'Nothing is left over.'),
  })
  return { rods, steps: work.steps, answer, remainder, unitRod: pLast }
}

/** The board after every step, as digits (a test's and a picture's reading) */
export const boardsOf = (worked: Worked): string[] =>
  worked.steps.map((s) => s.boardAfter.join(' '))
