/**
 * The look loop's pacing, wakes, failures and stop, with a fake client, a fake frame source, a
 * hand-turned clock and hand-played animation frames.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { createLookLoop, type FrameSource, type LookLoop, type LookRun } from '../lookLoop'
import type { RgbaPicture } from '../phoneCut'
import type { LookResult, SendWanted } from '../phonePipeline'

const picture: RgbaPicture = { width: 2, height: 2, data: new Uint8ClampedArray(16) }

function answer(nextInMs: number | null, look = 1): LookResult {
  return {
    look,
    held: null,
    cut: null,
    count: null,
    frame: null,
    finderOn: true,
    finderStarted: false,
    log: [],
    nextInMs,
  }
}

/** A client whose looks answer what the test says, in turn; with the hooks a real one calls */
function fakeClient(hooks: { onWake?: () => void; onFallback?: () => void } = {}) {
  const answers: (LookResult | Error)[] = []
  const sends: SendWanted[] = []
  let held: { resolve: (r: LookResult) => void; reject: (e: Error) => void } | null = null
  let holding = false
  return {
    answers,
    sends,
    /** Looks wait until `release` or `fail` */
    hold() {
      holding = true
    },
    release(result: LookResult) {
      holding = false
      held?.resolve(result)
      held = null
    },
    fail(error: Error) {
      holding = false
      held?.reject(error)
      held = null
    },
    wake: () => hooks.onWake?.(),
    fallBack: () => hooks.onFallback?.(),
    look(_pixels: RgbaPicture, send: SendWanted): Promise<LookResult> {
      sends.push(send)
      if (holding) {
        return new Promise((resolve, reject) => {
          held = { resolve, reject }
        })
      }
      const next = answers.shift() ?? answer(null)
      return next instanceof Error ? Promise.reject(next) : Promise.resolve(next)
    },
  }
}

let clock: number
let frames: Map<number, () => void>
let nextFrameId: number
let grabs: number
let source: FrameSource
let failed: unknown[]

/** Let every answered look run its callbacks (a macrotask: every promise chain has run) */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** Play one animation frame `ms` after the last, then let its look answer */
async function frame(ms = 16) {
  clock += ms
  const due = [...frames.values()]
  frames.clear()
  for (const cb of due) cb()
  await settle()
}

function makeLoop(client: ReturnType<typeof fakeClient>): LookLoop {
  return createLookLoop({
    client,
    onLookFailed: (error) => failed.push(error),
    now: () => clock,
    requestFrame: (cb) => {
      frames.set(nextFrameId, cb)
      return nextFrameId++
    },
    cancelFrame: (id) => frames.delete(id),
  })
}

function run(overrides: Partial<LookRun> = {}): LookRun & { applied: LookResult[] } {
  const applied: LookResult[] = []
  return {
    applied,
    source,
    send: () => 'any',
    apply: (result) => applied.push(result),
    ...overrides,
  }
}

