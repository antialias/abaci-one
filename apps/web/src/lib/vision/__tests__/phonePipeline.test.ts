// @vitest-environment node
/**
 * The phone's look (phonePipeline.ts) with scripted finder and counter runs: it makes the
 * decisions the camera page made before it was moved out (the holds' own steps, replayed beside
 * it, are the reference), and cuts, encodes and paces the frames as the page and hook did.
 */
import { describe, expect, it } from 'vitest'
import type { QuadCorners } from '@/types/vision'
import type { CountedReading } from '../columnCounter'
import { COUNT_GAP_MS, RECOUNT_MS } from '../columnCountHold'
import type { LoadedColumnCounter } from '../columnCounterNets'
import type { FoundFrame } from '../frameFinder'
import { HOLD_FOR_MS, type HoldState, NO_HOLD, stepHold } from '../frameFinderHold'
import type { LoadedFrameFinder } from '../frameFinderNets'
import { cutQuad } from '../phoneCut'
import {
  createPhonePipeline,
  FRAME_EVERY_MS,
  type LookResult,
  type PhonePipelineDeps,
  type PipelineLogEntry,
  type SendWanted,
} from '../phonePipeline'
import { slotCanvasSize } from '../slotCut'
import { virtualQuad } from '../sorobanCut'

/** The holds' tests' abacus: 400 px wide (2 % is 8 px, 10 % is 40 px) */
const A: QuadCorners = {
  topLeft: { x: 100, y: 100 },
  topRight: { x: 500, y: 100 },
  bottomRight: { x: 500, y: 300 },
  bottomLeft: { x: 100, y: 300 },
}
function shift(q: QuadCorners, dx: number, dy: number, only?: (keyof QuadCorners)[]): QuadCorners {
  const out = { ...q }
  for (const k of only ?? (Object.keys(q) as (keyof QuadCorners)[])) {
    out[k] = { x: q[k].x + dx, y: q[k].y + dy }
  }
  return out
}

const W = 640
const H = 480
const frame = () => {
  const data = new Uint8ClampedArray(W * H * 4)
  for (let i = 0; i < W * H; i++) {
    data[i * 4] = i % 251
    data[i * 4 + 1] = (i * 7) % 253
    data[i * 4 + 2] = (i * 13) % 255
    data[i * 4 + 3] = 255
  }
  return { width: W, height: H, data }
}
const FRAME = frame()

const FINDER: LoadedFrameFinder = {
  id: 'finder-test',
  threshold: 0.5,
  nets: { find: async () => [], refine: async () => [] },
}
const STUDIO: LoadedColumnCounter = {
  id: 'counter-test',
  net: async () => [],
  spec: { classes: [], marginXMm: 20, maxWidthMm: 330 },
  depth: null,
}

/** What a run of the finder sees: an abacus at these corners, or none (null) */
type Seen = QuadCorners | null
const found = (seen: Seen): FoundFrame =>
  seen ? { corners: seen, first: seen, here: 0.99 } : { corners: A, first: A, here: 0.01 }
const reading = (count: number | null, extra: Partial<CountedReading> = {}): CountedReading => ({
  count,
  kind: count === null ? null : 'studio',
  top: count,
  topKind: count === null ? null : 'studio',
  p: 0.987654,
  peaks: count ?? 0,
  peakX: [],
  row: null,
  ...extra,
})

function harness(opts: { counter?: LoadedColumnCounter | null } = {}) {
  let clock = 10_000
  let seen: Seen = null
  let count: CountedReading = reading(null)
  const encoded: { width: number; height: number; size?: { width: number; height: number } }[] = []
  const counterRuns: QuadCorners[] = []
  const deps: PhonePipelineDeps = {
    loadFrameFinder: async () => FINDER,
    runFrameFinder: async () => ({ finder: FINDER, found: found(seen) }),
    loadColumnCounter: async () => opts.counter ?? null,
    runColumnCounter: async (_counter, _picture, corners) => {
      counterRuns.push(corners)
      return count
    },
    encodeJpeg: (picture, _quality, size) => {
      encoded.push({ width: picture.width, height: picture.height, size })
      return `jpeg-${encoded.length}`
    },
    now: () => clock,
  }
  const pipeline = createPhonePipeline(deps)
  return {
    encoded,
    counterRuns,
    clock: () => clock,
    /** One look `ms` after the last, with the abacus at `at`; every run it starts finishes */
    async look(at: Seen, ms = 120, send: SendWanted = 'any'): Promise<LookResult> {
      clock += ms
      seen = at
      const result = await pipeline.look(FRAME, send)
      await new Promise((resolve) => setTimeout(resolve, 0))
      return result
    },
    counts(r: CountedReading) {
      count = r
    },
  }
}

