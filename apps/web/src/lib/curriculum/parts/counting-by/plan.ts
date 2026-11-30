/**
 * Counting by's draw (counting by CB6): candidate chains for the level,
 * simulated addition by addition with the generator's own step analysis; a
 * chain is allowed when every addition uses only skills the kid practises
 * (or direct addition and subtraction) and every value fits the kid's rods.
 * Among allowed chains the one with the most additions on a weak skill wins.
 * With none allowed at the full length, fewer stretches; with none at one
 * stretch either, the skill filter is dropped and the part says so
 * (`relaxed`). Pure but for the random draws and the ids. Never throws: a
 * kid with no usable facts still gets a part.
 */

import { analyzeStepSkillsMemoized } from '@/utils/problemGenerator'
import type { KidFacts } from '../kind'
import { termAt, valueAt } from './chain'
import type { ChainShape, CountingContent, CountingItem, Cue, Direction } from './content'
import { type CountingLevel, countingLevel, secondsPerStretch } from './levels'

/** Candidates drawn per plan (CB6.3; CB11.5 names 12 if it shows in the timing) */
export const CANDIDATES = 24

/** The rods when the facts name none (the rods helper's own default) */
export const DEFAULT_RODS = 4

/** Direct moves, allowed in every part (CB6.2, as the generator's) */
const DIRECT = ['basic.directAddition', 'basic.directSubtraction'] as const

const MIN_ITEMS = 2
const MAX_ITEMS = 12

/**
 * Stretches in a part (CB6.5): as many as the minutes hold at the level's
 * pace, 2 to 12, or the dev route's override; never more than the level
 * holds (a running level's checkpoints; one stretch at levels 7–8)
 */
export function countingItemCount(
  level: number,
  minutes: number,
  secondsPerAddition: number,
  override?: number
): number {
  const row = countingLevel(level)
  const byTime = Math.floor((minutes * 60) / secondsPerStretch(row, secondsPerAddition))
  const wanted = override ?? Math.min(MAX_ITEMS, Math.max(MIN_ITEMS, byTime))
  return Math.max(1, Math.min(row.maxItems, Math.round(wanted)))
}

interface Draw {
  random: () => number
  newId: () => string
  /** Where the candidates start in the row's steps */
  stepOffset: number
}

const randInt = (random: () => number, lo: number, hi: number): number =>
  lo + Math.floor(random() * (hi - lo + 1))

const pick = <T>(random: () => number, list: readonly T[]): T =>
  list[Math.floor(random() * list.length)]

/** A chain without its items yet: what `valueAt` and `termAt` need */
type Shape = Pick<CountingContent, 'chain' | 'direction' | 'start'>

const asContent = (shape: Shape): CountingContent => ({
  ...shape,
  level: 1,
  secondsPerAddition: 0,
  skills: [],
  items: [],
})

/**
 * A `pass` cue's target (CB6.3): a value in the stretch's last addition's
 * gap, preferring a multiple of 10, then of 5, when one lies there
 */
function targetFor(shape: Shape, count: number, random: () => number): number {
  const c = asContent(shape)
  const before = valueAt(c, count - 1)
  const at = valueAt(c, count)
  // Up: before ≤ target < at; down: at < target ≤ before
  const [lo, hi] = shape.direction === 'down' ? [at + 1, before] : [before, at - 1]
  const range = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)
  const tens = range.filter((v) => v % 10 === 0)
  if (tens.length > 0) return pick(random, tens)
  const fives = range.filter((v) => v % 5 === 0)
  if (fives.length > 0) return pick(random, fives)
  return pick(random, range)
}

/** Items over a chain: each stretch from the last one's count */
function itemsOf(
  shape: Shape,
  additions: readonly number[],
  cueOf: (count: number) => Cue,
  newId: () => string
): CountingItem[] {
  const items: CountingItem[] = []
  let from = 0
  for (const adds of additions) {
    const count = from + adds
    items.push({ itemId: newId(), from, count, cue: cueOf(count) })
    from = count
  }
  return items
}

interface Candidate {
  shape: Shape
  items: CountingItem[]
}

/**
 * One candidate chain of the level's row with up to `wanted` stretches. The
 * `i`-th candidate of a draw takes the row's steps in turn from a random
 * one, so every step is among the candidates
 */
function drawCandidate(row: CountingLevel, wanted: number, d: Draw, i: number): Candidate {
  const direction: Direction = row.direction
  if (row.shape === 'running') {
    const shape: Shape = { chain: { shape: 'running' }, direction, start: row.start[0] }
    const additions = Array.from({ length: wanted }, () => row.additions[0])
    return {
      shape,
      items: itemsOf(shape, additions, (count) => ({ cue: 'count', n: count }), d.newId),
    }
  }
  const step = row.steps[(d.stepOffset + i) % row.steps.length]
  const chain: ChainShape = { shape: 'same', step }
  let additions = Array.from({ length: wanted }, () =>
    randInt(d.random, row.additions[0], row.additions[1])
  )
  let start: number
  if (direction === 'down') {
    // A down chain starts high enough to end at or above 0: as many
    // stretches as the start's range allows (at least one), then a start
    // in the range that reaches past the last cue
    const [lo, hi] = row.start
    while (additions.length > 1 && step * additions.reduce((a, b) => a + b, 0) > hi) {
      additions = additions.slice(0, -1)
    }
    const needed = step * additions.reduce((a, b) => a + b, 0)
    start = randInt(d.random, Math.min(hi, Math.max(lo, needed)), hi)
  } else {
    start = randInt(d.random, row.start[0], row.start[1])
  }
  const shape: Shape = { chain, direction, start }
  return {
    shape,
    items: itemsOf(
      shape,
      additions,
      (count) => ({ cue: 'pass', target: targetFor(shape, count, d.random) }),
      d.newId
    ),
  }
}

