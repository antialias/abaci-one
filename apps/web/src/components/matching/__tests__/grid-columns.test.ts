import { afterEach, describe, expect, it, vi } from 'vitest'
import { calculateOptimalGrid } from '../MemoryGrid'

// Six pairs, as the matching game configures them
const SIX_PAIRS = { mobileColumns: 3, tabletColumns: 4, desktopColumns: 4, landscapeColumns: 6 }

const grid = (width: number, height: number) => {
  vi.stubGlobal('innerWidth', width)
  vi.stubGlobal('innerHeight', height)
  return calculateOptimalGrid(12, width / height, SIX_PAIRS)
}

describe('calculateOptimalGrid', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('a phone held sideways takes the landscape columns: two rows fit its short screen (Gitea #54)', () => {
    expect(grid(667, 375)).toEqual({ columns: 6, rows: 2 })
    expect(grid(568, 320)).toEqual({ columns: 6, rows: 2 })
  })

  it('a phone held upright, a tablet and a desktop keep their columns', () => {
    expect(grid(390, 844)).toEqual({ columns: 3, rows: 4 })
    expect(grid(1180, 820)).toEqual({ columns: 4, rows: 3 })
    // A wide desktop had the landscape columns already
    expect(grid(1440, 900)).toEqual({ columns: 6, rows: 2 })
  })
})