describe('the phone pipeline', () => {
  it('sends the whole desk, 640 wide, until the finder holds a frame', async () => {
    const p = harness()
    const first = await p.look(A)
    // The finder loads on the first look; its first run is on the next
    expect(first).toMatchObject({ held: null, cut: null, finderOn: false, finderStarted: false })
    expect(first.frame).toEqual({
      mode: 'raw',
      imageData: 'jpeg-1',
      videoDimensions: { width: 640, height: 480 },
    })
    expect(p.encoded[0]).toEqual({ width: W, height: H, size: { width: 640, height: 480 } })
    const second = await p.look(A)
    expect(second).toMatchObject({ held: null, finderOn: true, finderStarted: true })
    // With the frame mode still raw, the hook's send loop sends the desk: nothing is encoded
    expect((await p.look(null, 120, 'cut')).frame).toBeNull()
  })

  it('makes the hold decisions the hold makes, look by look', async () => {
    const p = harness()
    await p.look(null) // loads the finder
    // Taken, refreshed, a hand over one corner, not sure, a move followed after two in a row
    const script: Seen[] = [
      A,
      A,
      shift(A, 3, 0),
      shift(A, 60, 0, ['topLeft']),
      null,
      shift(A, 100, 40),
      shift(A, 100, 40),
      shift(A, 100, 40),
    ]
    const started = new Map<number, { seen: Seen; t: number }>()
    const entries: PipelineLogEntry[] = []
    for (const seen of script) {
      const r = await p.look(seen)
      expect(r.finderStarted).toBe(true)
      started.set(r.look, { seen, t: p.clock() })
      entries.push(...r.log)
    }
    entries.push(...(await p.look(null)).log)
    // A run can report in the look it started on (when the look waits on its JPEG) or later
    const runs = entries
      .flatMap((e) => (e.kind === 'finder' ? [e.run] : []))
      .filter((run) => started.has(run.look))
    expect(runs.map((run) => run.look)).toEqual([...started.keys()])
    // The hold's own steps, on the same results at the same times
    let reference: HoldState = NO_HOLD
    for (const run of runs) {
      const at = started.get(run.look)
      if (!at) throw new Error('a run on no look')
      const { corners, here } = found(at.seen)
      const step = stepHold(reference, { corners, here, t: at.t }, FINDER.threshold)
      reference = step.state
      expect(run).toMatchObject({ model: 'finder-test', w: W, h: H, found: found(at.seen) })
      expect(run.step).toEqual(step)
    }
    expect(runs.map((run) => run.step.decision)).toEqual([
      'wait',
      'take',
      'refresh',
      'keep',
      'unsure',
      'moving',
      'move',
      'refresh',
    ])
  })

  it('cuts the plain 300 × 400 at the held corners while nothing is counted', async () => {
    const p = harness()
    for (let i = 0; i < 4; i++) await p.look(A)
    const r = await p.look(A)
    expect(r.held).toEqual(A)
    expect(r.cut).toEqual({ corners: A, columns: null, counted: false })
    expect(r.frame).toEqual({ mode: 'cropped', imageData: expect.any(String), cutBy: 'finder' })
    expect(p.encoded.at(-1)).toEqual({ width: 300, height: 400, size: undefined })
  })

  it('counts at the hold, and cuts the slot canvas once a count is held', async () => {
    const p = harness({ counter: STUDIO })
    p.counts(reading(5))
    const results: LookResult[] = []
    for (let i = 0; i < 4; i++) results.push(await p.look(A))
    // Held on look 3; the counter runs then and COUNT_GAP_MS later agrees
    let r = results[3]
    for (let i = 0; i < 4 && !r.cut?.counted; i++) {
      r = await p.look(A, COUNT_GAP_MS)
      results.push(r)
    }
    expect(r.cut).toEqual({ corners: A, columns: 5, counted: true })
    expect(r.count).toBe(5)
    expect(r.frame).toMatchObject({
      mode: 'cropped',
      cutBy: 'finder',
      columns: 5,
      columnsBy: 'counted',
    })
    expect(p.encoded.at(-1)).toMatchObject(slotCanvasSize(5))
    // Every run on the held corners; its line as the page wrote it
    expect(p.counterRuns.every((q) => q === A)).toBe(true)
    const lines = results.flatMap((x) => x.log).filter((e) => e.kind === 'line')
    expect(lines.map((e) => e.kind === 'line' && e.line)).toContainEqual({
      ev: 'count',
      model: 'counter-test',
      ms: 0,
      count: 5,
      kind: 'studio',
      top: 5,
      topKind: 'studio',
      p: 0.9877,
      peaks: 5,
      held: 5,
      heldKind: 'studio',
    })
  })

  it('recounts a settled count only every RECOUNT_MS, as the count hold says', async () => {
    const p = harness({ counter: STUDIO })
    p.counts(reading(5))
    for (let i = 0; i < 4; i++) await p.look(A)
    // Two runs that agree, COUNT_GAP_MS apart: settled
    await p.look(A, COUNT_GAP_MS)
    const settled = await p.look(A, COUNT_GAP_MS)
    expect(settled.log.some((e) => e.kind === 'line' && e.line.held === 5)).toBe(true)
    const runs = p.counterRuns.length
    await p.look(A, COUNT_GAP_MS)
    expect(p.counterRuns.length).toBe(runs)
    await p.look(A, RECOUNT_MS)
    expect(p.counterRuns.length).toBe(runs + 1)
  })

  it('cuts a soroban on the virtual quad only when the reader says how', async () => {
    const row = { a: 0.1, b: 0.2 }
    const soroban = reading(7, { kind: 'soroban', topKind: 'soroban', row })
    const without = harness({ counter: STUDIO })
    without.counts(soroban)
    let r: LookResult | null = null
    for (let i = 0; i < 8; i++) r = await without.look(A, COUNT_GAP_MS)
    // No depth: a soroban count is not used
    expect(r?.cut).toEqual({ corners: A, columns: null, counted: false })

    const depth = { v0: 0.1, v1: 0.9 }
    const withDepth = harness({ counter: { ...STUDIO, depth } })
    withDepth.counts(soroban)
    for (let i = 0; i < 8; i++) r = await withDepth.look(A, COUNT_GAP_MS)
    const corners = virtualQuad(A, row, 7, depth)
    expect(r?.cut).toEqual({ corners, columns: 7, counted: true })
    expect(r?.frame).toMatchObject({ columns: 7, columnsBy: 'counted' })
  })

  it('keeps to one frame every FRAME_EVERY_MS', async () => {
    const p = harness()
    for (let i = 0; i < 4; i++) await p.look(A)
    expect((await p.look(A, FRAME_EVERY_MS + 20)).frame).not.toBeNull()
    expect((await p.look(A, 40)).frame).toBeNull()
    expect((await p.look(A, FRAME_EVERY_MS - 40)).frame).not.toBeNull()
    expect((await p.look(A, 200, 'none')).frame).toBeNull()
  })

  it('lets the hold go after HOLD_FOR_MS without support, and drops the count with it', async () => {
    const p = harness({ counter: STUDIO })
    p.counts(reading(5))
    for (let i = 0; i < 6; i++) await p.look(A, COUNT_GAP_MS)
    let r = await p.look(A, COUNT_GAP_MS)
    expect(r.count).toBe(5)
    // Nothing confident for longer than the hold lasts
    r = await p.look(null, HOLD_FOR_MS / 2)
    expect(r.held).toEqual(A)
    r = await p.look(null, HOLD_FOR_MS)
    expect(r.held).toBeNull()
    expect(r.cut).toBeNull()
    expect(r.count).toBeNull()
    expect(r.log).toContainEqual({ kind: 'line', line: { ev: 'finder-drop' } })
    expect(r.frame).toMatchObject({ mode: 'raw' })
  })

  it('ignores a count that finishes after the count was dropped', async () => {
    // The counter's one run, left running until finished by hand
    const run: { finish?: (r: CountedReading) => void } = {}
    let clock = 10_000
    let seen: Seen = A
    const pipeline = createPhonePipeline({
      loadFrameFinder: async () => FINDER,
      runFrameFinder: async () => ({ finder: FINDER, found: found(seen) }),
      loadColumnCounter: async () => STUDIO,
      runColumnCounter: () =>
        new Promise((resolve) => {
          run.finish = resolve
        }),
      encodeJpeg: () => 'jpeg',
      now: () => clock,
    })
    const look = async (at: Seen, ms: number) => {
      clock += ms
      seen = at
      const r = await pipeline.look(FRAME, 'any')
      await new Promise((resolve) => setTimeout(resolve, 0))
      return r
    }
    for (let i = 0; i < 5; i++) await look(A, 120)
    expect(run.finish).toBeDefined()
    await look(null, HOLD_FOR_MS + 1)
    await look(null, 1)
    run.finish?.(reading(5))
    await new Promise((resolve) => setTimeout(resolve, 0))
    const r = await look(null, 1)
    expect(r.count).toBeNull()
    expect(r.log.some((e) => e.kind === 'line' && e.line.ev === 'count')).toBe(false)
  })

  it('cuts with the real cut: the same picture the plain cut makes', async () => {
    const pictures: unknown[] = []
    const pipeline = createPhonePipeline({
      loadFrameFinder: async () => FINDER,
      runFrameFinder: async () => ({ finder: FINDER, found: found(A) }),
      loadColumnCounter: async () => null,
      runColumnCounter: async () => reading(null),
      encodeJpeg: (picture) => {
        pictures.push(picture)
        return 'jpeg'
      },
      now: (() => {
        let t = 0
        return () => (t += 200)
      })(),
    })
    for (let i = 0; i < 5; i++) {
      await pipeline.look(FRAME, 'any')
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    expect(pictures.at(-1)).toEqual(cutQuad({ ...FRAME, channels: 4 }, A))
  })
})
