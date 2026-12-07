/**
 * Practice-kinds K5b: the song, share and observer readers read a part's
 * items and tries through the kind registry (`describeTry`, `partItemsOf`,
 * the kind's `storyOf`/`itemFactsOf`) instead of arithmetic's fields.
 *
 * Byte-identity pin: the golden file `__golden__/readers-through-registry.json`
 * was written by the readers as they were BEFORE the move, on these fixture
 * sessions (a wrong try fixed in a retry, a try wrong twice then right, a
 * wrong try never fixed, a skip, on-screen-abacus help, a do-over, a
 * challenge slot with a generation trace, all three presentations and one
 * this image does not register). For arithmetic sessions the song's LLM
 * prompt, its input, the validator's evidence and fallback plan, the share
 * card's problems and the observer's rows must stay byte-identical.
 *
 * One field has changed since, on purpose (A50 §2): the observer's row for
 * the skip carries an empty `studentAnswer`, where it carried the stored
 * one (the correct answer, which the kid never gave). The song's prompt,
 * input, evidence and fallback plan and the share card are as they were.
 */

import { describe, expect, it } from 'vitest'
import type { Player } from '@/db/schema/players'
import type { SessionPart, SessionPlan, SlotResult } from '@/db/schema/session-plans'
import { observedResultsFromReport } from '@/lib/curriculum/observer-report'
import { readTriesSync } from '@/lib/curriculum/read-tries'
import { buildSessionReport } from '@/lib/curriculum/session-report'
import { extractProblems, formatProblem } from '@/lib/song-share/sessionFacts'
import { SESSION_REPORT_NOW, tenProblemSession } from '@/test/fixtures/session-report'
import {
  buildFallbackSongPlan,
  buildValidationEvidenceSummary,
} from '../composition-plan-validation'
import { extractSessionStats, songPromptInputOf } from '../extract-session-stats'
import { buildSongUserPrompt } from '../prompt-generator'

const player = { name: 'Sonia', emoji: '🌟' } as unknown as Player

/** The ten-problem fixture, reshaped to carry every case the readers branch on. */
function richSession(): SessionPlan {
  const { plan } = tenProblemSession()
  const parts: SessionPart[] = structuredClone(plan.parts)
  const results: SlotResult[] = structuredClone(plan.results)

  // Part 1 slot 3: a challenge with a generation trace and hard skills
  const challenge = parts[0].slots[2]
  challenge.purpose = 'challenge'
  challenge.problem = {
    terms: [47, 8],
    answer: 55,
    skillsRequired: ['tenComplements.8=10-2', 'basic.directAddition'],
    generationTrace: {
      terms: [47, 8],
      answer: 55,
      allSkills: ['tenComplements.8=10-2', 'fiveComplements.3=5-2'],
      totalComplexityCost: 6,
      steps: [
        {
          stepNumber: 1,
          operation: '0 + 47 = 47',
          accumulatedBefore: 0,
          termAdded: 47,
          accumulatedAfter: 47,
          skillsUsed: ['basic.directAddition'],
          explanation: '',
        },
        {
          stepNumber: 2,
          operation: '47 + 8 = 55',
          accumulatedBefore: 47,
          termAdded: 8,
          accumulatedAfter: 55,
          skillsUsed: ['tenComplements.8=10-2', 'fiveComplements.3=5-2'],
          explanation: '',
        },
      ],
    } as unknown as NonNullable<SlotResult['problem']['generationTrace']>,
  }
  parts[0].slots[1].purpose = 'reinforce'
  parts[1].slots[0].purpose = 'review'
  // Part 3 names its presentation (K6 on); its type stays
  parts[2].presentation = 'linear'
  parts[2].useAbacus = true

  for (const row of results) {
    if (row.slotId === challenge.slotId) {
      row.problem = challenge.problem!
      row.studentAnswer = 55
      row.skillsExercised = challenge.problem!.skillsRequired
      row.responseTimeMs = 21_000
    }
  }
  // Part 1 slot 4: the on-screen abacus
  const onScreen = results.find((r) => r.slotId === 'fx-p0s3')!
  onScreen.usedOnScreenAbacus = true
  // Part 2 slot 3: a skip (the frozen projection: the answer, help, manual)
  const skip = results.find((r) => r.slotId === 'fx-p1s2')!
  Object.assign(skip, {
    outcome: 'skipped',
    answer: null,
    studentAnswer: skip.problem.answer,
    isCorrect: false,
    hadHelp: true,
    helpTrigger: 'manual',
    incorrectAttempts: 0,
  })
  // Part 3 slot 1: wrong, wrong again in round 1, right in round 2
  const p2s0 = results.filter((r) => r.slotId === 'fx-p2s0')
  const second = p2s0[1]
  Object.assign(second, { isCorrect: false, studentAnswer: second.problem.answer - 2 })
  second.answer = second.studentAnswer
  results.push({
    ...structuredClone(second),
    tryId: '00000000-0000-4000-8000-000000000101',
    round: 2,
    epochNumber: 2,
    masteryWeight: 0.25,
    isCorrect: true,
    studentAnswer: second.problem.answer,
    answer: second.problem.answer,
    incorrectAttempts: 2,
    responseTimeMs: 9_000,
    timestamp: new Date(second.timestamp.getTime() + 30_000),
  })
  // Part 3 slot 3: wrong and never fixed
  const unfixed = results.find((r) => r.slotId === 'fx-p2s2')!
  Object.assign(unfixed, {
    isCorrect: false,
    studentAnswer: unfixed.problem.answer + 10,
    incorrectAttempts: 1,
  })
  unfixed.answer = unfixed.studentAnswer
  // A practice-only do-over of part 1 slot 1 (counts toward nothing)
  const first = results.find((r) => r.slotId === 'fx-p0s0')!
  results.push({
    ...structuredClone(first),
    tryId: '00000000-0000-4000-8000-000000000102',
    kind: 'do_over',
    practiceOnly: true,
    masteryWeight: 0,
    timestamp: new Date(first.timestamp.getTime() + 700_000),
  })
  // A fourth part in a presentation this image does not register
  const flash: SessionPart = {
    ...structuredClone(parts[1]),
    partNumber: 4 as SessionPart['partNumber'],
    type: 'flash-anzan' as SessionPart['type'],
    slots: [{ ...structuredClone(parts[1].slots[0]), slotId: 'fx-p3s0' }],
  }
  parts.push(flash)
  results.push({
    ...structuredClone(results.find((r) => r.slotId === 'fx-p1s0')!),
    tryId: '00000000-0000-4000-8000-000000000103',
    slotId: 'fx-p3s0',
    itemId: 'fx-p3s0',
    partNumber: 4 as SlotResult['partNumber'],
    partIndex: 3,
    timestamp: new Date(first.timestamp.getTime() + 710_000),
  })
  return { ...plan, parts, results }
}

