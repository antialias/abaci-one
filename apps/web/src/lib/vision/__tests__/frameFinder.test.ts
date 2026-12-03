// @vitest-environment node
/**
 * The frame finder's arithmetic (frameFinder.ts) on made-up inputs. Its agreement with the Python
 * that trained the networks is checked picture by picture outside the repo (the pictures stay
 * on the laptop); these pin the pieces that agreement rests on.
 */
import { describe, expect, it } from 'vitest'
import {
  apply3,
  CANVAS_H,
  CANVAS_W,
  cutPatch,
  decodeFind,
  FIND_OUTPUTS,
  findFrame,
  fromCanvas,
  GRID,
  type Mat3,
  PATCH,
  patchMap,
  perspective,
  type Quad,
  resizeArea,
  softPlace,
  toByte,
  toCanvas,
  toPicture,
} from '../frameFinder'

const MAP_W = CANVAS_W / 4
const MAP_H = CANVAS_H / 4

function invert3(m: Mat3): Mat3 {
  const [a, b, c, d, e, f, g, h, i] = m
  const A = e * i - f * h
  const B = -(d * i - f * g)
  const C = d * h - e * g
  const det = a * A + b * B + c * C
  return [
    A / det,
    -(b * i - c * h) / det,
    (b * f - c * e) / det,
    B / det,
    (a * i - c * g) / det,
    -(a * f - c * d) / det,
    C / det,
    -(a * h - b * g) / det,
    (a * e - b * d) / det,
  ]
}

const close = (p: number[], q: number[], digits = 6) =>
  p.forEach((v, k) => expect(v).toBeCloseTo(q[k], digits))

describe('toByte (OpenCV saturate_cast)', () => {
  it('rounds halves to even and clamps', () => {
    expect([0.5, 1.5, 2.5, 2.4999, 2.5001, -3, 255.4, 300].map(toByte)).toEqual([
      0, 2, 2, 2, 3, 0, 255, 255,
    ])
  })
})

describe('resizeArea', () => {
  it('averages each block when shrinking by a whole factor, halves to even', () => {
    // 4 x 2 -> 2 x 1, one channel spread over BGR
    const px = [10, 11, 20, 23, 10, 12, 20, 22]
    const src = { width: 4, height: 2, data: Uint8Array.from(px.flatMap((v) => [v, v, v])) }
    // (10+11+10+12)/4 = 10.75 -> 11; (20+23+20+22)/4 = 21.25 -> 21
    expect(Array.from(resizeArea(src, 2, 1).data)).toEqual([11, 11, 11, 21, 21, 21])
    const half = { width: 2, height: 1, data: Uint8Array.from([1, 1, 1, 2, 2, 2]) }
    // 1.5 -> 2 (even)
    expect(Array.from(resizeArea(half, 1, 1).data)).toEqual([2, 2, 2])
  })

  it('weights each source pixel by how much of it an output pixel covers', () => {
    // 3 -> 2: output 0 covers pixel 0 and half of pixel 1
    const src = { width: 3, height: 1, data: Uint8Array.from([0, 0, 0, 90, 90, 90, 30, 30, 30]) }
    expect(Array.from(resizeArea(src, 2, 1).data)).toEqual([30, 30, 30, 50, 50, 50])
  })

  it('keeps a flat picture flat, shrinking or enlarging', () => {
    const flat = { width: 9, height: 16, data: new Uint8Array(9 * 16 * 3).fill(77) }
    expect(new Set(resizeArea(flat, 4, 7).data)).toEqual(new Set([77]))
    expect(new Set(resizeArea(flat, 20, 31).data)).toEqual(new Set([77]))
  })

  it('enlarges by repeating pixels and blending only across their edges', () => {
    // 2 -> 3: OpenCV's INTER_AREA gives a, a/b blend, b
    const src = { width: 2, height: 1, data: Uint8Array.from([0, 0, 0, 120, 120, 120]) }
    expect(Array.from(resizeArea(src, 3, 1).data)).toEqual([0, 0, 0, 60, 60, 60, 120, 120, 120])
  })
})

