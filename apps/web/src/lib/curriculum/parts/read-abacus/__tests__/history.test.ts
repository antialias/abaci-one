/**
 * The ladder's history counts only sessions that reached the part (K7
 * review E1): a session ended early is stored `completed`, and one with no
 * counted first try of the read part is not a session of it.
 */

import { describe, expect, it } from 'vitest'
import type { SessionPart, SlotResult } from '@/db/schema/session-plans'
import { READ_VALUES, readRowOf, threeKindParts } from '@/test/fixtures/three-kind-plan'
import { heldTop } from '../../ladder'
import { type HistoryRow, levelSessionsOf } from '../history'
import { READ_ABACUS_STEPS } from '../levels'

function partsAt(level: number): SessionPart[] {
  const [abacus, read] = threeKindParts()
  const content = (read as unknown as { content: { level: number } }).content
  return [abacus, { ...read, content: { ...content, level } } as unknown as SessionPart]
}

let n = 0
/** A completed session whose read part ran at `level`; `reached` = the kid answered its items */
function row(level: number, reached: boolean): HistoryRow {
  n++
  const results: SlotResult[] = reached ? READ_VALUES.map((v, i) => readRowOf(i, v, 10 * i)) : []
  return {
    id: `h-${n}`,
    completedAt: new Date(Date.UTC(2026, 5, 30 - n)),
    parts: partsAt(level),
    results,
  }
}

describe('levelSessionsOf: sessions that reached the part (E1)', () => {
  it('three sessions ended before the read part are not three sessions at the top', () => {
    const top = READ_ABACUS_STEPS
    const rows = [row(top, false), row(top, false), row(top, false), row(top, true), row(5, true)]
    const sessions = levelSessionsOf(rows, 'static')
    expect(sessions.map((s) => s.level)).toEqual([top, 5])
    expect(sessions[0].firstTries).toHaveLength(READ_VALUES.length)
    expect(heldTop(sessions, top)).toBe(false)
  })

  it('three that reached it at the top, with early-ended ones between, held the top', () => {
    const top = READ_ABACUS_STEPS
    const rows = [row(top, true), row(top, false), row(top, true), row(top, false), row(top, true)]
    const sessions = levelSessionsOf(rows, 'static')
    expect(sessions).toHaveLength(3)
    expect(heldTop(sessions, top)).toBe(true)
  })
})

describe('levelSessionsOf: a try that looked again is half a right try (A38)', () => {
  function rowWith(again: Array<number | undefined>, answers?: number[]): HistoryRow {
    n++
    const results = READ_VALUES.map((v, i) => {
      const r = readRowOf(i, answers?.[i] ?? v, 10 * i)
      const payload = (r as unknown as { payload: Record<string, unknown> }).payload
      return again[i] === undefined
        ? r
        : ({ ...r, payload: { ...payload, again: again[i] } } as unknown as SlotResult)
    })
    return {
      id: `h-${n}`,
      completedAt: new Date(Date.UTC(2026, 5, 30 - n)),
      parts: partsAt(5),
      results,
    }
  }

  it('a right try with again gives 0.5, a wrong one 0; the rest stay booleans', () => {
    const wrong = READ_VALUES.map((v, i) => (i === 1 ? v + 1 : v))
    const [s] = levelSessionsOf([rowWith([1, 3], wrong)], 'static')
    expect(s.firstTries.slice(0, 3)).toEqual([0.5, 0, true])
  })

  it('a count of 0 is none; one past the most still counts as a look', () => {
    const [s] = levelSessionsOf([rowWith([0, 100])], 'static')
    expect(s.firstTries.slice(0, 2)).toEqual([true, 0.5])
  })
})