/** Shapes the song reader has always tolerated: slot-less parts, rows with no problem. */
const oddPlan = {
  id: 'plan-odd',
  parts: [{ type: 'addition', slots: [{}] }],
  results: [{ isCorrect: true, hadHelp: false, skillsExercised: ['addition'] }],
  targetDurationMinutes: 5,
} as unknown as SessionPlan

function outputsOf(plan: SessionPlan) {
  const report = buildSessionReport({
    plan,
    tries: readTriesSync(plan),
    gameResults: [],
    song: null,
    now: SESSION_REPORT_NOW,
  })
  const stats = extractSessionStats(plan, player, [
    { accuracy: 0.9 },
    { accuracy: 0.8 },
    { accuracy: 0.6 },
  ])
  const input = songPromptInputOf(stats, report)
  return {
    stats,
    prompt: buildSongUserPrompt(input),
    evidence: buildValidationEvidenceSummary(input),
    fallbackPlan: buildFallbackSongPlan(input),
    shareProblems: extractProblems(plan.parts).map(formatProblem),
    observed: observedResultsFromReport(report, plan.parts),
  }
}

describe('song, share and observer readers through the registry (K5b)', () => {
  it('are byte-identical to the pre-K5b readers on arithmetic sessions', async () => {
    const golden = {
      rich: outputsOf(richSession()),
      oddStats: extractSessionStats(oddPlan, player, []),
      oddShare: extractProblems(oddPlan.parts),
      unknownShare: extractProblems([null, { slots: 'x' }, { slots: [{ problem: {} }] }]),
    }
    await expect(`${JSON.stringify(golden, null, 2)}\n`).toMatchFileSnapshot(
      './__golden__/readers-through-registry.json'
    )
  })

  it('exercises every case the golden pins', () => {
    const { stats, prompt, observed } = outputsOf(richSession())
    const moments = stats.practiceDrama.problemMoments
    expect(moments.map((m) => m.kind)).toContain('comeback')
    expect(stats.currentSession.partTypes).toEqual([
      'Use Abacus',
      'Visualize',
      'Linear',
      'flash-anzan',
    ])
    expect(stats.currentSession.helpMoments).toBeGreaterThanOrEqual(2)
    expect(prompt).toContain('student answers:')
    expect(prompt).toContain('strategies:')
    expect(observed.some((r) => r.purpose === 'challenge')).toBe(true)
  })
})
