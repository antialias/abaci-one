import { describe, expect, it } from 'vitest'
import { buildPhoneGrid } from '../phoneGrid'
import { slotDividers } from '../slotCut'

const corners = {
  topLeft: { x: 35, y: 60 },
  topRight: { x: 510, y: 48 },
  bottomLeft: { x: 22, y: 390 },
  bottomRight: { x: 530, y: 402 },
}

describe('buildPhoneGrid', () => {
  it('has the outline but no column lines without a count from the laptop', () => {
    expect(buildPhoneGrid(corners, null)).toEqual({
      roi: { x: 22, y: 48, width: 508, height: 354 },
      corners,
      columnCount: 0,
      columnDividers: [],
      rotation: 0,
    })
  })

  it.each([1, 3, 5, 8, 13, 17])('has the lines for the %i columns the laptop sent', (count) => {
    const grid = buildPhoneGrid(corners, count)
    expect(grid.columnCount).toBe(count)
    expect(grid.columnDividers).toEqual(
      Array.from({ length: count - 1 }, (_, i) => (i + 1) / count)
    )
  })

  it('puts the lines halfway between the slots for a count the phone counted', () => {
    const grid = buildPhoneGrid(corners, 7, true)
    expect(grid.columnCount).toBe(7)
    expect(grid.columnDividers).toEqual(slotDividers(7))
  })
})
