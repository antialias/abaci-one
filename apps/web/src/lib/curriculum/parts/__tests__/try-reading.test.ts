/**
 * The registry's `tryReadingOf` and the arithmetic kind's `tryReadingOf`
 * (the per-kid report): the pad's record and a Flash try's setting, for rows
 * with the dials (A47), legacy rows with a level, and parts with neither.
 */

import { describe, expect, it } from 'vitest'
import type { SessionPart, SlotResult } from '@/db/schema/session-plans'
import { tryReadingOf } from '../registry'

const part = (extra: Record<string, unknown> = {}) =>
  ({ partNumber: 1, type: 'linear', slots: [], ...extra }) as unknown as SessionPart
const flashPart = (extra: Record<string, unknown> = {}) =>
  part({ type: 'abacus', presentation: 'flash_anzan', ...extra })
const row = (payload?: Record<string, unknown>) =>
  ({ partNumber: 1, isCorrect: true, payload }) as unknown as SlotResult

describe('tryReadingOf', () => {
  it("reads the pad's record: none, clean, or how many digits it refused", () => {
    expect(tryReadingOf(part(), row()).entry).toBeNull()
    expect(tryReadingOf(part(), row({ entry: { refused: [], backspaces: 0 } })).entry).toEqual({
      refused: 0,
    })
    const two = [
      { step: 0, after: '', digit: '7' },
      { step: 1, after: '1', digit: '3' },
    ]
    expect(tryReadingOf(part(), row({ entry: { refused: two, backspaces: 2 } })).entry).toEqual({
      refused: 2,
    })
    // A malformed record is no record
    expect(tryReadingOf(part(), row({ entry: { refused: 'x' } })).entry).toBeNull()
  })

  it("names a Flash try's dials in plain words; the starting dials are the start", () => {
    const at = (flash: unknown) => tryReadingOf(flashPart(), row({ flash })).setting
    expect(at({ numbers: 2, perTermMs: 2000, sums: 1 })).toEqual({
      key: 'dials:2:2000:1',
      words: '2 numbers, 2 seconds each, sums like 3 + 5',
      isStart: true,
    })
    expect(at({ numbers: 3, perTermMs: 2000, sums: 1 })?.isStart).toBe(false)
    expect(at({ numbers: 2, perTermMs: 1500, sums: 1 })?.isStart).toBe(false)
    expect(at({ numbers: 2, perTermMs: 2000, sums: 2 })?.isStart).toBe(false)
  })

  it('a legacy Flash row reads its level, from the row or else the part; level 1 is the start', () => {
    expect(tryReadingOf(flashPart(), row({ level: 1 })).setting).toEqual({
      key: 'level:1',
      words: '2 numbers, 1.5 seconds each',
      isStart: true,
    })
    expect(tryReadingOf(flashPart({ level: 3 }), row()).setting?.key).toBe('level:3')
    expect(tryReadingOf(flashPart({ level: 3 }), row()).setting?.isStart).toBe(false)
    expect(tryReadingOf(flashPart(), row()).setting?.key).toBe('level:1')
  })

  it('no setting off Flash; neither for an unknown kind or a row with no part', () => {
    expect(tryReadingOf(part(), row({ level: 2 })).setting).toBeNull()
    const none = { entry: null, setting: null }
    expect(tryReadingOf(part({ kind: 'not-a-kind' }), row({ level: 2 }))).toEqual(none)
    expect(tryReadingOf(undefined, row({ entry: { refused: [], backspaces: 0 } }))).toEqual(none)
  })
})
