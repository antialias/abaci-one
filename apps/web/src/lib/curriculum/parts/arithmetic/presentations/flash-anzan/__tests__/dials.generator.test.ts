/**
 * Flash's dials against the real problem generator (A47): for a few ready-
 * skill sets, every combination of numbers and sums the bounds offer makes,
 * call after call, a problem that fits its dials (term count, digits, no ten
 * crossed where forbidden, at least one carry or borrow where targeted).
 * `Math.random` is seeded so a run is the same every time. A problem is made
 * as a part's slot is (`paced/build.ts`): up to four generator calls.
 *
 * Measured unseeded (FLASH_PROBE_RUNS=1000, 2026-12-06): every offered
 * combination fits on every call that returns, and every call returns except
 * seven two-digit numbers with no ten crossed (sums 3) on a set without
 * take-away skills, where about one call in ten throws; four calls make it
 * about one slot in 10 000, and the slot's fallback covers that.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { ProblemConstraints } from '@/db/schema/session-plans'
import {
  generateProblemFromConstraints,
  ProblemGenerationError,
} from '../../../../../problem-generator'
import {
  boundsOf,
  constraintsOf,
  FLASH_DIALS,
  type FlashDials,
  type FlashNumbers,
  fits,
  withinBounds,
} from '../dials'

const CALLS = 20
const PROBE = Number(process.env.FLASH_PROBE_RUNS ?? 0)
/** As `paced/build.ts`'s `CALLS_PER_SLOT` */
const CALLS_PER_PROBLEM = 4

function makeProblem(constraints: ProblemConstraints) {
  for (let call = 1; ; call++) {
    try {
      return generateProblemFromConstraints(constraints)
    } catch (error) {
      if (!(error instanceof ProblemGenerationError) || call >= CALLS_PER_PROBLEM || PROBE) {
        throw error
      }
    }
  }
}

const ADD_BASICS = ['basic.directAddition', 'basic.heavenBead', 'basic.simpleCombinations']
const FIVES = ['4=5-1', '3=5-2', '2=5-3', '1=5-4'].map((s) => `fiveComplements.${s}`)
const TENS = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `tenComplements.${10 - n}=10-${n}`)
const SUB_BASICS = [
  'basic.directSubtraction',
  'basic.heavenBeadSubtraction',
  'basic.simpleCombinationsSub',
]
const FIVES_SUB = ['-4=-5+1', '-3=-5+2', '-2=-5+3', '-1=-5+4'].map((s) => `fiveComplementsSub.${s}`)
const TENS_SUB = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `tenComplementsSub.-${n}=+${10 - n}-10`)

const READY_SETS: Record<string, string[]> = {
  'add-only basics and fives': [...ADD_BASICS, ...FIVES],
  'with ten-complements': [...ADD_BASICS, ...FIVES, ...TENS],
  'with subtraction ready': [...ADD_BASICS, ...FIVES, ...TENS, ...SUB_BASICS, ...FIVES_SUB, ...TENS_SUB],
}

/** Skill ids → the allowed-skills shape the planner builds (`buildConstraintsFromPracticingSkills`) */
function allowedOf(ids: readonly string[]): ProblemConstraints['allowedSkills'] {
  const skills: Record<string, Record<string, boolean>> = {}
  for (const id of ids) {
    const [category, key] = id.split('.')
    skills[category] = { ...skills[category], [key]: true }
  }
  return skills as ProblemConstraints['allowedSkills']
}

/** A small seeded generator (mulberry32) */
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

beforeAll(() => {
  if (!PROBE) vi.spyOn(Math, 'random').mockImplementation(seeded(47))
})
afterAll(() => {
  vi.restoreAllMocks()
})

/** Every combination these bounds offer (the seconds dial does not change the problem) */
function offeredCombinations(ids: readonly string[]): FlashDials[] {
  const bounds = boundsOf(ids)
  const combos: FlashDials[] = []
  for (const sums of FLASH_DIALS.sums) {
    for (const numbers of FLASH_DIALS.numbers) {
      const dials: FlashDials = { numbers: numbers as FlashNumbers, perTermMs: 1000, sums }
      if (withinBounds(dials, bounds)) combos.push(dials)
    }
  }
  return combos
}

describe('the dials against the real generator', () => {
  for (const [name, ids] of Object.entries(READY_SETS)) {
    describe(name, () => {
      const base = { allowedSkills: allowedOf(ids), forbiddenSkills: {} }
      for (const dials of offeredCombinations(ids)) {
        it(
          `${dials.numbers} numbers at sums ${dials.sums}: ${CALLS} problems, each fits`,
          () => {
            const constraints = constraintsOf(dials, base)
            const runs = PROBE || CALLS
            const misfits: string[] = []
            let failures = 0
            for (let call = 0; call < runs; call++) {
              try {
                const problem = makeProblem(constraints)
                if (!fits(problem, dials)) misfits.push(problem.terms.join(' '))
                // The generator's own account agrees with the terms
                const tens = problem.skillsRequired.filter(
                  (s) => s.startsWith('tenComplements') || s.startsWith('advanced.cascading')
                )
                if (dials.sums === 1 || dials.sums === 3) expect(tens).toEqual([])
              } catch (error) {
                if (!(error instanceof ProblemGenerationError)) throw error
                failures++
              }
            }
            if (PROBE) {
              console.log(
                `[probe] ${name} | ${dials.numbers}@${dials.sums}: ${runs - failures - misfits.length}/${runs} fit, ${failures} threw, ${misfits.length} misfit ${misfits.slice(0, 2).join(' | ')}`
              )
              return
            }
            expect({ failures, misfits }).toEqual({ failures: 0, misfits: [] })
          },
          60_000
        )
      }
    })
  }

  it('offers the carrying steps only with an adding ten-complement ready', () => {
    expect(boundsOf(READY_SETS['add-only basics and fives']).sums).toEqual([1, 3])
    expect(boundsOf(READY_SETS['with ten-complements']).sums).toEqual([1, 2, 3, 4])
    expect(boundsOf(READY_SETS['with subtraction ready']).sums).toEqual([1, 2, 3, 4])
  })
})
