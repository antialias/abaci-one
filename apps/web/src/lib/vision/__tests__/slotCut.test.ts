// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { QuadCorners } from '@/types/vision'
import { frameColumnFields, isColumnCount } from '../frameColumns'
import { apply3 } from '../frameFinder'
import {
  COLUMN_H,
  COLUMN_W,
  cutSlotColumns,
  QUAD_DEPTH_MM,
  quadWidthMm,
  SLOT_SX,
  SLOT_SY,
  SLOT_WINDOW_H,
  SLOT_WINDOW_TOP,
  SLOT_WINDOW_W,
  slotCanvasSize,
  slotDividers,
  slotWindowLeft,
  slotCanvasMap,
  warpSlotCanvas,
} from '../slotCut'

describe('the slot canvas', () => {
  it('grows with the count and keeps its height', () => {
    expect(slotCanvasSize(3)).toEqual({ width: 247, height: 410 })
    expect(slotCanvasSize(4)).toEqual({ width: 310, height: 410 })
    expect(slotCanvasSize(21)).toEqual({ width: 1388, height: 410 })
    expect(quadWidthMm(4)).toBe(61.5)
  })

  it.each([3, 4, 9, 13, 21, 23, 27])('has every slot window of %i columns inside it', (n) => {
    const { width, height } = slotCanvasSize(n)
    expect(SLOT_WINDOW_TOP).toBe(13)
    expect(SLOT_WINDOW_TOP + SLOT_WINDOW_H).toBeLessThanOrEqual(height)
    expect(slotWindowLeft(0)).toBe(24)
    for (let k = 0; k < n; k++) {
      expect(slotWindowLeft(k)).toBeGreaterThanOrEqual(0)
      expect(slotWindowLeft(k) + SLOT_WINDOW_W).toBeLessThanOrEqual(width)
      // centred on slot k: 11.25 + 13 k mm from the quad's left line, plus the 1 mm pad
      const centre = slotWindowLeft(k) + (SLOT_WINDOW_W - 1) / 2
      expect(Math.abs(centre - (11.25 + 13 * k + 1) * SLOT_SX)).toBeLessThanOrEqual(0.5)
    }
  })

  it('draws its dividers halfway between slots', () => {
    expect(slotDividers(1)).toEqual([])
    const d = slotDividers(5)
    expect(d).toHaveLength(4)
    expect(d[0]).toBeCloseTo(17.75 / quadWidthMm(5))
    expect(d[3] - d[2]).toBeCloseTo(13 / quadWidthMm(5))
  })

  it('maps the canvas onto itself when the corners sit where the canvas puts them', () => {
    const n = 3
    const W = quadWidthMm(n)
    const at = (x: number, y: number) => ({ x: (x + 1) * SLOT_SX, y: (y + 1) * SLOT_SY })
    const corners: QuadCorners = {
      topLeft: at(0, 0),
      topRight: at(W, 0),
      bottomRight: at(W, QUAD_DEPTH_MM),
      bottomLeft: at(0, QUAD_DEPTH_MM),
    }
    const m = slotCanvasMap(corners, n)
    for (const [x, y] of [
      [0, 0],
      [123, 45],
      [246, 409],
    ]) {
      const [px, py] = apply3(m, [x, y])
      expect(px).toBeCloseTo(x, 3)
      expect(py).toBeCloseTo(y, 3)
    }
  })

  it('is the picture itself when the corners sit where the canvas puts them', () => {
    const n = 3
    const { width, height } = slotCanvasSize(n)
    const data = new Uint8ClampedArray(width * height * 4)
    for (let i = 0; i < width * height; i++) {
      data[i * 4] = i % 251
      data[i * 4 + 1] = (i * 7) % 253
      data[i * 4 + 2] = (i * 13) % 255
      data[i * 4 + 3] = 9
    }
    const W = quadWidthMm(n)
    const at = (x: number, y: number) => ({ x: (x + 1) * SLOT_SX, y: (y + 1) * SLOT_SY })
    const corners: QuadCorners = {
      topLeft: at(0, 0),
      topRight: at(W, 0),
      bottomRight: at(W, QUAD_DEPTH_MM),
      bottomLeft: at(0, QUAD_DEPTH_MM),
    }
    const canvas = warpSlotCanvas({ width, height, channels: 4, data }, corners, n)
    expect(canvas).toMatchObject({ width, height, channels: 4 })
    let off = 0
    for (let i = 0; i < width * height; i++) {
      for (let c = 0; c < 3; c++)
        off = Math.max(off, Math.abs(canvas.data[i * 4 + c] - data[i * 4 + c]))
      expect(canvas.data[i * 4 + 3]).toBe(255)
    }
    expect(off).toBeLessThanOrEqual(1)
  })
})

describe('cutSlotColumns', () => {
  it('refuses a picture that is not the slot canvas for its count', () => {
    const { width, height } = slotCanvasSize(5)
    const canvas = { width, height, channels: 4, data: new Uint8ClampedArray(width * height * 4) }
    expect(cutSlotColumns(canvas, 6)).toBeNull()
    expect(cutSlotColumns({ ...canvas, width: 300, height: 400 }, 5)).toBeNull()
  })

  it('cuts one grey 64 × 128 picture a slot, each from its own window', () => {
    const n = 4
    const { width, height } = slotCanvasSize(n)
    // grey = round(0.299 R + 0.587 G + 0.114 B)
    const colour = [100, 150, 50]
    for (let k = 0; k < n; k++) {
      // only slot k's window painted (the windows overlap their neighbours a little)
      const data = new Uint8ClampedArray(width * height * 4)
      for (let y = SLOT_WINDOW_TOP; y < SLOT_WINDOW_TOP + SLOT_WINDOW_H; y++) {
        for (let x = slotWindowLeft(k); x < slotWindowLeft(k) + SLOT_WINDOW_W; x++) {
          data.set([...colour, 255], (y * width + x) * 4)
        }
      }
      const columns = cutSlotColumns({ width, height, channels: 4, data }, n)!
      expect(columns).toHaveLength(n)
      expect(columns[k]).toHaveLength(COLUMN_W * COLUMN_H)
      expect(new Set(columns[k])).toEqual(new Set([124]))
      for (let j = 0; j < n; j++)
        if (Math.abs(j - k) > 1) expect(new Set(columns[j])).toEqual(new Set([0]))
    }
  })
})

describe('the frame count fields', () => {
  it('pass only a whole count from 3 to 27 with a known source, and only together', () => {
    expect(isColumnCount(3)).toBe(true)
    expect(isColumnCount(21)).toBe(true)
    expect(isColumnCount(27)).toBe(true)
    for (const odd of [2, 28, 7.5, '7', null, Number.NaN]) expect(isColumnCount(odd)).toBe(false)
    expect(frameColumnFields(7, 'counted')).toEqual({ columns: 7, columnsBy: 'counted' })
    expect(frameColumnFields(7, 'setting')).toEqual({ columns: 7, columnsBy: 'setting' })
    expect(frameColumnFields(7, 'guess')).toEqual({})
    expect(frameColumnFields(7, undefined)).toEqual({})
    expect(frameColumnFields(undefined, 'counted')).toEqual({})
    expect(frameColumnFields(30, 'counted')).toEqual({})
  })
})
