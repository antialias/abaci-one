/**
 * Times tables' history (multiply-divide §4.1 amended 2026-11-30, T11): a
 * line's standing from its newest three first tries over the kid's sessions
 * (known = three seen and all right; shaky = a wrong among them; seen once or
 * twice and never wrong, or never asked = in neither), a timeout
 * a wrong first try, retries and practice-only tries not read; and
 * `tableFacts` published by the planner (absent without a history).
 */

import { describe, expect, it } from 'vitest'
import type { SessionPart, SlotResult } from '@/db/schema/session-plans'
import type { TimesTablesPart } from '../content'
import type { HistoryRow } from '../history'
import { timesTablesContextOf, timesTablesPlanner } from '../planner'

type Answer = 'right' | 'wrong' | 'timeout'

let n = 0
/** A completed session of the part at `level`: one first try per `[a, b, answer]`, in order */
function session(
  day: number,
  tries: readonly [number, number, Answer][],
  extra: { level?: number; retries?: readonly [number, number][]; practiceOnly?: boolean } = {}
): HistoryRow {
  const id = `s${++n}`
  const items = tries.map(([a, b], i) => ({ itemId: `${id}-i${i}`, a, b }))
  const part: TimesTablesPart = {
    kind: 'times_tables',
    presentation: 'tables',
    partNumber: 1,
    content: { level: extra.level ?? 5, items },
  }
  const row = (i: number, kind: 'first' | 'retry', answer: Answer) =>
    ({
      tryId: `${id}-t${kind}${i}`,
      kind,
      round: kind === 'first' ? 0 : 1,
      partNumber: 1,
      slotIndex: i,
      slotId: items[i].itemId,
      isCorrect: answer === 'right',
      outcome: answer === 'timeout' ? 'timeout' : 'answered',
      studentAnswer: answer === 'right' ? items[i].a * items[i].b : 0,
      responseTimeMs: 2000,
      skillsExercised: [],
      usedOnScreenAbacus: false,
      timestamp: new Date(Date.UTC(2026, 10, day)),
      hadHelp: false,
      incorrectAttempts: 0,
      practiceOnly: extra.practiceOnly ?? false,
      evidence: null,
      payload: {
        kind: 'times_tables',
        presentation: 'tables',
        item: { a: items[i].a, b: items[i].b },
        level: part.content.level,
        limitMs: null,
      },
    }) as unknown as SlotResult
  const results = tries.map(([, , answer], i) => row(i, 'first', answer))
  for (const [a, b] of extra.retries ?? []) {
    const i = items.findIndex((x) => x.a === a && x.b === b)
    results.push(row(i, 'retry', 'right'))
  }
  return {
    id,
    completedAt: new Date(Date.UTC(2026, 10, day)),
    parts: [part as unknown as SessionPart],
    results,
  }
}

/** Rows as the query gives them: newest first */
const newestFirst = (...rows: HistoryRow[]) =>
  [...rows].sort((x, y) => +new Date(y.completedAt!) - +new Date(x.completedAt!))

describe('table facts from history (T11)', () => {
  it('no history: no facts, nothing published', () => {
    const ctx = timesTablesContextOf([])
    expect(ctx.tableFacts).toBeNull()
    expect(timesTablesPlanner.facts?.(ctx)).toEqual({})
  })

  it('known = the newest three all right; shaky = a miss among them; seen once or twice and never wrong, or never asked, is in neither', () => {
    const rows = newestFirst(
      session(1, [
        [3, 4, 'right'],
        [6, 7, 'right'],
        [8, 9, 'wrong'],
      ]),
      session(2, [
        [3, 4, 'right'],
        [6, 7, 'wrong'],
        [8, 9, 'right'],
      ]),
      session(3, [
        [3, 4, 'right'],
        [6, 7, 'right'],
        [8, 9, 'right'],
        [2, 2, 'right'],
      ])
    )
    const { tableFacts } = timesTablesContextOf(rows)
    expect(tableFacts).toEqual({ known: ['3x4'], shaky: ['6x7', '8x9'] })
    // Published under its name, for Multiply and Divide
    expect(timesTablesPlanner.facts?.(timesTablesContextOf(rows))).toEqual({ tableFacts })
    // 2 × 2 seen once and right, 5 × 5 never asked: in neither list
    for (const line of ['2x2', '5x5']) {
      expect([...tableFacts!.known, ...tableFacts!.shaky]).not.toContain(line)
    }
  })

  it('only the newest three count: an old miss is forgotten', () => {
    const rows = newestFirst(
      session(1, [[7, 8, 'wrong']]),
      session(2, [[7, 8, 'right']]),
      session(3, [[7, 8, 'right']]),
      session(4, [[7, 8, 'right']])
    )
    expect(timesTablesContextOf(rows).tableFacts).toEqual({ known: ['7x8'], shaky: [] })
    // …and a new miss makes it shaky again
    const again = newestFirst(...rows, session(5, [[7, 8, 'wrong']]))
    expect(timesTablesContextOf(again).tableFacts).toEqual({ known: [], shaky: ['7x8'] })
  })

  it('within a session the later try is the newer', () => {
    const rows = newestFirst(
      session(1, [
        [4, 6, 'right'],
        [4, 6, 'right'],
      ]),
      session(2, [
        [4, 6, 'wrong'],
        [4, 6, 'right'],
      ])
    )
    // newest three: right (s2 #2), wrong (s2 #1), right (s1 #2)
    expect(timesTablesContextOf(rows).tableFacts).toEqual({ known: [], shaky: ['4x6'] })
  })

  it('a timeout is a wrong first try; a right retry does not make the line known', () => {
    const rows = newestFirst(
      session(1, [[9, 9, 'right']]),
      session(2, [[9, 9, 'right']]),
      session(3, [[9, 9, 'timeout']], { retries: [[9, 9]] })
    )
    expect(timesTablesContextOf(rows).tableFacts).toEqual({ known: [], shaky: ['9x9'] })
  })

  it('a line right once or twice is in neither list; facts are still published', () => {
    const rows = newestFirst(session(1, [[6, 8, 'right']]), session(2, [[6, 8, 'right']]))
    expect(timesTablesContextOf(rows).tableFacts).toEqual({ known: [], shaky: [] })
    const once = newestFirst(session(1, [[6, 8, 'timeout']]))
    expect(timesTablesContextOf(once).tableFacts).toEqual({ known: [], shaky: ['6x8'] })
  })

  it('3 × 4 and 4 × 3 are separate lines', () => {
    const rows = newestFirst(
      session(1, [
        [3, 4, 'right'],
        [4, 3, 'wrong'],
      ]),
      session(2, [[3, 4, 'right']]),
      session(3, [[3, 4, 'right']])
    )
    expect(timesTablesContextOf(rows).tableFacts).toEqual({ known: ['3x4'], shaky: ['4x3'] })
  })

  it('practice-only tries and other kinds are not read', () => {
    const other: HistoryRow = {
      ...session(2, [[2, 3, 'wrong']]),
      parts: [{ kind: 'friends', presentation: 'tables', partNumber: 1 } as unknown as SessionPart],
    }
    const rows = newestFirst(session(1, [[2, 3, 'wrong']], { practiceOnly: true }), other)
    expect(timesTablesContextOf(rows).tableFacts).toBeNull()
  })
})
