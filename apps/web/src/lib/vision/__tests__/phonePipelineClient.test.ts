// @vitest-environment node
/**
 * Where the camera page's look runs (phonePipelineClient.ts), with a fake worker: the worker once
 * it answers `ready`, else the page for the rest of the page; looks wait for that answer (no
 * timer) and the worker is never tried again.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LookResult, PhonePipeline } from '../phonePipeline'
import { createPhonePipelineClient, type PipelineChoice } from '../phonePipelineClient'
import type { LookMessage } from '../phonePipelineProtocol'

class FakeWorker {
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  onmessageerror: (() => void) | null = null
  posted: { message: LookMessage; transfer: Transferable[] }[] = []
  terminated = false
  postMessage(message: LookMessage, transfer: Transferable[]) {
    this.posted.push({ message, transfer })
  }
  terminate() {
    this.terminated = true
  }
  /** The worker says this */
  say(data: unknown) {
    this.onmessage?.({ data } as MessageEvent)
  }
  fail(message: string) {
    this.onerror?.({ message, preventDefault: () => {} } as unknown as ErrorEvent)
  }
}

const result = (look: number) => ({ look }) as LookResult
const pixels = () => ({ width: 2, height: 2, data: new Uint8ClampedArray(16) })
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

let workers: FakeWorker[]
let pageLooks: number
const createWorker = () => {
  const w = new FakeWorker()
  workers.push(w)
  return w as unknown as Worker
}
const createPagePipeline = (): PhonePipeline => ({
  look: async () => result(1000 + ++pageLooks),
})

