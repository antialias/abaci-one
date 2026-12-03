/**
 * Counting by's draw (counting by CB6, amended 2026-11-30): a part is one or
 * more runs, each a chain from its own start, and always holds the stretches
 * wanted. Each run is chosen from candidate chains for the level, simulated
 * addition by addition with the generator's own step analysis; a stretch is
 * allowed when every addition up to it uses only skills the kid practises
 * (or direct addition and subtraction) and every value fits the kid's rods.
 * A run is as long as it will go, up to what is still wanted (a longer run
 * beats two short ones); when it ends short, another run takes the rest,
 * with a start and step other than the last run's where the level has more
 * than one. Among equals the run with the most additions on a weak skill
 * wins. Only when no run of even one stretch is inside the kid's skills is
 * the skill filter dropped, and the part says so (`relaxed`): then every
 * run of a same-step level is one stretch, the candidate whose additions
 * step outside her skills the fewest times (then variety); a running sum
 * is its level, so its run stays whole. Pure but for
 * the random draws and the ids. Bounded and never throws: at most one run
 * per stretch wanted, each from the same number of candidates; a kid with
 * no usable facts still gets a part.
 */

import { analyzeStepSkillsMemoized } from '@/utils/problemGenerator'
import type { KidFacts } from '../kind'
import { termAt, valueAt } from './chain'
import type { ChainRun, CountingContent, CountingItem, CountingRun, Cue } from './content'
import { type CountingLevel, countingLevel, secondsPerStretch } from './levels'

/** Candidates drawn per run (CB6.3; CB11.5 names 12 if it shows in the timing) */
export const CANDIDATES = 24

/** The rods when the facts name none (the rods helper's own default) */
export const DEFAULT_RODS = 4

/** Direct moves, allowed in every part (CB6.2, as the generator's) */
const DIRECT = ['basic.directAddition', 'basic.directSubtraction'] as const

const MIN_ITEMS = 2
const MAX_ITEMS = 12

/**
 * Stretches in a part (CB6.5): as many as the minutes hold at the level's
 * pace, 2 to 12, or the dev route's override. The draw fills exactly this
 * many, in as many runs as it takes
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
  return Number.isFinite(wanted) ? Math.max(1, Math.round(wanted)) : MIN_ITEMS
}

interface Draw {
  random: () => number
  /** Where the candidates start in the row's steps */
  stepOffset: number
}

const randInt = (random: () => number, lo: number, hi: number): number =>
  lo + Math.floor(random() * (hi - lo + 1))

const pick = <T>(random: () => number, list: readonly T[]): T =>
  list[Math.floor(random() * list.length)]

const sum = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0)

/**
 * A `pass` cue's target (CB6.3): a value in the stretch's last addition's
 * gap, preferring a multiple of 10, then of 5, when one lies there
 */
function targetFor(run: ChainRun, count: number, random: () => number): number {
  const before = valueAt(run, count - 1)
  const at = valueAt(run, count)
  // Up: before ≤ target < at; down: at < target ≤ before
  const [lo, hi] = run.direction === 'down' ? [at + 1, before] : [before, at - 1]
  const range = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)
  const tens = range.filter((v) => v % 10 === 0)
  if (tens.length > 0) return pick(random, tens)
  const fives = range.filter((v) => v % 5 === 0)
  if (fives.length > 0) return pick(random, fives)
  return pick(random, range)
}

/** A candidate run: its chain and the additions of each of its stretches */
interface Candidate {
  run: ChainRun
  additions: number[]
}

/**
 * One candidate run of the level's row with up to `wanted` stretches. The
 * `i`-th candidate of a draw takes the row's steps in turn from a random
 * one, so every step is among the candidates
 */
function drawCandidate(row: CountingLevel, wanted: number, d: Draw, i: number): Candidate {
  const direction = row.direction
  if (row.shape === 'running') {
    return {
      run: { chain: { shape: 'running' }, direction, start: row.start[0] },
      additions: Array.from({ length: wanted }, () => row.additions[0]),
    }
  }
  const step = row.steps[(d.stepOffset + i) % row.steps.length]
  let additions = Array.from({ length: wanted }, () =>
    randInt(d.random, row.additions[0], row.additions[1])
  )
  let start: number
  if (direction === 'down') {
    // A down run starts high enough to end at or above 0: as many stretches
    // as the start's range allows (at least one), then a start in the range
    // that reaches past the last cue
    const [lo, hi] = row.start
    while (additions.length > 1 && step * sum(additions) > hi) additions = additions.slice(0, -1)
    start = randInt(d.random, Math.min(hi, Math.max(lo, step * sum(additions))), hi)
  } else {
    start = randInt(d.random, row.start[0], row.start[1])
  }
  return { run: { chain: { shape: 'same', step }, direction, start }, additions }
}

interface Usable {
  /** The additions of the candidate's stretches that are allowed, from its first */
  additions: number[]
  /** The skills of each addition of those stretches, in chain order */
  steps: string[][]
}

/**
 * The candidate's stretches, from its first, whose every addition so far
 * fits the rods and (with `allowed`) uses only allowed skills. A stretch
 * cut short still counts when it holds the level's fewest additions (a
 * stretch of 4 to 6 that goes wrong at its sixth ends at its fifth): the
 * run is as long as it will go
 */