describe('toPicture', () => {
  it('stands a sideways frame up (a quarter clockwise) and maps points back', () => {
    // 1280 x 720 landscape: turned it is exactly 720 x 1280, no resize
    const w = 1280
    const h = 720
    const data = new Uint8ClampedArray(w * h * 4)
    const at = (x: number, y: number) => (y * w + x) * 4
    data.set([200, 100, 50, 255], at(5, 700)) // red-first: R 200, G 100, B 50
    const { picture, toFrame } = toPicture({ width: w, height: h, data })
    expect([picture.width, picture.height]).toEqual([720, 1280])
    // frame (5, 700) shows at upright (h - 1 - 700, 5) = (19, 5), in BGR
    const o = (5 * 720 + 19) * 3
    expect(Array.from(picture.data.slice(o, o + 3))).toEqual([50, 100, 200])
    expect(toFrame([19, 5])).toEqual([5, 700])
  })

  it('pads another shape with black to 9:16 and maps points back', () => {
    // 720 x 960 (3:4) -> padded to 720 x 1280, 160 rows above
    const frame = { width: 720, height: 960, data: new Uint8ClampedArray(720 * 960 * 4).fill(255) }
    const { picture, toFrame } = toPicture(frame)
    expect(picture.data[(10 * 720 + 10) * 3]).toBe(0)
    expect(picture.data[(200 * 720 + 10) * 3]).toBe(255)
    expect(toFrame([30, 160])).toEqual([30, 0])
  })
})

describe('toCanvas and fromCanvas', () => {
  it('puts the picture shrunk by 4 in the middle of the 192 x 320 canvas', () => {
    const picture = { width: 720, height: 1280, data: new Uint8Array(720 * 1280 * 3).fill(9) }
    const canvas = toCanvas(picture)
    expect(canvas.length).toBe(CANVAS_W * CANVAS_H * 3)
    expect(canvas[0]).toBe(0) // the 6 px border
    expect(canvas[6 * 3]).toBe(9)
    expect(canvas[(CANVAS_W - 7) * 3]).toBe(9)
    expect(canvas[(CANVAS_W - 6) * 3]).toBe(0)
    expect(fromCanvas([6, 0])).toEqual([0, 0])
    expect(fromCanvas([96, 160])).toEqual([360, 640])
  })
})

/** A find output whose corner maps have the given logits at cells, everything else 0. */
function findOutput(peaks: { corner: number; x: number; y: number; logit: number }[], here = 0) {
  const out = new Float32Array(FIND_OUTPUTS)
  for (const p of peaks) out[(p.y * MAP_W + p.x) * 4 + p.corner] = p.logit
  out[FIND_OUTPUTS - 1] = here
  return out
}

describe('decodeFind', () => {
  it('reads a sharp peak at its cell centre and the score through a sigmoid', () => {
    const peaks = [
      { corner: 0, x: 3, y: 5, logit: 50 },
      { corner: 1, x: 40, y: 6, logit: 50 },
      { corner: 2, x: 41, y: 70, logit: 50 },
      { corner: 3, x: 0, y: MAP_H - 1, logit: 50 },
    ]
    const { quad, here } = decodeFind(findOutput(peaks, 2))
    peaks.forEach((p, i) => close(quad[i], [(p.x + 0.5) * 4 - 0.5, (p.y + 0.5) * 4 - 0.5], 4))
    expect(here).toBeCloseTo(1 / (1 + Math.exp(-2)), 6)
  })

  it('averages over the 5 x 5 cells around the strongest one', () => {
    const { quad } = decodeFind(
      findOutput([
        { corner: 0, x: 10, y: 10, logit: 20 },
        { corner: 0, x: 11, y: 10, logit: 20 },
      ])
    )
    close(quad[0], [(10.5 + 0.5) * 4 - 0.5, (10 + 0.5) * 4 - 0.5], 4)
  })

  it('a map torn between two far places gives one of them, not the point between', () => {
    const { quad } = decodeFind(
      findOutput([
        { corner: 2, x: 5, y: 5, logit: 20 },
        { corner: 2, x: 30, y: 60, logit: 19.5 },
      ])
    )
    close(quad[2], [(5 + 0.5) * 4 - 0.5, (5 + 0.5) * 4 - 0.5], 3)
  })
})

const QUAD: Quad = [
  [180, 300],
  [560, 320],
  [600, 520],
  [150, 490],
]

