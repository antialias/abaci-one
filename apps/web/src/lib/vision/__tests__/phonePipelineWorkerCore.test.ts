// @vitest-environment node
/**
 * The worker's start (phonePipelineWorkerCore.ts) with a fake TensorFlow.js: `ready` only when a
 * tiny sum on WebGL reads back right, `unsupported` with the reason otherwise; then it answers
 * looks and passes the pipeline's wakes on.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LookResult, PhonePipeline } from '../phonePipeline'
import { encodeLook, type WorkerMessage } from '../phonePipelineProtocol'
import {
  startPhonePipelineWorker,
  type TensorFlowProbe,
  type WorkerScope,
} from '../phonePipelineWorkerCore'

/** A TensorFlow.js that computes (or gets wrong, or fails at) 1, 2, 3 times 2 plus 1 */
function fakeTf(opts: { backend?: string; out?: number[]; fail?: string } = {}) {
  const disposed: string[] = []
  const tensor = (name: string, values: number[]) => ({
    values,
    data: async () => {
      if (opts.fail) throw new Error(opts.fail)
      return Float32Array.from(opts.out ?? values)
    },
    dispose: () => disposed.push(name),
  })
  type T = ReturnType<typeof tensor>
  const tf = {
    getBackend: () => opts.backend ?? 'webgl',
    tensor1d: (values: number[]) => tensor('x', values),
    tidy: (fn: () => T) => fn(),
    mul: (a: T, b: number) =>
      tensor(
        'mul',
        a.values.map((v) => v * b)
      ),
    add: (a: T, b: number) =>
      tensor(
        'y',
        a.values.map((v) => v + b)
      ),
  }
  return { tf: tf as unknown as TensorFlowProbe, disposed }
}

class OkCanvas {
  getContext() {
    return {}
  }
  convertToBlob() {}
}

function scope() {
  const posted: WorkerMessage[] = []
  const s: WorkerScope = {
    postMessage: (m) => posted.push(m),
    onmessage: null,
  }
  return { scope: s, posted }
}

const pipeline = (wakes: { wake?: () => void }): ((wake: () => void) => PhonePipeline) => {
  return (wake) => {
    wakes.wake = wake
    return { look: async () => ({ look: 1 }) as LookResult }
  }
}

beforeEach(() => {
  vi.stubGlobal('OffscreenCanvas', OkCanvas)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the worker start', () => {
  it('is ready when WebGL computes the sum right, then answers looks and wakes', async () => {
    const { scope: s, posted } = scope()
    const { tf, disposed } = fakeTf()
    const wakes: { wake?: () => void } = {}
    const started = await startPhonePipelineWorker(s, {
      loadTensorFlow: async () => tf,
      createPipeline: pipeline(wakes),
    })
    expect(started).not.toBeNull()
    expect(posted).toEqual([{ type: 'ready' }])
    expect(disposed.sort()).toEqual(['x', 'y'])
    const pixels = { width: 1, height: 1, data: new Uint8ClampedArray(4) }
    s.onmessage?.({ data: encodeLook(4, pixels, 'any').message } as MessageEvent)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(posted.at(-1)).toEqual({ type: 'result', id: 4, result: { look: 1 } })
    wakes.wake?.()
    expect(posted.at(-1)).toEqual({ type: 'wake' })
  })

  it.each([
    [{ out: [0, 0, 0] }, 'WebGL computed 0,0,0 for 3,5,7'],
    [{ fail: 'context lost' }, 'WebGL check failed: context lost'],
    [{ backend: 'cpu' }, 'TensorFlow.js runs on cpu, not WebGL'],
  ])('is unsupported when WebGL does not compute (%o)', async (opts, reason) => {
    const { scope: s, posted } = scope()
    const { tf, disposed } = fakeTf(opts)
    const created = vi.fn()
    const started = await startPhonePipelineWorker(s, {
      loadTensorFlow: async () => tf,
      createPipeline: created,
    })
    expect(started).toBeNull()
    expect(posted).toEqual([{ type: 'unsupported', reason }])
    expect(created).not.toHaveBeenCalled()
    if (!('backend' in opts)) expect(disposed).toContain('x')
  })

  it('is unsupported when TensorFlow.js does not load, or there is no OffscreenCanvas', async () => {
    const a = scope()
    await startPhonePipelineWorker(a.scope, {
      loadTensorFlow: async () => {
        throw new Error('no WebGL')
      },
      createPipeline: vi.fn(),
    })
    expect(a.posted).toEqual([{ type: 'unsupported', reason: 'TensorFlow.js WebGL: no WebGL' }])

    vi.stubGlobal('OffscreenCanvas', undefined)
    const b = scope()
    const load = vi.fn()
    await startPhonePipelineWorker(b.scope, { loadTensorFlow: load, createPipeline: vi.fn() })
    expect(b.posted).toEqual([{ type: 'unsupported', reason: 'no OffscreenCanvas in a worker' }])
    expect(load).not.toHaveBeenCalled()
  })

  it('answers unsupported when making an OffscreenCanvas throws', async () => {
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        constructor() {
          throw new Error('not in this worker')
        }
      }
    )
    const { scope: s, posted } = scope()
    const load = vi.fn()
    const started = await startPhonePipelineWorker(s, {
      loadTensorFlow: load,
      createPipeline: vi.fn(),
    })
    expect(started).toBeNull()
    expect(posted).toEqual([
      { type: 'unsupported', reason: 'OffscreenCanvas failed in a worker: not in this worker' },
    ])
    expect(load).not.toHaveBeenCalled()
  })

  it('answers unsupported when making the probe tensor throws', async () => {
    const { scope: s, posted } = scope()
    const { tf } = fakeTf()
    const throwing = {
      ...tf,
      tensor1d: () => {
        throw new Error('no texture')
      },
    } as unknown as TensorFlowProbe
    const started = await startPhonePipelineWorker(s, {
      loadTensorFlow: async () => throwing,
      createPipeline: vi.fn(),
    })
    expect(started).toBeNull()
    expect(posted).toEqual([{ type: 'unsupported', reason: 'WebGL check failed: no texture' }])
  })

  it('answers unsupported when making the pipeline throws', async () => {
    const { scope: s, posted } = scope()
    const { tf } = fakeTf()
    const started = await startPhonePipelineWorker(s, {
      loadTensorFlow: async () => tf,
      createPipeline: () => {
        throw new Error('no encoder')
      },
    })
    expect(started).toBeNull()
    expect(posted).toEqual([
      { type: 'unsupported', reason: 'the worker did not start: no encoder' },
    ])
  })
})
