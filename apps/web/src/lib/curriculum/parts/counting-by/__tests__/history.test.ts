/**
 * @vitest-environment node
 *
 * Counting by's history (counting by CB4, CB5.2, T4): a right check-in
 * after an off-chain timed check-in is not a clean first try; the pace is
 * the median over the newest twelve clean stretches, clamped to 3–15, and
 * the level's default under three.
 */

import { describe, expect, it } from 'vitest'
import type { SessionPart, SlotResult } from '@/db/schema/session-plans'
import type { CountingPart, CountingPayload } from '../content'
import { countingSessionsOf, type HistoryRow, secondsPerAdditionOf } from '../history'

const part: CountingPart = {
  kind: 'counting_by',
  presentation: 'chain',
  partNumber: 1,
  content: {
    level: 2,
    runs: [{ chain: { shape: 'same', step: 2 }, direction: 'up', start: 0, skills: [] }],
    secondsPerAddition: 6,
    items: [
      { itemId: 'a', run: 0, from: 0, count: 5, cue: { cue: 'pass', target: 8 } },
      { itemId: 'b', run: 0, from: 5, count: 10, cue: { cue: 'pass', target: 18 } },
      { itemId: 'c', run: 0, from: 10, count: 15, cue: { cue: 'pass', target: 28 } },
    ],
  },
}

interface Stretch {
  itemId: string
  right: boolean
  ms: number
  timed?: CountingPayload['timed']
  /** Right a hop or few past the end: the server's slip */
  past?: number
}

function rowOf(id: string, day: number, stretches: Stretch[]): HistoryRow {
  const results = stretches.map((s, i) => {
    const item = part.content.items.find((x) => x.itemId === s.itemId)!
    const payload: CountingPayload = {
      kind: 'counting_by',
      presentation: 'chain',
      level: part.content.level,
      item: {
        run: 0,
        chain: { shape: 'same', step: 2 },
        direction: 'up',
        start: 0,
        from: item.from,
        count: item.count,
        cue: item.cue,
        startValue: item.from * 2,
        expected: item.count * 2,
        terms: Array.from({ length: item.count - item.from }, () => 2),
      },
      ...(s.timed ? { timed: s.timed } : {}),
      ...(s.past ? { slip: { slip: 'too-many' as const, by: s.past } } : {}),
      secondsPerAddition: 6,
    }
    return {
      slotId: s.itemId,
      itemId: s.itemId,
      partNumber: 1,
      slotIndex: i,
      studentAnswer: s.right ? item.count * 2 : 0,
      isCorrect: s.right,
      responseTimeMs: s.ms,
      skillsExercised: [],
      usedOnScreenAbacus: false,
      timestamp: new Date(),
      hadHelp: false,
      incorrectAttempts: 0,
      tryId: `t-${id}-${i}`,
      kind: 'first',
      round: 0,
      outcome: 'answered',
      answer: s.right ? item.count * 2 : 0,
      practiceOnly: false,
      evidence: null,
      payload,
    } as unknown as SlotResult
  })
  return {
    id,
    completedAt: new Date(Date.UTC(2026, 10, day)),
    parts: [part] as unknown as SessionPart[],
    results,
  }
}

describe("Counting by's history", () => {
  it('a right check-in with an off-chain timed check-in is not a clean first try', () => {
    const [session] = countingSessionsOf(
      [
        rowOf('s1', 1, [
          { itemId: 'a', right: true, ms: 30_000 },
          {
            itemId: 'b',
            right: true,
            ms: 30_000,
            timed: [{ atMs: 9000, value: 13, placement: { on: false } }],
          },
          {
            itemId: 'c',
            right: true,
            ms: 30_000,
            timed: [{ atMs: 9000, value: 24, placement: { on: true, index: 12 } }],
          },
        ]),
      ],
      'chain'
    )
    expect(session).toMatchObject({ sessionId: 's1', level: 2, firstTries: [true, false, true] })
    // Only clean stretches give a pace: 30 s over 5 additions
    expect(session.paces).toEqual([{ secondsPerAddition: 6 }, { secondsPerAddition: 6 }])
  })

  it('a right try past its end is half a first try; it and the stretch after it give no pace', () => {
    const [session] = countingSessionsOf(
      [
        rowOf('s2', 1, [
          { itemId: 'a', right: true, ms: 30_000, past: 1 },
          { itemId: 'b', right: true, ms: 20_000 },
          { itemId: 'c', right: true, ms: 30_000 },
        ]),
      ],
      'chain'
    )
    expect(session.firstTries).toEqual([0.5, true, true])
    // Only c: a's was past its end, b started where a left her (one hop short)
    expect(session.paces).toEqual([{ secondsPerAddition: 6 }])
  })

  it('the pace: the median of the newest twelve clean stretches, clamped, else the default', () => {
    const at = (ms: number[], day: number, id: string) =>
      rowOf(
        id,
        day,
        ms.map((m, i) => ({ itemId: ['a', 'b', 'c'][i % 3], right: true, ms: m }))
      )
    // Two clean stretches: the level's default (level 1: 6 s; 2–5: 7 s; 6–9: 5 s)
    const two = countingSessionsOf([at([20_000, 25_000], 2, 'x')], 'chain')
    expect(secondsPerAdditionOf(two, 1)).toBe(6)
    expect(secondsPerAdditionOf(two, 3)).toBe(7)
    expect(secondsPerAdditionOf(two, 8)).toBe(5)
    // Three: 4, 5 and 8 s an addition → 5
    const three = countingSessionsOf([at([20_000, 25_000, 40_000], 2, 'y')], 'chain')
    expect(secondsPerAdditionOf(three, 2)).toBe(5)
    // Clamped: 1 s and 30 s an addition
    expect(
      secondsPerAdditionOf(countingSessionsOf([at([5000, 5000, 5000], 2, 'f')], 'chain'), 2)
    ).toBe(3)
    expect(
      secondsPerAdditionOf(
        countingSessionsOf([at([150_000, 150_000, 150_000], 2, 's')], 'chain'),
        2
      )
    ).toBe(15)
    // The newest twelve only: four sessions of three, newest first, then an old fast one
    const rows = [
      at([50_000, 50_000, 50_000], 10, 'n1'),
      at([50_000, 50_000, 50_000], 9, 'n2'),
      at([50_000, 50_000, 50_000], 8, 'n3'),
      at([50_000, 50_000, 50_000], 7, 'n4'),
      at([5000, 5000, 5000], 6, 'old'),
    ]
    expect(secondsPerAdditionOf(countingSessionsOf(rows, 'chain'), 2)).toBe(10)
  })

  it('a session that never reached the part, or an unfinished one, is not a session of it', () => {
    const unfinished = {
      ...rowOf('u', 3, [{ itemId: 'a', right: true, ms: 1 }]),
      completedAt: null,
    }
    const empty = rowOf('e', 3, [])
    expect(countingSessionsOf([unfinished, empty], 'chain')).toEqual([])
  })
})