beforeEach(() => {
  workers = []
  pageLooks = 0
  vi.stubGlobal('Worker', FakeWorker)
  vi.stubGlobal('OffscreenCanvas', class {})
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the phone pipeline client', () => {
  it('looks in the worker once it answers ready, moving the pixels there', async () => {
    const client = createPhonePipelineClient({ createWorker, createPagePipeline })
    const frame = pixels()
    const looking = client.look(frame, 'any')
    await flush()
    // Nothing goes before the worker answers
    expect(workers[0].posted).toHaveLength(0)
    workers[0].say({ type: 'ready' })
    await expect(client.chosen).resolves.toEqual({ pipeline: 'worker', reason: 'ready' })
    await flush()
    expect(workers[0].posted).toHaveLength(1)
    const { message, transfer } = workers[0].posted[0]
    expect(message).toMatchObject({ type: 'look', width: 2, height: 2, send: 'any' })
    expect(transfer).toEqual([frame.data.buffer])
    workers[0].say({ type: 'result', id: message.id, result: result(1) })
    await expect(looking).resolves.toEqual(result(1))
    expect(pageLooks).toBe(0)
  })

  it('looks in the page for good when the worker is unsupported', async () => {
    const client = createPhonePipelineClient({ createWorker, createPagePipeline })
    workers[0].say({ type: 'unsupported', reason: 'TensorFlow.js runs on cpu, not WebGL' })
    await expect(client.chosen).resolves.toEqual({
      pipeline: 'page',
      reason: 'TensorFlow.js runs on cpu, not WebGL',
    })
    expect(workers[0].terminated).toBe(true)
    await expect(client.look(pixels(), 'any')).resolves.toEqual(result(1001))
    // A late ready is not taken: the worker is never tried again
    workers[0].say({ type: 'ready' })
    await expect(client.look(pixels(), 'any')).resolves.toEqual(result(1002))
    expect(workers).toHaveLength(1)
    expect(workers[0].posted).toHaveLength(0)
  })

  it('falls back to the page when the worker errors after ready, and says so', async () => {
    const fallbacks: PipelineChoice[] = []
    const client = createPhonePipelineClient({
      createWorker,
      createPagePipeline,
      onFallback: (c) => fallbacks.push(c),
    })
    workers[0].say({ type: 'ready' })
    const looking = client.look(pixels(), 'cut')
    await flush()
    expect(workers[0].posted).toHaveLength(1)
    workers[0].fail('out of memory')
    // The look the worker was running fails; the page's loop goes on to the next frame
    await expect(looking).rejects.toThrow('out of memory')
    expect(fallbacks).toEqual([{ pipeline: 'page', reason: 'worker error: out of memory' }])
    expect(workers[0].terminated).toBe(true)
    await expect(client.look(pixels(), 'any')).resolves.toEqual(result(1001))
    expect(workers).toHaveLength(1)
    // The first choice stands as what the log started with
    await expect(client.chosen).resolves.toEqual({ pipeline: 'worker', reason: 'ready' })
  })

  it('falls back when the worker errors before answering (it did not load)', async () => {
    const fallbacks: PipelineChoice[] = []
    const client = createPhonePipelineClient({
      createWorker,
      createPagePipeline,
      onFallback: (c) => fallbacks.push(c),
    })
    const looking = client.look(pixels(), 'any')
    workers[0].fail('')
    await expect(client.chosen).resolves.toEqual({
      pipeline: 'page',
      reason: 'worker error: unknown',
    })
    await expect(looking).resolves.toEqual(result(1001))
    // Not a fallback from a chosen worker: the start line says it
    expect(fallbacks).toEqual([])
  })

  it('looks in the page when the worker cannot start, or the browser has no worker', async () => {
    const thrown = createPhonePipelineClient({
      createWorker: () => {
        throw new Error('blocked')
      },
      createPagePipeline,
    })
    await expect(thrown.chosen).resolves.toEqual({
      pipeline: 'page',
      reason: 'worker did not start: blocked',
    })

    vi.stubGlobal('OffscreenCanvas', undefined)
    const noOffscreen = createPhonePipelineClient({ createWorker, createPagePipeline })
    await expect(noOffscreen.chosen).resolves.toEqual({
      pipeline: 'page',
      reason: 'no OffscreenCanvas',
    })

    vi.stubGlobal('Worker', undefined)
    const noWorker = createPhonePipelineClient({ createWorker, createPagePipeline })
    await expect(noWorker.chosen).resolves.toEqual({ pipeline: 'page', reason: 'no Worker' })
    await expect(noWorker.look(pixels(), 'any')).resolves.toEqual(result(1001))
    expect(workers).toHaveLength(0)
  })

  it('fails one look the worker failed, and sends it the next', async () => {
    const client = createPhonePipelineClient({ createWorker, createPagePipeline })
    workers[0].say({ type: 'ready' })
    const first = client.look(pixels(), 'any')
    await flush()
    workers[0].say({ type: 'failed', id: workers[0].posted[0].message.id, error: 'bad frame' })
    await expect(first).rejects.toThrow('bad frame')
    const second = client.look(pixels(), 'any')
    await flush()
    expect(workers[0].posted).toHaveLength(2)
    workers[0].say({ type: 'result', id: workers[0].posted[1].message.id, result: result(2) })
    await expect(second).resolves.toEqual(result(2))
    expect(pageLooks).toBe(0)
  })

  it("passes a wake on, from the worker or from the page's pipeline", async () => {
    let wakes = 0
    const onWake = () => {
      wakes += 1
    }
    const client = createPhonePipelineClient({ createWorker, createPagePipeline, onWake })
    // Before ready, a wake means nothing
    workers[0].say({ type: 'wake' })
    expect(wakes).toBe(0)
    workers[0].say({ type: 'ready' })
    workers[0].say({ type: 'wake' })
    expect(wakes).toBe(1)

    let pageWake: (() => void) | undefined
    const inPage = createPhonePipelineClient({
      createWorker,
      onWake,
      createPagePipeline: (wake) => {
        pageWake = wake
        return createPagePipeline()
      },
    })
    workers[1].say({ type: 'unsupported', reason: 'no WebGL' })
    await inPage.look(pixels(), 'any')
    pageWake?.()
    expect(wakes).toBe(2)
  })

  it('lets a waiting look go when closed before the worker answers', async () => {
    const client = createPhonePipelineClient({ createWorker, createPagePipeline })
    const looking = client.look(pixels(), 'any')
    client.close()
    await expect(looking).rejects.toThrow('closed')
    expect(workers[0].terminated).toBe(true)
    await expect(client.look(pixels(), 'any')).rejects.toThrow('closed')
    expect(pageLooks).toBe(0)
  })
})
