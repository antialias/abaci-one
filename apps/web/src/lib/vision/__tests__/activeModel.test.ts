/**
 * The browser side of the model store: lookupActiveModel turns the /active
 * answer into model URLs; the remembered source keeps "none" for the life of
 * the page but asks again after a failure, no sooner than 30 s later; both
 * loaders treat "none" as the old missing model (no model, one request).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createActiveModelSource, lookupActiveModel, RETRY_AFTER_FAILURE_MS } from '../activeModel'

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

describe('lookupActiveModel', () => {
  it('turns the active id into model URLs', async () => {
    const fetchMock = respond(200, { id: 'm1', activatedAt: '2026-11-29T00:00:00.000Z' })
    const lookup = await lookupActiveModel('boundary-detector', { fetch: fetchMock })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]).toEqual([
      '/api/vision/models/boundary-detector/active',
      { cache: 'no-store' },
    ])
    if (lookup.kind !== 'active') throw new Error(`expected active, got ${lookup.kind}`)
    expect(lookup.model).toMatchObject({
      id: 'm1',
      activatedAt: '2026-11-29T00:00:00.000Z',
      modelUrl: '/api/vision/models/boundary-detector/m1/model.json',
    })
    expect(lookup.model.fileUrl('preprocessing.json')).toBe(
      '/api/vision/models/boundary-detector/m1/preprocessing.json'
    )
  })

  it('prefixes a base URL', async () => {
    const fetchMock = respond(200, { id: 'm1', activatedAt: 'x' })
    const lookup = await lookupActiveModel('column-classifier', {
      baseUrl: 'http://localhost:3034',
      fetch: fetchMock,
    })
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://localhost:3034/api/vision/models/column-classifier/active'
    )
    expect(lookup.kind === 'active' && lookup.model.modelUrl).toBe(
      'http://localhost:3034/api/vision/models/column-classifier/m1/model.json'
    )
  })

  it('is none on 404', async () => {
    expect(await lookupActiveModel('column-classifier', { fetch: respond(404, {}) })).toEqual({
      kind: 'none',
    })
  })

  it('is unavailable on a 5xx, an unusable answer or a failed request', async () => {
    const unavailable = { kind: 'unavailable' }
    expect(await lookupActiveModel('column-classifier', { fetch: respond(503, {}) })).toEqual(
      unavailable
    )
    expect(
      await lookupActiveModel('column-classifier', { fetch: respond(200, { id: '../x' }) })
    ).toEqual(unavailable)
    expect(
      await lookupActiveModel('column-classifier', {
        fetch: vi.fn(async () => new Response('not json', { status: 200 })),
      })
    ).toEqual(unavailable)
    expect(
      await lookupActiveModel('column-classifier', {
        fetch: vi.fn(async () => {
          throw new TypeError('offline')
        }),
      })
    ).toEqual(unavailable)
  })
})

describe('createActiveModelSource', () => {
  it('remembers none for 30 s, then asks again (a model published mid-session is found)', async () => {
    let now = 2_000_000
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockImplementation(async () => new Response(JSON.stringify({ id: 'm1', activatedAt: 'x' })))
    const source = createActiveModelSource('column-classifier', {
      fetch: fetchMock,
      now: () => now,
    })
    expect((await source.lookup()).kind).toBe('none')
    now += RETRY_AFTER_FAILURE_MS - 1
    expect((await source.lookup()).kind).toBe('none')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    now += 1
    expect((await source.lookup()).kind).toBe('none')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    now += RETRY_AFTER_FAILURE_MS
    expect((await source.lookup()).kind).toBe('active')
    expect(fetchMock).toHaveBeenCalledTimes(3)
    // An active answer is not remembered: each lookup asks
    expect((await source.lookup()).kind).toBe('active')
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('after a failure asks again only once 30 s have passed', async () => {
    let now = 1_000_000
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 502 }))
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValue(new Response(JSON.stringify({ id: 'm1', activatedAt: 'x' })))
    const source = createActiveModelSource('column-classifier', {
      fetch: fetchMock,
      now: () => now,
    })
    expect((await source.lookup()).kind).toBe('unavailable')
    now += RETRY_AFTER_FAILURE_MS - 1
    expect((await source.lookup()).kind).toBe('unavailable')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    now += 1
    expect((await source.lookup()).kind).toBe('unavailable')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    now += RETRY_AFTER_FAILURE_MS
    expect((await source.lookup()).kind).toBe('active')
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('reset forgets none', async () => {
    const fetchMock = respond(404, {})
    const source = createActiveModelSource('column-classifier', { fetch: fetchMock })
    await source.lookup()
    source.reset()
    await source.lookup()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe.each([
  ['columnClassifier', () => import('../columnClassifier'), '[ColumnClassifier]'],
  ['boundaryDetector', () => import('../boundaryDetector'), '[BoundaryDetector]'],
])('%s', (_name, load, tag) => {
  async function fresh(fetchMock: typeof fetch) {
    vi.resetModules()
    vi.stubGlobal('fetch', fetchMock)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
    return { mod: await load(), warn }
  }

  it('with no active model: loads nothing, warns once, asks /active once', async () => {
    const fetchMock = respond(404, { error: 'No active model' })
    const { mod, warn } = await fresh(fetchMock)

    expect(await mod.preloadModel()).toBe(false)
    expect(await mod.preloadModel()).toBe(false)
    expect(mod.isModelUnavailable()).toBe(true)
    expect(mod.isModelLoaded()).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/api\/vision\/models\/[a-z-]+\/active$/)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0][0]).toBe(`${tag} Model not found at`)
  })

  it.runIf(tag === '[ColumnClassifier]')(
    'with no active model: asked again after 30 s, not for the life of the page',
    async () => {
      let now = 7_000_000
      vi.spyOn(Date, 'now').mockImplementation(() => now)
      const fetchMock = respond(404, { error: 'No active model' })
      const { mod } = await fresh(fetchMock)

      expect(await mod.preloadModel()).toBe(false)
      expect(mod.isModelUnavailable()).toBe(true)
      now += RETRY_AFTER_FAILURE_MS - 1
      expect(await mod.preloadModel()).toBe(false)
      expect(fetchMock).toHaveBeenCalledTimes(1)
      now += 1
      expect(mod.isModelUnavailable()).toBe(false)
      expect(await mod.preloadModel()).toBe(false)
      expect(fetchMock).toHaveBeenCalledTimes(2)
      expect(mod.isModelUnavailable()).toBe(true)
    }
  )

  it('after a failed lookup: not remembered, asked again after 30 s', async () => {
    let now = 5_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const fetchMock = respond(503, {})
    const { mod } = await fresh(fetchMock)

    expect(await mod.preloadModel()).toBe(false)
    expect(mod.isModelUnavailable()).toBe(false)
    expect(await mod.preloadModel()).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    now += RETRY_AFTER_FAILURE_MS
    expect(await mod.preloadModel()).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
