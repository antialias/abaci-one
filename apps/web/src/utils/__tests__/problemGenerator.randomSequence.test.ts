/**
 * Pins the generator's random-call sequence at today's constraints.
 *
 * With `Math.random` seeded (`SeededRandom`, as the golden plan tests seed
 * it), 200 problems per skill set at `digitRange {1, 2}` with no
 * `sampleCandidates` must give exactly the terms recorded in
 * `__snapshots__/problemGenerator.randomSequence.txt`, and make exactly the
 * recorded number of `Math.random` calls. The recording was made from the
 * generator before it learned to sample candidates (number-size N9.1), so a
 * new random call on the enumerating path, or a call in a different order,
 * fails here.
 *
 * `RECORD_RANDOM_SEQUENCE=1` rewrites the recording instead of comparing; do
 * that only when a change to today's problems is intended.
 */

import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { SeededRandom } from '@/lib/SeededRandom'
import {
  ProblemGenerationError,
  generateProblemFromConstraints,
} from '@/lib/curriculum/problem-generator'
import { yieldToRunner } from '@/test/golden-plan-sample'
import { wideTermSkillSets } from './wideTermSkillSets'

const RECORDING = path.join(__dirname, '__snapshots__', 'problemGenerator.randomSequence.txt')
const PROBLEMS_PER_SET = 200
const SEED = 4242

function recordSet(name: string, skills: ReturnType<typeof wideTermSkillSets>[number]['skills']) {
  const lines: string[] = []
  const rng = new SeededRandom(SEED)
  let calls = 0
  const originalRandom = Math.random
  Math.random = () => {
    calls++
    return rng.next()
  }
  try {
    for (let i = 0; i < PROBLEMS_PER_SET; i++) {
      const before = calls
      let outcome: string
      try {
        const problem = generateProblemFromConstraints({
          allowedSkills: skills,
          digitRange: { min: 1, max: 2 },
          termCount: { min: 3, max: 5 },
        })
        outcome = problem.terms.join(' ')
      } catch (error) {
        if (!(error instanceof ProblemGenerationError)) throw error
        outcome = 'ProblemGenerationError'
      }
      lines.push(`${name}#${i} → ${outcome} | ${calls - before} calls`)
    }
  } finally {
    Math.random = originalRandom
  }
  return lines
}

describe('generator random-call sequence at today constraints', () => {
  it('gives the recorded terms and random calls for each skill set', async () => {
    const lines: string[] = []
    for (const { name, skills } of wideTermSkillSets()) {
      lines.push(...recordSet(name, skills))
      await yieldToRunner()
    }
    const text = `${lines.join('\n')}\n`

    if (process.env.RECORD_RANDOM_SEQUENCE === '1') {
      writeFileSync(RECORDING, text)
      return
    }
    const recorded = readFileSync(RECORDING, 'utf8')
    expect(text.split('\n')).toEqual(recorded.split('\n'))
  })
})
