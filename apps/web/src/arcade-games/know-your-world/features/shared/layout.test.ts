import { describe, expect, it } from 'vitest'
import { NAV_HEIGHT_OFFSET, PROMPT_RESERVE, SAFE_ZONE_MARGINS } from './constants'
import { BOX_UI_TOP, getNavReserve, getSafeZoneMargins } from './layout'

// Gitea #54: in a practice break the game has a box of its own, with no
// arcade nav over it, so none of the nav's room is kept
describe('the room kept at the top for a nav', () => {
  it('on the arcade page is the nav height, as before', () => {
    expect(getNavReserve('viewport')).toBe(NAV_HEIGHT_OFFSET)
    expect(getSafeZoneMargins('viewport')).toBe(SAFE_ZONE_MARGINS)
    expect(getSafeZoneMargins('viewport').top).toBe(290)
  })

  it('in a practice break is none: the map is kept clear only of the prompt', () => {
    expect(getNavReserve('container')).toBe(0)
    expect(getSafeZoneMargins('container')).toEqual({
      ...SAFE_ZONE_MARGINS,
      top: BOX_UI_TOP + PROMPT_RESERVE,
    })
  })
})
