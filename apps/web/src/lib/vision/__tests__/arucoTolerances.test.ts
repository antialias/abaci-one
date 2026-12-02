// @vitest-environment node
/**
 * The printed Studio marker (a 9×9-cell tile: one-cell white ring, black border, 5×5 data) on dark
 * and light frames, drawn and slightly blurred, through the real js-aruco2 the app loads.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createContext, runInContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import {
  type ArucoCandidate,
  type ArucoDetectorInternals,
  applyArucoTolerances,
  notTooNearKeepingNested,
} from '../arucoTolerances'

interface ArucoGlobals {
  AR: {
    Detector: new (o: { dictionaryName: string }) => {
      detect: (img: object) => Array<{ id: number }>
    }
    Dictionary: new (name: string) => { codeList: string[] }
  }
}

function loadArucoLibrary(): ArucoGlobals {
  const ctx = createContext({})
  for (const f of ['cv.js', 'aruco.js']) {
    runInContext(readFileSync(join(__dirname, '../../../../public/js-aruco2', f), 'utf8'), ctx)
  }
  return ctx as unknown as ArucoGlobals
}

const { AR } = loadArucoLibrary()

/** A grey picture of the printed tile at (40, 40), 3×3 box-blurred `blur` times, as RGBA. */
function printedMarker(frameGrey: number, cellPx: number, blur: number, id = 0) {
  const W = 160
  const H = 160
  let grey = new Float32Array(W * H).fill(frameGrey)
  const bits = new AR.Dictionary('ARUCO').codeList[id]
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const inBlack = r >= 1 && r <= 7 && c >= 1 && c <= 7
      const inData = r >= 2 && r <= 6 && c >= 2 && c <= 6
      const v = !inBlack || (inData && bits[(r - 2) * 5 + (c - 2)] === '1') ? 255 : 25
      for (let y = 0; y < cellPx; y++) {
        for (let x = 0; x < cellPx; x++) grey[(40 + r * cellPx + y) * W + 40 + c * cellPx + x] = v
      }
    }
  }
  for (let p = 0; p < blur; p++) {
    const out = new Float32Array(W * H)
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        let t = 0
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) t += grey[(y + dy) * W + x + dx]
        out[y * W + x] = t / 9
      }
    }
    grey = out
  }
  const data = new Uint8ClampedArray(W * H * 4)
  for (let i = 0; i < W * H; i++) {
    data[4 * i] = data[4 * i + 1] = data[4 * i + 2] = grey[i]
    data[4 * i + 3] = 255
  }
  return { width: W, height: H, data }
}

function stockDetector() {
  return new AR.Detector({ dictionaryName: 'ARUCO' })
}

function tolerantDetector() {
  const d = stockDetector()
  applyArucoTolerances(d as unknown as ArucoDetectorInternals)
  return d
}

describe('finding the printed Studio markers', () => {
  it.each([
    ['dark frame', 40, 5, 1],
    ['dark frame, small marker', 70, 3, 0],
    ['light frame', 200, 4, 2],
    ['near-white frame', 230, 4, 2],
  ])('finds the marker on a %s, which js-aruco2 alone misses', (_, frame, cellPx, blur) => {
    const img = printedMarker(frame, cellPx, blur)
    expect(stockDetector().detect(img)).toEqual([])
    expect(tolerantDetector().detect(img).map((m) => m.id)).toEqual([0])
  })

  it('finds it on every frame shade, marker size and blur tried', () => {
    for (const frame of [40, 70, 130, 200, 230]) {
      for (const cellPx of [3, 4, 5]) {
        for (const blur of [0, 1, 2]) {
          const ids = tolerantDetector()
            .detect(printedMarker(frame, cellPx, blur, 3))
            .map((m) => m.id)
          expect(ids, `frame ${frame}, ${cellPx} px cells, blur ${blur}`).toEqual([3])
        }
      }
    }
  })

  it('finds nothing in a picture without a marker', () => {
    const W = 160
    const data = new Uint8ClampedArray(W * W * 4)
    for (let i = 0; i < W * W; i++) {
      const v = (i % W) < 80 ? 60 : 210
      data[4 * i] = data[4 * i + 1] = data[4 * i + 2] = v
      data[4 * i + 3] = 255
    }
    expect(tolerantDetector().detect({ width: W, height: W, data })).toEqual([])
  })
})

describe('notTooNearKeepingNested', () => {
  const square = (cx: number, cy: number, half: number): ArucoCandidate => [
    { x: cx - half, y: cy - half },
    { x: cx + half, y: cy - half },
    { x: cx + half, y: cy + half },
    { x: cx - half, y: cy + half },
  ]

  it('keeps both of a tile outline and the marker inside it', () => {
    const outline = square(50, 50, 18)
    const marker = square(50, 50, 14)
    expect(notTooNearKeepingNested([outline, marker], 10)).toEqual([outline, marker])
  })

  it('still merges one square found twice, keeping the bigger', () => {
    const a = square(50, 50, 14)
    const b = square(51, 50, 14.5)
    expect(notTooNearKeepingNested([a, b], 10)).toEqual([b])
  })

  it('keeps squares that are far apart', () => {
    const a = square(50, 50, 14)
    const b = square(120, 50, 14)
    expect(notTooNearKeepingNested([a, b], 10)).toEqual([a, b])
  })
})