describe('lookLoop', () => {
  beforeEach(() => {
    clock = 1000
    frames = new Map()
    nextFrameId = 1
    grabs = 0
    failed = []
    source = {
      grab: () => {
        grabs += 1
        return picture
      },
    }
  })

  it('looks at once, then grabs nothing until the due time, and grabs then', async () => {
    const client = fakeClient()
    client.answers.push(answer(100), answer(100))
    const r = run()
    makeLoop(client).start(r)
    await settle()
    expect(grabs).toBe(1)
    expect(r.applied).toHaveLength(1)
    // Due 100 ms after the answer: nothing on the frames before
    await frame(50)
    await frame(49)
    expect(grabs).toBe(1)
    await frame(1)
    expect(grabs).toBe(2)
    expect(client.sends).toEqual(['any', 'any'])
  })

  it('waits for a wake when the look says nothing is due, and grabs on the next frame after it', async () => {
    let loop: LookLoop | null = null
    const client = fakeClient({ onWake: () => loop?.wake() })
    client.answers.push(answer(null))
    loop = makeLoop(client)
    loop.start(run())
    await settle()
    for (let i = 0; i < 3; i++) await frame(10_000)
    expect(grabs).toBe(1)
    client.wake()
    await frame()
    expect(grabs).toBe(2)
  })

  it('grabs on the next frame after a worker falls back (the client wakes it)', async () => {
    let loop: LookLoop | null = null
    const client = fakeClient({ onFallback: () => loop?.wake() })
    loop = makeLoop(client)
    loop.start(run())
    await settle()
    await frame(10_000)
    expect(grabs).toBe(1)
    client.fallBack()
    await frame()
    expect(grabs).toBe(2)
  })

  it('grabs nothing while a look is out, and nothing while paused', async () => {
    const client = fakeClient()
    client.hold()
    let paused = false
    const r = run({ paused: () => paused })
    const loop = makeLoop(client)
    loop.start(r)
    loop.wake()
    for (let i = 0; i < 3; i++) await frame()
    expect(grabs).toBe(1)
    paused = true
    client.release(answer(0))
    await settle()
    for (let i = 0; i < 3; i++) await frame()
    expect(grabs).toBe(1)
    paused = false
    await frame()
    expect(grabs).toBe(2)
  })

  it('looks again on the next frame after a failed look, when nothing else was due', async () => {
    let loop: LookLoop | null = null
    const client = fakeClient({ onWake: () => loop?.wake() })
    // Nothing due until a wake; the woken look fails; the next answers
    client.answers.push(answer(null), new Error('lost'), answer(null))
    const r = run()
    loop = makeLoop(client)
    loop.start(r)
    await settle()
    client.wake()
    await frame()
    expect(failed).toEqual([expect.objectContaining({ message: 'lost' })])
    expect(grabs).toBe(2)
    await frame()
    expect(grabs).toBe(3)
    expect(r.applied).toHaveLength(2)
  })

  it('goes on after an answer fails to apply', async () => {
    const client = fakeClient()
    client.answers.push(answer(0), answer(0), answer(0))
    let applies = 0
    const r = run({
      apply: () => {
        applies += 1
        if (applies === 1) throw new Error('socket gone')
      },
    })
    makeLoop(client).start(r)
    await settle()
    expect(failed).toEqual([expect.objectContaining({ message: 'socket gone' })])
    await frame()
    await frame()
    expect(applies).toBe(3)
  })

  it('stops: no frame after, the look out only recorded, and its failure not reported', async () => {
    const client = fakeClient()
    client.hold()
    const recorded: LookResult[] = []
    const r = run({ record: (result) => recorded.push(result) })
    const loop = makeLoop(client)
    loop.start(r)
    loop.stop()
    expect(frames.size).toBe(0)
    client.release(answer(0))
    await settle()
    expect(recorded).toHaveLength(1)
    expect(r.applied).toHaveLength(0)
    await frame()
    expect(grabs).toBe(1)

    // A look out when its run stops, that fails as the pipeline closes, is no failure
    client.hold()
    loop.start(r)
    loop.stop()
    client.fail(new Error('closed'))
    await settle()
    await frame()
    expect(failed).toEqual([])
    expect(grabs).toBe(2)
  })

  it('a restart while a look is out starts when it answers, and the new run gets the next answer', async () => {
    const client = fakeClient()
    client.hold()
    const first = run()
    const second = run({ send: () => 'none' })
    const loop = makeLoop(client)
    loop.start(first)
    loop.restart(second)
    await frame()
    expect(grabs).toBe(1)
    client.release(answer(100))
    await settle()
    // The first run's answer is not applied; the second looks at once
    expect(first.applied).toHaveLength(0)
    expect(grabs).toBe(2)
    expect(second.applied).toHaveLength(1)
    expect(client.sends).toEqual(['any', 'none'])
  })

  it('tries again on the next frame when the source has no picture yet', async () => {
    const client = fakeClient()
    let ready = false
    const r = run({
      source: {
        grab: () => {
          grabs += 1
          return ready ? picture : null
        },
      },
    })
    makeLoop(client).start(r)
    await settle()
    expect(client.sends).toHaveLength(0)
    ready = true
    await frame()
    expect(client.sends).toHaveLength(1)
  })
})