describe('perspective and patchMap', () => {
  it('perspective takes each corner onto its target', () => {
    const unit: Quad = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]
    const H = perspective(unit, QUAD)
    unit.forEach((p, i) => close(apply3(H, p), QUAD[i]))
  })

  it("puts each corner at its close-up's centre, with the frame down and to the right", () => {
    const centre = (PATCH - 1) / 2
    const middle: [number, number] = [
      QUAD.reduce((s, p) => s + p[0], 0) / 4,
      QUAD.reduce((s, p) => s + p[1], 0) / 4,
    ]
    for (let i = 0; i < 4; i++) {
      const m = patchMap(QUAD, i)
      close(apply3(m, [centre, centre]), QUAD[i])
      // round trip through the inverse
      const back = apply3(invert3(m), apply3(m, [12.25, 40.5]))
      close(back, [12.25, 40.5])
      // the quad's middle lies down-right of the corner in every close-up
      const [x, y] = apply3(invert3(m), middle)
      expect(x).toBeGreaterThan(centre)
      expect(y).toBeGreaterThan(centre)
    }
  })

  it('a close-up spans ±0.3 of the abacus depth: patch edge to edge = 0.6 depths', () => {
    // A rectangle 400 wide, 100 deep: the close-up of the top-left corner runs 60 px down
    const rect: Quad = [
      [100, 100],
      [500, 100],
      [500, 200],
      [100, 200],
    ]
    const m = patchMap(rect, 0)
    close(apply3(m, [0, 0]), [70, 70])
    close(apply3(m, [PATCH - 1, PATCH - 1]), [130, 130])
  })
})

describe('cutPatch', () => {
  it('samples bilinearly at float coordinates, black outside the picture', () => {
    // picture value = x (all channels): bilinear is exact on it
    const width = 100
    const height = 80
    const data = new Uint8Array(width * height * 3)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) data.fill(x, (y * width + x) * 3, (y * width + x) * 3 + 3)
    const out = new Float32Array(PATCH * PATCH * 3)
    // close-up (x, y) -> picture (x + 10.25, y + 3)
    cutPatch({ width, height, data }, [1, 0, 10.25, 0, 1, 3, 0, 0, 1], out, 0)
    expect(out[(5 * PATCH + 0) * 3]).toBe(10) // 10.25 -> 10
    expect(out[(5 * PATCH + 20) * 3]).toBe(30) // 30.25 -> 30
    const outside = new Float32Array(PATCH * PATCH * 3)
    cutPatch({ width, height, data }, [1, 0, -500, 0, 1, 0, 0, 0, 1], outside, 0)
    expect(Math.max(...outside)).toBe(0)
  })
})

describe('softPlace', () => {
  it('puts all the weight on one cell at that cell centre (2k + 0.5)', () => {
    const p = new Float32Array(GRID * GRID * 2)
    p[GRID * GRID + 3 * GRID + 7] = 1 // second close-up, row 3, column 7
    expect(softPlace(p, GRID * GRID)).toEqual([14.5, 6.5])
  })

  it('is the mean of the cell centres', () => {
    const p = new Float32Array(GRID * GRID).fill(1 / (GRID * GRID))
    close(softPlace(p, 0), [31.5, 31.5], 4)
  })
})

describe('findFrame', () => {
  it('runs both stages and gives corners in the frame: a close-up net that agrees keeps them', async () => {
    const corner = { x: 10, y: 20 }
    const peaks = [
      { corner: 0, ...corner, logit: 60 },
      { corner: 1, x: 37, y: 20, logit: 60 },
      { corner: 2, x: 37, y: 40, logit: 60 },
      { corner: 3, x: 10, y: 40, logit: 60 },
    ]
    const refineCounts: number[] = []
    const nets = {
      find: async (canvas: Float32Array) => {
        expect(canvas.length).toBe(CANVAS_W * CANVAS_H * 3)
        return findOutput(peaks, 5)
      },
      // every close-up says "the corner is where you cut me": the centre cell pair
      refine: async (_patches: Float32Array, count: number) => {
        refineCounts.push(count)
        const p = new Float32Array(count * GRID * GRID)
        for (let n = 0; n < count; n++)
          for (const [x, y] of [
            [15, 15],
            [16, 15],
            [15, 16],
            [16, 16],
          ])
            p[n * GRID * GRID + y * GRID + x] = 0.25
        return p
      },
    }
    const frame = { width: 720, height: 1280, data: new Uint8ClampedArray(720 * 1280 * 4) }
    const found = await findFrame(frame, nets)
    expect(refineCounts).toEqual([4, 4])
    expect(found.here).toBeCloseTo(1 / (1 + Math.exp(-5)), 6)
    const first = fromCanvas([(10 + 0.5) * 4 - 0.5, (20 + 0.5) * 4 - 0.5])
    expect(found.first.topLeft.x).toBeCloseTo(first[0], 3)
    expect(found.first.topLeft.y).toBeCloseTo(first[1], 3)
    expect(found.corners.topLeft.x).toBeCloseTo(first[0], 3)
    expect(found.corners.bottomRight.y).toBeCloseTo(found.first.bottomRight.y, 3)
  })
})
