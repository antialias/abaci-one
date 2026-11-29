/**
 * The browser side of the model store: fetchActiveModel turns the /active
 * answer into model URLs, and both loaders treat "no active model" as the old
 * missing model: no model, one request, no retries.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchActiveModel } from '../activeModel'

function respond(status: number, body?: unknown) {
  return vi.fn(
    async (_url: RequestInfo | URL, _init?: RequestInit) =>
      new Response(body === undefined ? null : JSON.stringify(body), { status })
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('fetchActiveModel', () => {
  it('turns the active id into model URLs', async () => {
    const fetchMock = respond(200, { id: 'm1', activatedAt: '2026-11-29T00:00:00.000Z' })
    const active = await fetchActiveModel('boundary-detector', { fetch: fetchMock })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]).toEqual([
      '/api/vision/models/boundary-detector/active',
      { cache: 'no-store' },
    ])
    expect(active).toMatchObject({
      id: 'm1',
      activatedAt: '2026-11-29T00:00:00.000Z',
      modelUrl: '/api/vision/models/boundary-detector/m1/model.json',
    })
    expect(active?.fileUrl('preprocessing.json')).toBe(
      '/api/vision/models/boundary-detector/m1/preprocessing.json'
    )
  })

  it('prefixes a base URL', async () => {
    const fetchMock = respond(200, { id: 'm1', activatedAt: 'x' })
    const active = await fetchActiveModel('column-classifier', {
      baseUrl: 'http://localhost:3034',
      fetch: fetchMock,
    })
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://localhost:3034/api/vision/models/column-classifier/active'
    )
    expect(active?.modelUrl).toBe(
      'http://localhost:3034/api/vision/models/column-classifier/m1/model.json'
    )
  })

  it('is null on 404', async () => {
    expect(await fetchActiveModel('column-classifier', { fetch: respond(404, {}) })).toBeNull()
  })

  it('is null on an unusable answer or a failed request', async () => {
    expect(
      await fetchActiveModel('column-classifier', { fetch: respond(200, { id: '../x' }) })
    ).toBeNull()
    expect(
      await fetchActiveModel('column-classifier', {
        fetch: vi.fn(async () => new Response('not json', { status: 200 })),
      })
    ).toBeNull()
    expect(
      await fetchActiveModel('column-classifier', {
        fetch: vi.fn(async () => {
          throw new TypeError('offline')
        }),
      })
    ).toBeNull()
  })
})

describe.each([
  [
    'columnClassifier',
    () => import('../columnClassifier'),
    '[ColumnClassifier] Model not found at',
  ],
  [
    'boundaryDetector',
    () => import('../boundaryDetector'),
    '[BoundaryDetector] Model not found at',
  ],
])('%s with no active model', (_name, load, warning) => {
  it('loads nothing, warns once, and asks /active only once', async () => {
    vi.resetModules()
    const fetchMock = respond(404, { error: 'No active model' })
    vi.stubGlobal('fetch', fetchMock)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const mod = await load()

    expect(await mod.preloadModel()).toBe(false)
    expect(await mod.preloadModel()).toBe(false)
    expect(mod.isModelUnavailable()).toBe(true)
    expect(mod.isModelLoaded()).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/api\/vision\/models\/[a-z-]+\/active$/)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0][0]).toBe(warning)
  })
})
