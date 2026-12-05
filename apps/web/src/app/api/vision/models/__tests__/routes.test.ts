// @vitest-environment node
/**
 * The two public model routes: which model is served, and its files.
 * withAuth is a passthrough here; route-policy.test.ts pins that guests reach
 * these paths through the real enforcer.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { NextRequest } from 'next/server'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/withAuth', () => ({
  withAuth: (handler: unknown) => handler,
}))

type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Response
let root: string
let models: string
let active: { GET: Handler }
let file: { GET: Handler }

const WEIGHTS = Buffer.from([0, 1, 2, 250, 255])
const MODEL_JSON = '{"format":"graph-model","weightsManifest":[{"paths":["group1-shard1of1.bin"]}]}'

function get(route: { GET: Handler }, params: Record<string, string>) {
  const req = new NextRequest('http://localhost/api/vision/models/x')
  return route.GET(req, { params: Promise.resolve(params) })
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'model-routes-'))
  models = join(root, 'app', 'data', 'vision-training', 'models')
  const dir = join(models, 'column-classifier', 'm1')
  mkdirSync(join(dir, 'heldout'), { recursive: true })
  writeFileSync(join(dir, 'model.json'), MODEL_JSON)
  writeFileSync(join(dir, 'group1-shard1of1.bin'), WEIGHTS)
  writeFileSync(join(dir, 'column-classifier.keras'), 'keras')
  writeFileSync(join(dir, 'heldout', 'split.json'), '{"test":["p1_s1_x.png"]}')
  vi.spyOn(process, 'cwd').mockReturnValue(join(root, 'app'))
  active = (await import('../[type]/active/route')) as unknown as { GET: Handler }
  file = (await import('../[type]/[id]/[file]/route')) as unknown as { GET: Handler }
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

describe('GET /api/vision/models/[type]/active', () => {
  it('404s, uncached, when no model is active', async () => {
    const res = await get(active, { type: 'column-classifier' })
    expect(res.status).toBe(404)
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it('answers { id, activatedAt }, uncached, once activated', async () => {
    const { activateModel } = await import('@/lib/vision/modelStore')
    const pointer = await activateModel({ type: 'column-classifier', id: 'm1' })
    const res = await get(active, { type: 'column-classifier' })
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({ id: 'm1', activatedAt: pointer.activatedAt })
  })

  it('503s, uncached, when the store cannot be read (not 404: devices ask again)', async () => {
    const { activateModel } = await import('@/lib/vision/modelStore')
    await activateModel({ type: 'column-classifier', id: 'm1' })
    const { promises } = await import('fs')
    vi.spyOn(promises, 'readFile').mockRejectedValueOnce(
      Object.assign(new Error('EIO'), { code: 'EIO' })
    )
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await get(active, { type: 'column-classifier' })
    expect(res.status).toBe(503)
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it('404s for an unknown type', async () => {
    const res = await get(active, { type: 'abacus-column-classifier' })
    expect(res.status).toBe(404)
  })

  it('serves a frame finder by its finder.json and the two networks it names', async () => {
    const dir = join(models, 'frame-finder', 'f1')
    mkdirSync(dir, { recursive: true })
    const finder = {
      version: 1,
      threshold: 0.57,
      find: { model: 'find-model.json', input: [320, 192, 3] },
      refine: { model: 'refine-model.json', input: [64, 64, 3] },
    }
    writeFileSync(join(dir, 'finder.json'), JSON.stringify(finder))
    for (const net of ['find', 'refine']) {
      writeFileSync(join(dir, `${net}-model.json`), MODEL_JSON.replace('group1-shard1of1', net))
      writeFileSync(join(dir, `${net}.bin`), WEIGHTS)
    }
    const { activateModel } = await import('@/lib/vision/modelStore')
    await activateModel({ type: 'frame-finder', id: 'f1' })
    expect(await (await get(active, { type: 'frame-finder' })).json()).toMatchObject({ id: 'f1' })
    const res = await get(file, { type: 'frame-finder', id: 'f1', file: 'finder.json' })
    expect(await res.json()).toEqual(finder)
    expect((await get(file, { type: 'frame-finder', id: 'f1', file: 'refine.bin' })).status).toBe(
      200
    )
  })
})

describe('GET /api/vision/models/[type]/[id]/[file]', () => {
  it('serves model.json as JSON, cached forever', async () => {
    const res = await get(file, { type: 'column-classifier', id: 'm1', file: 'model.json' })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8')
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(res.headers.get('content-length')).toBe(String(MODEL_JSON.length))
    expect(await res.text()).toBe(MODEL_JSON)
  })

  it('serves a weight shard as bytes', async () => {
    const res = await get(file, {
      type: 'column-classifier',
      id: 'm1',
      file: 'group1-shard1of1.bin',
    })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/octet-stream')
    expect(Buffer.from(await res.arrayBuffer())).toEqual(WEIGHTS)
  })

  it.each([
    ['heldout split', { type: 'column-classifier', id: 'm1', file: 'heldout/split.json' }],
    ['split by name', { type: 'column-classifier', id: 'm1', file: 'split.json' }],
    ['heldout as id', { type: 'column-classifier', id: 'm1/heldout', file: 'split.json' }],
    ['traversal', { type: 'column-classifier', id: '..', file: 'active.json' }],
    ['encoded traversal', { type: 'column-classifier', id: 'm1', file: '..%2Factive.json' }],
    ['keras file', { type: 'column-classifier', id: 'm1', file: 'column-classifier.keras' }],
    ['unknown type', { type: 'nope', id: 'm1', file: 'model.json' }],
    ['unknown id', { type: 'column-classifier', id: 'm2', file: 'model.json' }],
  ])('404s, uncached, for %s', async (_label, params) => {
    const res = await get(file, params)
    expect(res.status).toBe(404)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.text()).not.toContain('p1_s1')
  })
})
