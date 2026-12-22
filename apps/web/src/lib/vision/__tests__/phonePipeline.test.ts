// @vitest-environment node
/**
 * The phone's look (phonePipeline.ts) with scripted finder and counter runs: it makes the
 * decisions the camera page made before it was moved out (the holds' own steps, replayed beside
 * it, are the reference), and cuts, encodes and paces the frames as the page and hook did.
 */
import { describe, expect, it, vi } from 'vitest'
import type { QuadCorners } from '@/types/vision'
import type { CountedReading } from '../columnCounter'
import { COUNT_GAP_MS, RECOUNT_MS } from '../columnCountHold'
import type { LoadedColumnCounter } from '../columnCounterNets'
import type { FoundFrame } from '../frameFinder'
import { RETRY_AFTER_FAILURE_MS } from '../activeModel'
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
import { quadWidthMm, slotCanvasSize, slotCentreMm } from '../slotCut'
import { virtualQuad } from '../sorobanCut'

// These tests draw real cuts, look after look. Here each takes well under a second; CI's
// coverage run instruments the cut's pixel loops and has taken over 5 s for one of them (the
// default limit), failing main's deploy for a test that was only slow. Its own limit here.
vi.setConfig({ testTimeout: 15_000 })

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
      row: null,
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

  it('cuts a Studio abacus on its rods when they are off the standard layout', async () => {
    // Five rods 15 % further apart than the standard frame's, about the middle
    const step = (13 * 1.15) / quadWidthMm(5)
    const row = { a: 0.5 - 2 * step, b: step }
    const p = harness({ counter: STUDIO })
    p.counts(reading(5, { row }))
    let r: LookResult | null = null
    for (let i = 0; i < 8; i++) r = await p.look(A, COUNT_GAP_MS)
    expect(r?.cut).toEqual({
      corners: virtualQuad(A, row, 5, { v0: 0, v1: 1 }),
      columns: 5,
      counted: true,
    })
    // The frame it holds stays the one the finder found
    expect(r?.held).toEqual(A)
  })

  it('cuts a standard frame plainly again as soon as a poor quad is corrected', async () => {
    // Thirteen standard rods, counted on a quad whose left edge is 1.9 % of its width too far out
    const n = 13
    const w = A.topRight.x - A.topLeft.x
    const poor: QuadCorners = {
      ...A,
      topLeft: { ...A.topLeft, x: A.topLeft.x - 0.019 * w },
      bottomLeft: { ...A.bottomLeft, x: A.bottomLeft.x - 0.019 * w },
    }
    const share = (k: number) => (slotCentreMm(k) / quadWidthMm(n) + 0.019) / 1.019
    const row = { a: share(0), b: share(1) - share(0) }
    const p = harness({ counter: STUDIO })
    p.counts(reading(n, { row }))
    let r: LookResult | null = null
    for (let i = 0; i < 8; i++) r = await p.look(poor, COUNT_GAP_MS)
    expect(r?.cut?.columns).toBe(n)
    // On the poor quad the rods are off the layout: the cut follows them
    expect(r?.cut?.corners).toEqual(virtualQuad(poor, row, n, { v0: 0, v1: 1 }))
    const runs = p.counterRuns.length
    // The finder corrects itself; no recount is due yet
    for (let i = 0; i < 3; i++) r = await p.look(A, 120)
    expect(p.counterRuns.length).toBe(runs)
    expect(r?.held).toEqual(A)
    expect(r?.cut).toEqual({ corners: A, columns: n, counted: true })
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

/**
 * A finder whose runs finish when the test says, on a clock the test moves: the old page loop
 * (69d565056) stamped a run's result with the clock when it arrived, kept looking at every frame
 * while a run was out (expiring the hold and sending frames on each), and started no run then.
 */
function slowFinder(counter: LoadedColumnCounter | null = null) {
  let clock = 10_000
  const runs: { at: number; finish: (seen: Seen) => void }[] = []
  const wakes: number[] = []
  const pipeline = createPhonePipeline({
    wake: () => wakes.push(clock),
    loadFrameFinder: async () => FINDER,
    runFrameFinder: () =>
      new Promise((resolve) => {
        runs.push({ at: clock, finish: (seen) => resolve({ finder: FINDER, found: found(seen) }) })
      }),
    loadColumnCounter: async () => counter,
    runColumnCounter: async () => reading(null),
    encodeJpeg: () => 'jpeg',
    now: () => clock,
  })
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
  const log: PipelineLogEntry[] = []
  return {
    runs,
    log,
    wakes,
    clock: () => clock,
    advance(ms: number) {
      clock += ms
    },
    async look(send: SendWanted = 'any') {
      const r = await pipeline.look(FRAME, send)
      log.push(...r.log)
      await tick()
      return r
    },
    /** The run out now finishes, seeing `seen` */
    async finish(seen: Seen) {
      const run = runs.at(-1)
      if (!run) throw new Error('no run out')
      run.finish(seen)
      await tick()
    },
    finderRuns: () => log.flatMap((e) => (e.kind === 'finder' ? [e.run] : [])),
  }
}

describe('the phone pipeline while a finder run is out', () => {
  it("stamps a run's result when it arrives, not when its frame was taken", async () => {
    const p = slowFinder()
    await p.look() // loads the finder
    let reference: HoldState = NO_HOLD
    const arrive = (seen: Seen) => {
      reference = stepHold(
        reference,
        { corners: found(seen).corners, here: found(seen).here, t: p.clock() },
        FINDER.threshold
      ).state
    }
    for (let i = 0; i < 2; i++) {
      expect((await p.look()).finderStarted).toBe(true)
      p.advance(500)
      await p.finish(A)
      arrive(A)
    }
    const taken = p.runs.length
    // A run out for 2.9 s, on a frame taken at its start
    const third = await p.look()
    expect(third.held).toEqual(A)
    expect(third.finderStarted).toBe(true)
    const startedAt = p.clock()
    p.advance(2900)
    await p.finish(A)
    arrive(A)
    expect(p.runs).toHaveLength(taken + 1)
    // 4.9 s after the frame was taken, 2 s after its result arrived: still held
    p.advance(2000)
    const r = await p.look()
    // The run's line comes with this look
    const run = p.finderRuns().at(-1)
    expect(run?.look).toBe(third.look)
    expect(run?.step.state).toEqual(reference)
    expect(run?.ms).toBe(2900)
    expect(p.clock() - startedAt).toBeGreaterThan(HOLD_FOR_MS)
    expect(r.held).toEqual(A)
    expect(p.log.some((e) => e.kind === 'line' && e.line.ev === 'finder-drop')).toBe(false)
  })

  it('looks on while a run is out: no new run, frames still go, the hold expires on time', async () => {
    const p = slowFinder()
    await p.look()
    for (let i = 0; i < 2; i++) {
      await p.look()
      p.advance(100)
      await p.finish(A)
    }
    const supportedAt = p.clock()
    // This run never comes back while the test looks
    expect((await p.look()).finderStarted).toBe(true)
    const runs = p.runs.length
    const looks: LookResult[] = []
    while (p.clock() - supportedAt <= HOLD_FOR_MS + 200) {
      p.advance(120)
      looks.push(await p.look())
    }
    expect(p.runs).toHaveLength(runs)
    expect(looks.every((l) => !l.finderStarted && l.finderOn)).toBe(true)
    // Every look 120 ms apart sends a frame: cut while held, the whole desk once dropped
    expect(looks.every((l) => l.frame !== null)).toBe(true)
    const dropAt = looks.findIndex((l) => l.held === null)
    expect(dropAt).toBeGreaterThan(0)
    // Dropped at the first look more than HOLD_FOR_MS after the last support, run or no run
    const t0 = supportedAt + 120 * (dropAt + 1)
    expect(t0 - supportedAt).toBeGreaterThan(HOLD_FOR_MS)
    expect(t0 - 120 - supportedAt).toBeLessThanOrEqual(HOLD_FOR_MS)
    expect(looks[dropAt - 1].frame?.mode).toBe('cropped')
    expect(looks[dropAt].frame?.mode).toBe('raw')
    expect(looks[dropAt].log).toContainEqual({ kind: 'line', line: { ev: 'finder-drop' } })
    // The late result steps from the dropped hold, at the time it arrives
    p.advance(50)
    await p.finish(A)
    const arrivedAt = p.clock()
    // The next look carries its line, and starts the next run
    p.advance(30)
    expect((await p.look()).finderStarted).toBe(true)
    const last = p.finderRuns().at(-1)
    expect(last?.look).toBe(looks[0].look - 1)
    expect(last?.step).toEqual(
      stepHold(NO_HOLD, { corners: A, here: 0.99, t: arrivedAt }, FINDER.threshold)
    )
  })
})

describe('when the next look needs a frame', () => {
  it('not while the finder is out and nothing is due; at the frame, the hold, or a wake', async () => {
    const p = slowFinder()
    // The finder is loading: only its wake will do
    expect((await p.look('cut')).nextInMs).toBeNull()
    // Loaded: a wake, and the free finder wants the next frame
    expect(p.wakes).toHaveLength(1)
    const first = await p.look('cut')
    expect(first.finderStarted).toBe(true)
    // The run is out, nothing held, the hook sends the desk: only a wake will do
    expect(first.nextInMs).toBeNull()
    p.advance(40)
    expect((await p.look('cut')).nextInMs).toBeNull()
    const wakes = p.wakes.length
    await p.finish(A)
    expect(p.wakes).toHaveLength(wakes + 1)
    expect((await p.look('any')).finderStarted).toBe(true)
    p.advance(100)
    await p.finish(A)
    const taking = await p.look('any')
    expect(taking.held).toEqual(A)
    const supportedAt = p.clock()
    // Held, its run out, a frame just sent: the next frame is due in 100 ms
    expect(taking.frame).not.toBeNull()
    expect(taking.nextInMs).toBe(FRAME_EVERY_MS)
    p.advance(30)
    expect((await p.look('any')).nextInMs).toBe(FRAME_EVERY_MS - 30)
    // Not sending: the hold's end (the counter is missing, asked again in 30 s)
    p.advance(10)
    expect((await p.look('none')).nextInMs).toBe(supportedAt + HOLD_FOR_MS + 1 - p.clock())
    // And that look drops it, as the hold says
    p.advance(supportedAt + HOLD_FOR_MS + 1 - p.clock())
    const dropped = await p.look('none')
    expect(dropped.held).toBeNull()
    expect(dropped.log).toContainEqual({ kind: 'line', line: { ev: 'finder-drop' } })
  })

  it('when a count is due, at the count gap', async () => {
    const p = slowFinder(STUDIO)
    await p.look('none')
    for (let i = 0; i < 2; i++) {
      await p.look('none')
      p.advance(100)
      await p.finish(A)
    }
    // Held: this look asks for the counter, and starts a finder run that stays out
    expect((await p.look('none')).held).toEqual(A)
    p.advance(10)
    // Loaded: this look runs it; while it runs, only the hold's end is due
    const counting = await p.look('none')
    expect(counting.nextInMs).toBe(HOLD_FOR_MS + 1 - 10)
    // It was not sure (no count): the next run is COUNT_GAP_MS after this one started
    const ranAt = p.clock()
    p.advance(50)
    expect((await p.look('none')).nextInMs).toBe(ranAt + COUNT_GAP_MS - p.clock())
  })
})

/** Loaders that give nothing until told, counting their asks */
function failingLoads() {
  let clock = 10_000
  const asks = { finder: 0, counter: 0 }
  const counterAskedAt: number[] = []
  const serve = { finder: false, counter: false }
  const wakes: number[] = []
  const pipeline = createPhonePipeline({
    loadFrameFinder: async () => {
      asks.finder += 1
      return serve.finder ? FINDER : null
    },
    runFrameFinder: async () => ({ finder: FINDER, found: found(A) }),
    loadColumnCounter: async () => {
      asks.counter += 1
      counterAskedAt.push(clock)
      return serve.counter ? STUDIO : null
    },
    runColumnCounter: async () => reading(5),
    encodeJpeg: () => 'jpeg',
    now: () => clock,
    wake: () => wakes.push(clock),
  })
  return {
    asks,
    counterAskedAt,
    serve,
    wakes,
    clock: () => clock,
    async look(ms: number, send: SendWanted = 'cut') {
      clock += ms
      const r = await pipeline.look(FRAME, send)
      await new Promise((resolve) => setTimeout(resolve, 0))
      return r
    },
  }
}

describe('a model that fails to load', () => {
  it('wakes, says when it is asked again, and is asked again then (not before)', async () => {
    const p = failingLoads()
    const first = await p.look(0)
    expect(p.asks.finder).toBe(1)
    // The load ended with nothing: still a wake, so the next look learns its retry time
    expect(p.wakes).toHaveLength(1)
    const failedAt = p.clock()
    const next = await p.look(16)
    expect(first.nextInMs).toBeNull()
    expect(next.nextInMs).toBe(failedAt + RETRY_AFTER_FAILURE_MS - p.clock())
    // Looks before the retry is due do not ask
    await p.look(1000)
    expect(p.asks.finder).toBe(1)
    p.serve.finder = true
    const due = failedAt + RETRY_AFTER_FAILURE_MS - p.clock()
    const asked = await p.look(due)
    expect(p.asks.finder).toBe(2)
    expect(p.wakes).toHaveLength(2)
    expect(asked.finderOn).toBe(false)
    // Loaded: the next look runs it
    expect((await p.look(16)).finderStarted).toBe(true)
  })

  it('the counter the same, while held', async () => {
    const p = failingLoads()
    p.serve.finder = true
    await p.look(0)
    // Looks a second apart keep the hold alive (it lasts HOLD_FOR_MS), past the counter's
    // retry; 100 ms apart in the second either side of the retry, to see when it is asked.
    // Few looks, and no pictures sent ('none': the hold and the counter still run, the cut is
    // not drawn), keep the test well inside its time limit on CI's coverage run, where drawing
    // a cut is many times slower than here.
    // Until 2 s past the retry (or 20 s with no first ask, which fails below)
    const end = () =>
      p.counterAskedAt.length > 0 ? p.counterAskedAt[0] + RETRY_AFTER_FAILURE_MS + 2000 : 20_000
    while (p.clock() < end()) {
      const first = p.counterAskedAt[0]
      const nearRetry =
        first !== undefined && Math.abs(p.clock() - (first + RETRY_AFTER_FAILURE_MS)) <= 1000
      const r = await p.look(nearRetry ? 100 : 1000, 'none')
      if (p.asks.counter === 1) p.serve.counter = true
      if (p.counterAskedAt.length > 0) expect(r.held).toEqual(A)
    }
    // Asked once when first held, then once its retry was due: not on the frames between
    expect(p.counterAskedAt).toHaveLength(2)
    const [first, second] = p.counterAskedAt
    expect(second - first).toBeGreaterThanOrEqual(RETRY_AFTER_FAILURE_MS)
    expect(second - first).toBeLessThan(RETRY_AFTER_FAILURE_MS + 100)
    // Each load ended in a wake
    expect(p.wakes.length).toBeGreaterThanOrEqual(3)
  })

  it('a load that throws waits for its retry too, and wakes', async () => {
    let asks = 0
    const wakes: number[] = []
    let clock = 0
    const pipeline = createPhonePipeline({
      loadFrameFinder: async () => {
        asks += 1
        throw new Error('blip')
      },
      runFrameFinder: async () => null,
      loadColumnCounter: async () => null,
      runColumnCounter: async () => reading(null),
      encodeJpeg: () => 'jpeg',
      now: () => clock,
      wake: () => wakes.push(clock),
    })
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    await pipeline.look(FRAME, 'cut')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(wakes).toHaveLength(1)
    clock += 16
    const r = await pipeline.look(FRAME, 'cut')
    expect(asks).toBe(1)
    expect(r.nextInMs).toBe(RETRY_AFTER_FAILURE_MS - 16)
    error.mockRestore()
  })
})
