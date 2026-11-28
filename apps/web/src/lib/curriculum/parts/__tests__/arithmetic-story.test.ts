/**
 * Practice-kinds K5b: the contract's optional `storyOf` (the song) and
 * `itemFacts` (the share card, the observer), as arithmetic answers them, and
 * what a kind without them gets from those readers (nothing, not a crash).
 */

import { describe, expect, it } from 'vitest'
import type { Player } from '@/db/schema/players'
import type { SessionPart, SessionPlan, SlotResult } from '@/db/schema/session-plans'
import { partItemFactsOf } from '@/lib/curriculum/observer-report'
import { extractSessionStats } from '@/lib/session-song/extract-session-stats'
import { extractProblems } from '@/lib/song-share/sessionFacts'
import { fixtureParts, tenProblemSession } from '@/test/fixtures/session-report'
import { arithmeticKind } from '../arithmetic/server'
import type { AnyPartKind, KindTryRecord } from '../kind'
import { partKinds } from '../registry'
import { type ReadAbacusPart, readAbacusKind } from './fixtures/read-abacus-kind'

function recordOf(row: SlotResult): KindTryRecord {
  return {
    result: row,
    outcome: row.outcome ?? 'answered',
    payload: arithmeticKind.payloadOf(row),
  }
}

describe("arithmetic's storyOf", () => {
  const { plan } = tenProblemSession()
  const part = plan.parts[0]
  const row = plan.results[0]

  it("tells the row's problem, the kid's answer and the problem's skills", () => {
    expect(arithmeticKind.storyOf!(part, recordOf(row))).toEqual({
      answer: row.problem.answer,
      kidAnswer: row.studentAnswer,
      itemSkills: ['basic.directAddition'],
      strategySteps: ['Used Direct Addition (1-4)'],
      helpTags: [],
    })
  })

  it('reports the on-screen abacus as a help tag', () => {
    const story = arithmeticKind.storyOf!(part, recordOf({ ...row, usedOnScreenAbacus: true }))
    expect(story?.helpTags).toEqual(['on-screen-abacus'])
  })

  it("tells a skip's stored answer (the frozen projection)", () => {
    const skip = {
      ...row,
      outcome: 'skipped' as const,
      answer: null,
      studentAnswer: row.problem.answer,
      isCorrect: false,
    }
    expect(arithmeticKind.storyOf!(part, recordOf(skip))?.kidAnswer).toBe(row.problem.answer)
  })

  it('tells nothing of a row without its problem', () => {
    const bare = { ...row, problem: undefined } as unknown as SlotResult
    expect(arithmeticKind.storyOf!(part, recordOf(bare))).toBeNull()
  })

  it("carries the trace's complexity when it has one", () => {
    const problem = {
      ...row.problem,
      generationTrace: {
        terms: row.problem.terms,
        answer: row.problem.answer,
        steps: [],
        allSkills: ['tenComplements.8=10-2'],
        totalComplexityCost: 4,
      },
    }
    const story = arithmeticKind.storyOf!(part, recordOf({ ...row, problem }))
    expect(story?.complexity).toBe(4)
    expect(story?.itemSkills).toEqual(['basic.directAddition', 'tenComplements.8=10-2'])
  })
})

describe("arithmetic's itemFacts", () => {
  it("lists each slot's terms, answer and purpose in items() order", () => {
    const part = fixtureParts()[1]
    const facts = arithmeticKind.itemFacts!(part.slots)
    expect(facts).toHaveLength(arithmeticKind.items(part.slots).length)
    expect(facts[0]).toEqual({
      operands: part.slots[0].problem!.terms,
      answer: part.slots[0].problem!.answer,
      purpose: 'focus',
    })
  })

  it('answers null for a slot without a problem', () => {
    const part = fixtureParts()[0]
    const slots = [{ ...part.slots[0], problem: undefined }, part.slots[1]]
    expect(arithmeticKind.itemFacts!(slots).map((f) => f === null)).toEqual([true, false])
  })
})

describe('a kind without storyOf or itemFacts', () => {
  const stub = readAbacusKind as unknown as AnyPartKind
  const stubPart: ReadAbacusPart = {
    kind: 'read_abacus',
    partNumber: 1,
    content: {
      items: [{ itemId: 'a', beadState: [1, 0], expectedValue: 5, skillsRequired: [] }],
    },
  }

  function withStub<T>(fn: () => T): T {
    const registry = partKinds as Map<string, AnyPartKind>
    registry.set(stub.id, stub)
    try {
      return fn()
    } finally {
      registry.delete(stub.id)
    }
  }

  it('gives the share card and the observer nothing', () => {
    withStub(() => {
      expect(stub.itemFacts).toBeUndefined()
      expect(partItemFactsOf(stubPart)).toEqual([])
      expect(extractProblems([stubPart])).toEqual([])
    })
  })

  it('gives the song no moments, and does not crash it', () => {
    withStub(() => {
      const plan = {
        id: 'stub',
        parts: [stubPart as unknown as SessionPart],
        results: [
          {
            itemId: 'a',
            slotId: 'a',
            partNumber: 1,
            isCorrect: false,
            hadHelp: false,
            responseTimeMs: 1000,
            answer: 4,
            payload: { kind: 'read_abacus' },
          } as unknown as SlotResult,
        ],
      } as unknown as SessionPlan
      const stats = extractSessionStats(plan, { name: 'K', emoji: '⭐' } as Player, [])
      expect(stats.practiceDrama.problemMoments).toEqual([])
      expect(stats.currentSession.partTypes).toHaveLength(1)
    })
  })
})
