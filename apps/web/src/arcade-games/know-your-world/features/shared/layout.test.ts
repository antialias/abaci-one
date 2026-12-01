import { describe, expect, it } from 'vitest'
import { getSafeZoneMargins } from './layout'

// The map keeps clear of the floating UI above it. On the arcade page that is
// the arcade's nav (150) and the prompt (140); in a box of its own (a practice
// break) nothing is above the game, so only the prompt's room (8 + 140)
describe('the map safe zone for where the game is drawn', () => {
  it('on the arcade page keeps the nav and the prompt clear', () => {
    expect(getSafeZoneMargins('viewport')).toEqual({ top: 290, right: 0, bottom: 0, left: 0 })
  })

  it('in a box of its own keeps only the prompt clear', () => {
    expect(getSafeZoneMargins('container')).toEqual({ top: 148, right: 0, bottom: 0, left: 0 })
  })
})
