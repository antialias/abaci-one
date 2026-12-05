/**
 * The phone's column counter and frame finder load again after a failure: a failed load is
 * remembered for RETRY_AFTER_FAILURE_MS (no request in between), and the next ask after that
 * loads. The model store, TensorFlow and the reader's depth are fakes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RETRY_AFTER_FAILURE_MS } from '../activeModel'
import { COUNTER_C1, COUNTER_H, COUNTER_W, counterOutputs } from '../columnCounter'
import { CANVAS_H, CANVAS_W, PATCH } from '../frameFinder'
import { createRetryingLoader } from '../retryingLoader'

const h = vi.hoisted(() => ({
  lookups: 0,
  loadGraphModel: vi.fn(),
}))

vi.mock('../activeModel', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../activeModel')>()
  return {
    ...actual,
    createActiveModelSource: (type: string) => ({
      lookup: async () => {
        h.lookups += 1
        return {
          kind: 'active',
          model: {
            id: `${type}-1`,
            activatedAt: '',
            modelUrl: `/m/${type}/model.json`,
            fileUrl: (file: string) => `/m/${type}/${file}`,
          },
        }
      },
      reset: () => {},
    }),
  }
})
vi.mock('../sorobanCut', () => ({ loadSorobanDepth: async () => ({ depth: null }) }))
vi.mock('../tensorflowWebgl', () => ({
  loadTensorFlowWebgl: async () => ({
    loadGraphModel: h.loadGraphModel,
    tensor: () => ({ dispose: () => {} }),
  }),
}))

function graph(shape: number[], outputs: number) {
  return {
    inputs: [{ shape }],
    predict: () => ({ data: async () => new Float32Array(outputs), dispose: () => {} }),
    dispose: () => {},
  }
}

let now: number

beforeEach(() => {
  vi.useFakeTimers()
  now = 1_000_000
  vi.setSystemTime(now)
  h.lookups = 0
  h.loadGraphModel.mockReset()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function later(ms: number) {
  now += ms
  vi.setSystemTime(now)
}

describe('createRetryingLoader', () => {
  it('remembers a failure for RETRY_AFTER_FAILURE_MS, then loads again, and keeps what loaded', async () => {
    const load = vi.fn<[], Promise<string | null>>()
    load.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('blip'))
    load.mockResolvedValue('model')
    const onError = vi.fn()
    const loader = createRetryingLoader(load, onError)

    expect(await loader.get()).toBeNull()
    later(RETRY_AFTER_FAILURE_MS - 1)
    expect(await loader.get()).toBeNull()
    expect(load).toHaveBeenCalledTimes(1)

    later(1)
    expect(await loader.get()).toBeNull() // threw: remembered too
    expect(onError).toHaveBeenCalledTimes(1)
    later(RETRY_AFTER_FAILURE_MS)
    expect(await loader.get()).toBe('model')
    later(RETRY_AFTER_FAILURE_MS * 10)
    expect(await loader.get()).toBe('model')
    expect(load).toHaveBeenCalledTimes(3)
  })

  it('shares one load between callers that ask while it runs', async () => {
    let finish: (v: string) => void = () => {}
    const load = vi.fn(() => new Promise<string | null>((resolve) => (finish = resolve)))
    const loader = createRetryingLoader(load, () => {})
    const a = loader.get()
    const b = loader.get()
    finish('model')
    expect(await a).toBe('model')
    expect(await b).toBe('model')
    expect(load).toHaveBeenCalledTimes(1)
  })
})

describe('the column counter', () => {
  it('fails once (a network blip), then loads on a later ask', async () => {
    const { loadColumnCounter, resetColumnCounterForTests } = await import('../columnCounterNets')
    resetColumnCounterForTests()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 404 })) // no counter.json: counter c1
    )
    h.loadGraphModel
      .mockRejectedValueOnce(new Error('network blip'))
      .mockResolvedValue(graph([1, COUNTER_H, COUNTER_W, 3], counterOutputs(COUNTER_C1)))

    expect(await loadColumnCounter()).toBeNull()
    later(RETRY_AFTER_FAILURE_MS / 2)
    expect(await loadColumnCounter()).toBeNull()
    expect(h.loadGraphModel).toHaveBeenCalledTimes(1) // not asked again within the window

    later(RETRY_AFTER_FAILURE_MS / 2)
    const counter = await loadColumnCounter()
    expect(counter?.id).toBe('column-counter-1')
    expect(h.loadGraphModel).toHaveBeenCalledTimes(2)
  })

  it('a counter this page cannot run is asked again later too (a new one may be published)', async () => {
    const { loadColumnCounter, resetColumnCounterForTests } = await import('../columnCounterNets')
    resetColumnCounterForTests()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 404 }))
    )
    h.loadGraphModel
      .mockResolvedValueOnce(graph([1, 10, 10, 3], 1))
      .mockResolvedValue(graph([1, COUNTER_H, COUNTER_W, 3], counterOutputs(COUNTER_C1)))
    expect(await loadColumnCounter()).toBeNull()
    later(RETRY_AFTER_FAILURE_MS)
    expect(await loadColumnCounter()).not.toBeNull()
  })
})

describe('the frame finder', () => {
  it('fails once (no finder.json reached), then loads on a later ask', async () => {
    const { loadFrameFinder, resetFrameFinderForTests } = await import('../frameFinderNets')
    resetFrameFinderForTests()
    const manifest = {
      version: 1,
      threshold: 0.5,
      find: { model: 'find.json', input: [CANVAS_H, CANVAS_W, 3] },
      refine: { model: 'refine.json', input: [PATCH, PATCH, 3] },
    }
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue(new Response(JSON.stringify(manifest)))
    vi.stubGlobal('fetch', fetchMock)
    h.loadGraphModel.mockResolvedValue(graph([1], 1))

    expect(await loadFrameFinder()).toBeNull()
    later(RETRY_AFTER_FAILURE_MS - 1)
    expect(await loadFrameFinder()).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    later(1)
    const finder = await loadFrameFinder()
    expect(finder).toMatchObject({ id: 'frame-finder-1', threshold: 0.5 })
  })
})
