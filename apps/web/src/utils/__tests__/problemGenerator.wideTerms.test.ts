/**
 * Wide (3- and 4-digit) terms by sampling candidates (number-size N4, N9.1):
 * `firstTermRange` gives the first term its own range, `sampleCandidates`
 * draws candidates instead of enumerating the range, and the curriculum's
 * `digitRange.min` becomes the first term's minimum digits.
 */

import { describe, expect, it } from 'vitest'
import { SeededRandom } from '@/lib/SeededRandom'
import {
  ProblemGenerationError,
  generateProblemFromConstraints,
} from '@/lib/curriculum/problem-generator'
import { yieldToRunner } from '@/test/golden-plan-sample'
import {
  candidateTermValues,
  clearStepSkillsCache,
  effectiveSampleCandidates,
  generateSingleProblemWithDiagnostics,
  getStepSkillsCacheStats,
  type ProblemConstraints,
  termRangeFor,
} from '../problemGenerator'
import { isAllowed, wideTermSkillSets } from './wideTermSkillSets'

function withSeed<T>(seed: number, run: () => T): T {
  const originalRandom = Math.random
  Math.random = new SeededRandom(seed).createMathRandomMock()
  try {
    return run()
  } finally {
    Math.random = originalRandom
  }
}

const [basics] = wideTermSkillSets()

describe('firstTermRange', () => {
  const constraints: ProblemConstraints = {
    numberRange: { min: 1, max: 99 },
    minTerms: 3,
    maxTerms: 5,
    problemCount: 1,
  }

  it('is the first term range only when it differs from numberRange', () => {
    const wide = { ...constraints, firstTermRange: { min: 10, max: 99 } }
    expect(termRangeFor(wide, 0)).toEqual({ min: 10, max: 99 })
    expect(termRangeFor(wide, 1)).toEqual({ min: 1, max: 99 })
    const equal = { ...constraints, firstTermRange: { min: 1, max: 99 } }
    expect(termRangeFor(equal, 0)).toBe(equal.numberRange)
  })

  it('equal to numberRange generates exactly what no firstTermRange does', () => {
    const generate = (c: ProblemConstraints) =>
      withSeed(7, () =>
        Array.from(
          { length: 30 },
          () =>
            generateSingleProblemWithDiagnostics({ constraints: c, allowedSkills: basics.skills })
              .problem?.terms
        )
      )
    const absent = generate(constraints)
    const equal = generate({ ...constraints, firstTermRange: { min: 1, max: 99 } })
    expect(equal).toEqual(absent)
  })
})

describe('candidateTermValues', () => {
  it('enumerates the range in order without a random call', () => {
    let calls = 0
    const originalRandom = Math.random
    Math.random = () => {
      calls++
      return 0.5
    }
    try {
      expect(candidateTermValues({ min: 3, max: 7 }, undefined)).toEqual([3, 4, 5, 6, 7])
    } finally {
      Math.random = originalRandom
    }
    expect(calls).toBe(0)
  })

  it('deduplicates: a range of 3 values with 120 draws gives at most 3 candidates', () => {
    const values = withSeed(11, () => candidateTermValues({ min: 5, max: 7 }, 120))
    expect(values.length).toBeLessThanOrEqual(3)
    expect(new Set(values).size).toBe(values.length)
    for (const value of values) {
      expect(value).toBeGreaterThanOrEqual(5)
      expect(value).toBeLessThanOrEqual(7)
    }
  })

  it('treats Infinity, 0, NaN and a float as absent: enumerates, no random call', () => {
    for (const bad of [Number.POSITIVE_INFINITY, 0, Number.NaN, 2.5]) {
      expect(effectiveSampleCandidates(bad), String(bad)).toBeUndefined()
      let calls = 0
      const originalRandom = Math.random
      Math.random = () => {
        calls++
        return 0.5
      }
      try {
        expect(candidateTermValues({ min: 1, max: 4 }, bad), String(bad)).toEqual([1, 2, 3, 4])
      } finally {
        Math.random = originalRandom
      }
      expect(calls, String(bad)).toBe(0)
    }
    expect(effectiveSampleCandidates(1)).toBe(1)
  })

  it('caps the draws at the range size', () => {
    let calls = 0
    const rng = new SeededRandom(3)
    const originalRandom = Math.random
    Math.random = () => {
      calls++
      return rng.next()
    }
    try {
      candidateTermValues({ min: 5, max: 7 }, 120)
    } finally {
      Math.random = originalRandom
    }
    expect(calls).toBe(3)
  })
})

