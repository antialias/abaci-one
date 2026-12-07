/**
 * Flash's history (A47): the next start reads each session's run as its part
 * ended (an old session through its old level), and whether the kid gave up
 * more than once;
 * the shared ladder, which Listening reads, sees a new session as the old
 * level nearest its dials. Also the fallback chain a slot is made down.
 */

import { describe, expect, it } from 'vitest'
import type { SessionPart, SlotResult } from '@/db/schema/session-plans'
import { boundsOf, everydayRunOf, type FlashDials, findingRunOf } from '../dials'
import { flashHistoryOf, flashLevelSessionsOf } from '../history'
import { fallbackDialsOf } from '../make'

const AT = '2026-12-05T10:00:00.000Z'
const BOUNDS = boundsOf(['basic.directAddition'])

function rowOf(
  id: string,
  part: object,
  payloads: object[],
  completedAt: string | null = AT
): Parameters<typeof flashHistoryOf>[0][number] {
  return {
    id,
    completedAt: completedAt ? new Date(completedAt) : null,
    parts: [
      {
        kind: 'arithmetic',
        partNumber: 1,
        type: 'flash_anzan',
        presentation: 'flash_anzan',
        slots: [],
        ...part,
      },
    ] as unknown as SessionPart[],
    results: payloads.map((payload, i) => ({
      slotId: `${id}-slot-${i}`,
      partNumber: 1,
      slotIndex: i,
      isCorrect: true,
      kind: 'first',
      round: 0,
      practiceOnly: false,
      timestamp: new Date(AT),
      payload: { kind: 'arithmetic', presentation: 'flash_anzan', ...payload },
    })) as unknown as SlotResult[],
  }
}

describe('flashHistoryOf', () => {
  const dials = { numbers: 5, perTermMs: 1000, sums: 3 } as FlashDials
  const everyday = everydayRunOf(dials, BOUNDS, { lastHarder: null, next: 'numbers', foundAt: AT })

  it('a session from A47 on: its run; one from before: its old level', () => {
    const rows = [
      rowOf('new', { flash: everyday }, [
        { flash: dials },
        { flash: dials, gaveUp: true },
        { flash: dials, gaveUp: true },
      ]),
      rowOf('old', { level: 4 }, [{ level: 4 }]),
    ]
    expect(flashHistoryOf(rows)).toEqual([
      { completedAt: AT, run: everyday, level: null, gaveUp: true },
      { completedAt: AT, run: null, level: 4, gaveUp: false },
    ])
  })

  it('one give-up in a session is a miss like any other: the next start does not read it', () => {
    const rows = [
      rowOf('one', { flash: everyday }, [{ flash: dials }, { flash: dials, gaveUp: true }]),
    ]
    expect(flashHistoryOf(rows)).toEqual([
      { completedAt: AT, run: everyday, level: null, gaveUp: false },
    ])
  })

  it('skips an unfinished session, one without Flash and one with no counted first try', () => {
    const rows = [
      rowOf('open', { flash: everyday }, [{}], null),
      {
        ...rowOf('abacus', {}, [{}]),
        parts: [{ kind: 'arithmetic', type: 'abacus', presentation: 'abacus', slots: [] }] as never,
      },
      rowOf('none', { flash: everyday }, []),
      rowOf('kept', { flash: everyday }, [{}]),
    ]
    expect(flashHistoryOf(rows).map((s) => s.run)).toEqual([everyday])
  })

  it('the shared ladder reads a session from A47 on as its nearest old level', () => {
    const rows = [
      rowOf('new', { flash: everyday }, [{ flash: dials }]),
      rowOf(
        'finding',
        { flash: findingRunOf('first', { numbers: 2, perTermMs: 2000, sums: 1 }, BOUNDS) },
        [{}]
      ),
      rowOf('old', { level: 4 }, [{ level: 4 }]),
    ]
    expect(flashLevelSessionsOf(rows).map((s) => s.level)).toEqual([5, 1, 4])
  })
})

describe('fallbackDialsOf', () => {
  it('sums one step easier first, then one number fewer, down to the easiest offered', () => {
    expect(fallbackDialsOf({ numbers: 4, perTermMs: 700, sums: 3 }, BOUNDS)).toEqual([
      { numbers: 4, perTermMs: 700, sums: 3 },
      { numbers: 4, perTermMs: 700, sums: 1 },
      { numbers: 3, perTermMs: 700, sums: 1 },
      { numbers: 2, perTermMs: 700, sums: 1 },
    ])
  })

  it('starts from the nearest dials the bounds offer', () => {
    expect(fallbackDialsOf({ numbers: 7, perTermMs: 1000, sums: 4 }, BOUNDS)[0]).toEqual({
      numbers: 7,
      perTermMs: 1000,
      sums: 3,
    })
  })
})
