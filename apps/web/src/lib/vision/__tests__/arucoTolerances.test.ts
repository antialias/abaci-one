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
  type ArucoImageHelpers,
  applyArucoTolerances,
  bestHitPerId,
  mergeOverlappingHits,
  notTooNearKeepingNested,
  readMarkerTolerantly,
} from '../arucoTolerances'

interface ArucoGlobals {
  AR: {
    Detector: new (o: { dictionaryName: string }) => {
      detect: (img: object) => Array<{ id: number }>
    }
    Dictionary: new (name: string) => { codeList: string[] }
  }
  CV: ArucoImageHelpers
}

function loadArucoLibrary(): ArucoGlobals {
  const ctx = createContext({})
  for (const f of ['cv.js', 'aruco.js']) {
    runInContext(readFileSync(join(__dirname, '../../../../public/js-aruco2', f), 'utf8'), ctx)
  }
  return ctx as unknown as ArucoGlobals
}

const { AR, CV } = loadArucoLibrary()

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
  applyArucoTolerances(d as unknown as ArucoDetectorInternals, CV)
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

  it.each([
    [40, 5, 1],
    [200, 4, 2],
    [130, 6, 0],
  ])('puts the corners on the black square (frame %i, %i px cells, blur %i)', (frame, cellPx, blur) => {
    const found = tolerantDetector().detect(printedMarker(frame, cellPx, blur)) as Array<{
      id: number
      corners: Array<{ x: number; y: number }>
    }>
    expect(found).toHaveLength(1)
    const lo = 40 + cellPx
    const hi = 40 + 8 * cellPx
    const truth = [
      [lo, lo],
      [hi, lo],
      [hi, hi],
      [lo, hi],
    ]
    for (const p of found[0].corners) {
      const nearest = Math.min(...truth.map(([x, y]) => Math.hypot(p.x - x, p.y - y)))
      expect(nearest).toBeLessThan(1.5)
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

describe('readMarkerTolerantly', () => {
  /** js-aruco2's 49×49 thresholded square for marker 0, with the given border cells white. */
  function warpedMarker0(whiteBorderCells: Array<[number, number]>) {
    const bits = new AR.Dictionary('ARUCO').codeList[0]
    const data = new Uint8Array(49 * 49)
    const white = (r: number, c: number) =>
      whiteBorderCells.some(([wr, wc]) => wr === r && wc === c) ||
      (r >= 1 && r <= 5 && c >= 1 && c <= 5 && bits[(r - 1) * 5 + (c - 1)] === '1')
    for (let y = 0; y < 49; y++) {
      for (let x = 0; x < 49; x++) data[y * 49 + x] = white(Math.floor(y / 7), Math.floor(x / 7)) ? 255 : 0
    }
    return { width: 49, height: 49, data }
  }
  const candidate = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ]
  const internals = () => stockDetector() as unknown as ArucoDetectorInternals

  it('reads a clean marker', () => {
    expect(readMarkerTolerantly(internals(), warpedMarker0([]), candidate)).toMatchObject({
      id: 0,
      hammingDistance: 0,
    })
  })

  it('accepts two white border cells and refuses a third', () => {
    const two: Array<[number, number]> = [
      [6, 6],
      [0, 3],
    ]
    expect(readMarkerTolerantly(internals(), warpedMarker0(two), candidate)?.id).toBe(0)
    expect(readMarkerTolerantly(internals(), warpedMarker0([...two, [3, 0]]), candidate)).toBeNull()
  })
})

describe('bestHitPerId', () => {
  const hit = (id: number, hammingDistance: number, tag: string) => ({ id, hammingDistance, tag })

  it('keeps the better-matching of two hits with one id', () => {
    const real = hit(0, 0, 'real')
    expect(bestHitPerId([real, hit(0, 2, 'stray')])).toEqual([real])
    expect(bestHitPerId([hit(0, 1, 'stray'), real])).toEqual([real])
  })

  it('drops an id whose best hits tie, so a stray cannot stand in for a corner', () => {
    const one = hit(1, 0, 'one')
    expect(bestHitPerId([hit(0, 0, 'a'), one, hit(0, 0, 'b')])).toEqual([one])
  })

  it('keeps one hit per id when there are no duplicates', () => {
    const hits = [hit(0, 0, 'a'), hit(1, 1, 'b'), hit(2, 0, 'c'), hit(3, 2, 'd')]
    expect(bestHitPerId(hits)).toEqual(hits)
  })
})

describe('mergeOverlappingHits', () => {
  const square = (x: number, y: number, side = 60) => [
    { x, y },
    { x: x + side, y },
    { x: x + side, y: y + side },
    { x, y: y + side },
  ]
  const hit = (id: number, x: number, y: number, hammingDistance: number, tag: string, side = 60) => ({
    id,
    corners: square(x, y, side),
    hammingDistance,
    tag,
  })

  it('counts one marker read at the same place by both thresholds once, the better-read copy', () => {
    const fine = hit(2, 100, 100, 0, 'fine')
    expect(mergeOverlappingHits([hit(2, 102, 99, 1, 'coarse'), fine])).toEqual([fine])
    expect(mergeOverlappingHits([fine, hit(2, 102, 99, 1, 'coarse')])).toEqual([fine])
  })

  it('keeps the first of two equally good copies', () => {
    const first = hit(0, 100, 100, 0, 'first')
    expect(mergeOverlappingHits([first, hit(0, 101, 101, 0, 'second')])).toEqual([first])
  })

  it('drops the white ring read as another id round a real marker', () => {
    const marker = hit(3, 100, 100, 0, 'marker')
    const ring = hit(1, 88, 88, 2, 'ring', 84)
    expect(mergeOverlappingHits([marker, ring])).toEqual([marker])
    expect(mergeOverlappingHits([ring, marker])).toEqual([marker])
  })

  it('keeps hits apart, even with one id, for bestHitPerId to judge', () => {
    const a = hit(0, 100, 100, 0, 'a')
    const b = hit(0, 400, 100, 0, 'b')
    const c = hit(1, 400, 400, 0, 'c')
    expect(mergeOverlappingHits([a, b, c])).toEqual([a, b, c])
    expect(bestHitPerId(mergeOverlappingHits([a, b, c]))).toEqual([c])
  })
})