interface Simulated {
  /** Every value on the chain is in [0, 10^rods) */
  fits: boolean
  /** The skills of each addition, in chain order */
  steps: string[][]
}

function simulate(candidate: Candidate, rods: number): Simulated {
  const c = asContent(candidate.shape)
  const last = candidate.items[candidate.items.length - 1]?.count ?? 0
  const ceiling = 10 ** rods
  const inRange = (v: number) => v >= 0 && v < ceiling
  let fits = inRange(c.start)
  const steps: string[][] = []
  for (let n = 1; n <= last; n++) {
    const prev = valueAt(c, n - 1)
    const next = valueAt(c, n)
    if (!inRange(next)) fits = false
    steps.push(fits ? analyzeStepSkillsMemoized(prev, termAt(c, n), next) : [])
  }
  return { fits, steps }
}

/** The skills a chain uses, each once, in chain order */
const skillsInOrder = (steps: readonly string[][]): string[] => [...new Set(steps.flat())]

/** The smallest chain there is, for a kid whose rods hold nothing the level draws */
function smallest(rods: number, newId: () => string): Candidate {
  const shape: Shape = { chain: { shape: 'same', step: 1 }, direction: 'up', start: 0 }
  const count = Math.max(1, Math.min(4, 10 ** rods - 1))
  return {
    shape,
    items: [{ itemId: newId(), from: 0, count, cue: { cue: 'pass', target: count - 1 } }],
  }
}

export interface CountingDrawInput {
  level: number
  /** Stretches wanted (`countingItemCount`); a down chain may hold fewer */
  itemCount: number
  secondsPerAddition: number
  facts: Pick<KidFacts, 'practisingSkillIds' | 'weakSkillIds' | 'abacusRods'>
}

/**
 * A part's content at the level, chosen from the kid's skills (CB6.3). With
 * no chain inside the kid's skills, `relaxed` is set on the content (the
 * plan trace has no line for a part that runs, so the content carries it)
 */
export function drawCountingContent(
  input: CountingDrawInput,
  random: () => number = Math.random,
  newId: () => string = () => crypto.randomUUID()
): CountingContent {
  const row = countingLevel(input.level)
  const rods = input.facts.abacusRods ?? DEFAULT_RODS
  const allowed = new Set<string>([...(input.facts.practisingSkillIds ?? []), ...DIRECT])
  const weak = new Set((input.facts.weakSkillIds ?? []).filter((id) => allowed.has(id)))
  const wanted = Math.max(1, Math.min(row.maxItems, input.itemCount))
  const d: Draw = {
    random,
    newId,
    stepOffset: Math.floor(random() * Math.max(1, row.steps.length)),
  }
  // A running level's chain is the same every draw
  const tries = row.shape === 'running' ? 1 : CANDIDATES

  const finish = (candidate: Candidate, steps: string[][], relaxed: boolean): CountingContent => ({
    level: row.level,
    chain: candidate.shape.chain,
    direction: candidate.shape.direction,
    start: candidate.shape.start,
    secondsPerAddition: input.secondsPerAddition,
    skills: skillsInOrder(steps),
    ...(relaxed ? { relaxed: true } : {}),
    items: candidate.items,
  })

  // The longest part inside the kid's skills and rods: the full length,
  // else fewer stretches (a kid with few skills gets a short part, not
  // moves it has not learned)
  for (let n = wanted; n >= 1; n--) {
    let best: { candidate: Candidate; steps: string[][]; score: number } | null = null
    for (let i = 0; i < tries; i++) {
      const candidate = drawCandidate(row, n, d, i)
      const sim = simulate(candidate, rods)
      if (!sim.fits || !sim.steps.every((s) => s.every((id) => allowed.has(id)))) continue
      const score = sim.steps.filter((s) => s.some((id) => weak.has(id))).length + random() * 0.5
      if (!best || score > best.score) best = { candidate, steps: sim.steps, score }
    }
    if (best) return finish(best.candidate, best.steps, false)
  }

  // None inside the skills: the rods still hold, the skill filter does not;
  // fewer stretches when the rods hold none of the full length
  for (let n = wanted; n >= 1; n--) {
    for (let i = 0; i < tries; i++) {
      const candidate = drawCandidate(row, n, d, i)
      const sim = simulate(candidate, rods)
      if (sim.fits) return finish(candidate, sim.steps, true)
    }
  }
  const last = smallest(rods, newId)
  return finish(last, simulate(last, rods).steps, true)
}