function usableOf(
  candidate: Candidate,
  rods: number,
  allowed: ReadonlySet<string> | null,
  fewest: number
): Usable {
  const { run } = candidate
  const ceiling = 10 ** rods
  const inRange = (v: number) => v >= 0 && v < ceiling
  const kept: Usable = { additions: [], steps: [] }
  if (!inRange(run.start)) return kept
  let n = 0
  for (const adds of candidate.additions) {
    const added: string[][] = []
    for (let a = 0; a < adds; a++) {
      const prev = valueAt(run, n)
      const next = valueAt(run, n + 1)
      const skills = inRange(next)
        ? analyzeStepSkillsMemoized(prev, termAt(run, n + 1), next)
        : null
      if (!skills || (allowed && !skills.every((id) => allowed.has(id)))) {
        if (added.length >= fewest) {
          kept.additions.push(added.length)
          kept.steps.push(...added)
        }
        return kept
      }
      added.push(skills)
      n++
    }
    kept.additions.push(adds)
    kept.steps.push(...added)
  }
  return kept
}

/** A run chosen for the part: its chain, its stretches and their skills */
interface Chosen {
  run: ChainRun
  additions: number[]
  steps: string[][]
}

const stepOf = (run: ChainRun): number | null =>
  run.chain.shape === 'same' ? run.chain.step : null

/** 2: start and step both differ from the last run's; 1: one of them; 0: the same run again */
function variety(prev: ChainRun | null, run: ChainRun): number {
  if (!prev) return 2
  const start = prev.start !== run.start
  const step = stepOf(prev) !== stepOf(run)
  return start && step ? 2 : start || step ? 1 : 0
}

/** The skills a run uses, each once, in chain order */
const skillsInOrder = (steps: readonly string[][]): string[] => [...new Set(steps.flat())]

/** The smallest run there is, for a kid whose rods hold nothing the level draws */
function smallest(rods: number): Candidate {
  return {
    run: { chain: { shape: 'same', step: 1 }, direction: 'up', start: 0 },
    additions: [Math.max(1, Math.min(4, 10 ** rods - 1))],
  }
}

export interface CountingDrawInput {
  level: number
  /** Stretches wanted (`countingItemCount`); the part holds exactly this many */
  itemCount: number
  secondsPerAddition: number
  facts: Pick<KidFacts, 'practisingSkillIds' | 'weakSkillIds' | 'abacusRods'>
}

/**
 * A part's content at the level, chosen from the kid's skills (CB6.3,
 * CB6.5). With no run inside the kid's skills, `relaxed` is set on the
 * content (the plan trace has no line for a part that runs, so the content
 * carries it)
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
  const wanted = Number.isFinite(input.itemCount) ? Math.max(1, Math.round(input.itemCount)) : 1
  const d: Draw = {
    random,
    stepOffset: Math.floor(random() * Math.max(1, row.steps.length)),
  }
  // A running level's run is the same every draw
  const tries = row.shape === 'running' ? 1 : CANDIDATES

  /**
   * The best run of up to `n` stretches: other than the last, then longest,
   * then weakest. Relaxed (no filter): the run whose additions step outside
   * the kid's skills the fewest times, then other than the last
   */
  const choose = (n: number, prev: ChainRun | null, filter: ReadonlySet<string> | null) => {
    let best: (Chosen & { score: number }) | null = null
    for (let i = 0; i < tries; i++) {
      const candidate = drawCandidate(row, n, d, i)
      const usable = usableOf(candidate, rods, filter, row.additions[0])
      const stretches = usable.additions.length
      if (stretches === 0) continue
      const onWeak = usable.steps.filter((s) => s.some((id) => weak.has(id))).length
      const outside = usable.steps.filter((s) => s.some((id) => !allowed.has(id))).length
      const score = filter
        ? variety(prev, candidate.run) * 1e6 + stretches * 1e3 + onWeak + random() * 0.5
        : -outside * 1e6 + variety(prev, candidate.run) * 1e3 + onWeak + random() * 0.5
      if (!best || score > best.score) {
        best = {
          run: candidate.run,
          additions: usable.additions,
          steps: usable.steps,
          score,
        }
      }
    }
    return best
  }

  const runs: CountingRun[] = []
  const items: CountingItem[] = []
  const chosen: Chosen[] = []
  let relaxed = false
  const cueOf = (run: ChainRun, count: number): Cue =>
    run.chain.shape === 'running'
      ? { cue: 'count', n: count }
      : { cue: 'pass', target: targetFor(run, count, random) }

  while (items.length < wanted && runs.length < wanted) {
    const n = Math.min(wanted - items.length, row.maxPerRun)
    const prev = runs[runs.length - 1] ?? null
    // Relaxed, a same-step run is one stretch: the gentlest one, fresh from
    // its own start. A running sum has one chain and the level is its
    // length ("Add 1 to 100"), so its run stays whole
    const relaxedDraw = () => choose(row.shape === 'running' ? n : 1, prev, null)
    let next: Chosen | null = relaxed ? relaxedDraw() : choose(n, prev, allowed)
    if (!next && !relaxed && chosen.length === 0) {
      // No run inside the kid's skills at the level: the rods still hold,
      // the skill filter does not
      relaxed = true
      next = relaxedDraw()
    }
    if (!next && chosen.length > 0) {
      // This run's candidates all missed where an earlier run's did not:
      // that run again, as far as is still wanted
      const again = chosen[0]
      const additions = again.additions.slice(0, n)
      next = { run: again.run, additions, steps: again.steps.slice(0, sum(additions)) }
    }
    if (!next) {
      const last = smallest(rods)
      next = { ...last, steps: usableOf(last, rods, null, 1).steps }
    }
    chosen.push(next)
    const runIndex = runs.length
    runs.push({ ...next.run, skills: skillsInOrder(next.steps) })
    let from = 0
    for (const adds of next.additions) {
      const count = from + adds
      items.push({ itemId: newId(), run: runIndex, from, count, cue: cueOf(next.run, count) })
      from = count
    }
  }

  return {
    level: row.level,
    runs,
    secondsPerAddition: input.secondsPerAddition,
    ...(relaxed ? { relaxed: true } : {}),
    items,
  }
}