describe('step-skills memo on the sampled path', () => {
  it('generating sampled wide problems leaves the cache size unchanged', () => {
    clearStepSkillsCache()
    const before = getStepSkillsCacheStats().size
    withSeed(31, () => {
      for (let i = 0; i < 5; i++) {
        generateProblemFromConstraints({
          allowedSkills: basics.skills,
          digitRange: { min: 3, max: 3 },
          termCount: { min: 3, max: 5 },
          sampleCandidates: 120,
        })
      }
    })
    expect(getStepSkillsCacheStats().size).toBe(before)
  })
})

describe('digitRange.min', () => {
  it('1 maps to today numberRange: the same problems as the generator at 1..99', () => {
    const viaCurriculum = withSeed(21, () =>
      Array.from(
        { length: 30 },
        () =>
          generateProblemFromConstraints({
            allowedSkills: basics.skills,
            digitRange: { min: 1, max: 2 },
            termCount: { min: 3, max: 5 },
          }).terms
      )
    )
    const direct = withSeed(21, () =>
      Array.from(
        { length: 30 },
        () =>
          generateSingleProblemWithDiagnostics({
            constraints: {
              numberRange: { min: 1, max: 99 },
              minTerms: 3,
              maxTerms: 5,
              problemCount: 1,
            },
            allowedSkills: basics.skills,
          }).problem?.terms
      )
    )
    expect(viaCurriculum).toEqual(direct)
  })
})

/**
 * `problems` problems per skill set through the curriculum entry point,
 * yielding to the runner every few problems with the real `Math.random`
 * restored, so nothing the runner does draws from the seeded sequence.
 */
async function checkSampledShape(digits: number, sampleCandidates: number, problems: number) {
  const firstMin = 10 ** (digits - 1)
  const max = 10 ** digits - 1
  for (const [setIndex, { name, skills }] of wideTermSkillSets().entries()) {
    const originalRandom = Math.random
    const seeded = new SeededRandom(500 + digits * 10 + setIndex).createMathRandomMock()
    Math.random = seeded
    const failures: string[] = []
    try {
      for (let i = 0; i < problems; i++) {
        if (i % 10 === 0) {
          Math.random = originalRandom
          await yieldToRunner()
          Math.random = seeded
        }
        let problem: ReturnType<typeof generateProblemFromConstraints>
        try {
          problem = generateProblemFromConstraints({
            allowedSkills: skills,
            digitRange: { min: digits, max: digits },
            termCount: { min: 3, max: 5 },
            sampleCandidates,
          })
        } catch (error) {
          if (!(error instanceof ProblemGenerationError)) throw error
          failures.push(`${name}#${i}`)
          continue
        }
        const [first, ...rest] = problem.terms
        expect(first, `${name}#${i} first term`).toBeGreaterThanOrEqual(firstMin)
        expect(first, `${name}#${i} first term`).toBeLessThanOrEqual(max)
        for (const term of rest) {
          expect(Math.abs(term), `${name}#${i} later term`).toBeGreaterThanOrEqual(1)
          expect(Math.abs(term), `${name}#${i} later term`).toBeLessThanOrEqual(max)
        }
        for (const step of problem.generationTrace?.steps ?? []) {
          for (const skill of step.skillsUsed) {
            expect(isAllowed(skill, skills), `${name}#${i} ${step.operation} uses ${skill}`).toBe(
              true
            )
          }
        }
        expect(problem.generationTrace?.steps.length).toBe(problem.terms.length)
      }
    } finally {
      Math.random = originalRandom
    }
    if (name === 'basics') expect(failures).toEqual([])
  }
}

describe('sampled wide terms', () => {
  it('digitRange {3, 3} with 120 candidates: wide lead, terms in range, allowed skills only', async () => {
    await checkSampledShape(3, 120, 200)
  }, 120_000)

  it('digitRange {4, 4} with 200 candidates, 20 problems per set: wide lead, terms in range, allowed skills only', async () => {
    await checkSampledShape(4, 200, 20)
  }, 120_000)
})
