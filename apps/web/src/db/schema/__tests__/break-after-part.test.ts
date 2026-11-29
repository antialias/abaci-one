/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import {
  breakAfterPart,
  gameFollowsPart,
  nextBreakAfter,
} from '@/db/schema/session-plan-helpers'
import type { GameBreakSettings } from '@/db/schema/session-plans'

const on = { enabled: true } as GameBreakSettings
const off = { enabled: false } as GameBreakSettings

describe('breakAfterPart: a game after a part (practice-kinds A28.4)', () => {
  it('unmarked parts (every plan before K6a-1): a game in every gap, none after the last', () => {
    const parts = [{}, {}, {}]
    expect([0, 1, 2].map((i) => breakAfterPart({ gameBreakSettings: on, parts }, i))).toEqual([
      true,
      true,
      false,
    ])
  })

  it('breaks off: none, whatever the marks', () => {
    const parts = [{ gameAfter: true }, { gameAfter: true }]
    expect(breakAfterPart({ gameBreakSettings: off, parts }, 0)).toBe(false)
    expect(breakAfterPart({ gameBreakSettings: null, parts }, 0)).toBe(false)
  })

  it('a part marked false: no game after it', () => {
    const parts = [{ gameAfter: false }, { gameAfter: true }, {}]
    expect(breakAfterPart({ gameBreakSettings: on, parts }, 0)).toBe(false)
    expect(breakAfterPart({ gameBreakSettings: on, parts }, 1)).toBe(true)
  })

  it('out of range: none', () => {
    expect(gameFollowsPart([{}, {}], -1)).toBe(false)
    expect(gameFollowsPart([{}, {}], 1)).toBe(false)
    expect(gameFollowsPart([], 0)).toBe(false)
  })

  it('nextBreakAfter: the first marked part at or after the index, or null', () => {
    const parts = [{ gameAfter: false }, { gameAfter: false }, {}, {}]
    expect(nextBreakAfter({ gameBreakSettings: on, parts }, 0)).toBe(2)
    expect(nextBreakAfter({ gameBreakSettings: on, parts }, 3)).toBeNull()
    expect(nextBreakAfter({ gameBreakSettings: off, parts }, 0)).toBeNull()
    expect(
      nextBreakAfter({ gameBreakSettings: on, parts: [{}, { gameAfter: false }, {}] }, 1)
    ).toBeNull()
  })
})
