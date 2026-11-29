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
