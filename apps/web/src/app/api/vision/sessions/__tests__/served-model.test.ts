// @vitest-environment node
/**
 * The session routes around the served model, against a real (isolated)
 * database and a temp models folder. withAuth is a passthrough here;
 * route-policy.test.ts pins that only admins reach these routes.
 *
 * - DELETE never removes the served model's folder, whatever the row says.
 * - PUT activate puts right a pointer and a flag that disagree.
 * - GET lists which session the pointer serves.
 */
import { existsSync } from 'fs'
import { join } from 'path'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  process.env.DATABASE_URL = `file:${process.env.TMPDIR ?? '/tmp'}/vision-sessions-${process.pid}.db`
})
vi.unmock('@/db')
vi.mock('@/lib/auth/withAuth', () => ({
  withAuth: (handler: unknown) => handler,
}))

import { activateModel, readActiveModel } from '@/lib/vision/modelStore'
import {
  activeRows,
  insertSession,
  type StoreFixture,
  setUpStore,
} from '@/lib/vision/__tests__/visionStoreFixture'

type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Response
let store: StoreFixture
let one: { DELETE: Handler }
let activate: { PUT: Handler }
let list: { GET: Handler }

function call(handler: Handler, url: string, method: string, params: Record<string, string> = {}) {
  return handler(new NextRequest(`http://localhost${url}`, { method }), {
    params: Promise.resolve(params),
  })
}

beforeEach(async () => {
  store = await setUpStore()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  one = (await import('../[id]/route')) as unknown as { DELETE: Handler }
  activate = (await import('../[id]/activate/route')) as unknown as { PUT: Handler }
  list = (await import('../route')) as unknown as { GET: Handler }
})

afterEach(() => {
  store.cleanup()
})

describe('DELETE /api/vision/sessions/[id]', () => {
  it.each([
    ['its own path, flag off', 'column-classifier', 'column-classifier/served'],
    ['a trailing slash', 'column-classifier', 'column-classifier/served/'],
    ['a doubled slash', 'column-classifier', 'column-classifier//served'],
    ['a leading ./', 'column-classifier', './column-classifier/served'],
    ['a detour through ..', 'column-classifier', 'column-classifier/../column-classifier/served'],
    ['an absolute path', 'column-classifier', '/column-classifier/served'],
    ['a row of the other type', 'boundary-detector', 'column-classifier/served'],
  ] as const)('never removes the served folder (%s)', async (_label, modelType, modelPath) => {
    const dir = store.makeModel('column-classifier', 'served')
    await activateModel({ type: 'column-classifier', id: 'served' })
    const row = await insertSession({ modelType, modelPath })

    const res = await call(one.DELETE, `/api/vision/sessions/${row.id}`, 'DELETE', { id: row.id })

    expect([200, 409]).toContain(res.status)
    expect(existsSync(join(dir, 'model.json'))).toBe(true)
    expect((await readActiveModel('column-classifier'))?.id).toBe('served')
  })

  it('refuses the served session with 409, and removes an unserved one', async () => {
    const served = store.makeModel('column-classifier', 'served')
    const other = store.makeModel('column-classifier', 'other')
    await activateModel({ type: 'column-classifier', id: 'served' })
    const servedRow = await insertSession({
      modelType: 'column-classifier',
      modelPath: 'column-classifier/served',
    })
    const otherRow = await insertSession({
      modelType: 'column-classifier',
      modelPath: 'column-classifier/other',
    })

    const refused = await call(one.DELETE, '/x', 'DELETE', { id: servedRow.id })
    expect(refused.status).toBe(409)
    expect((await refused.json()).code).toBe('ACTIVE_MODEL')
    expect(existsSync(served)).toBe(true)

    const removed = await call(one.DELETE, '/x', 'DELETE', { id: otherRow.id })
    expect(removed.status).toBe(200)
    expect(existsSync(other)).toBe(false)
  })
})

describe('PUT /api/vision/sessions/[id]/activate', () => {
  it('puts the session back when a publish moved the pointer away (flag still on)', async () => {
    store.makeModel('column-classifier', 'mine')
    store.makeModel('column-classifier', 'published')
    const row = await insertSession({
      modelType: 'column-classifier',
      modelPath: 'column-classifier/mine',
      isActive: true,
    })
    await activateModel({ type: 'column-classifier', id: 'published' })

    const res = await call(activate.PUT, '/x', 'PUT', { id: row.id })
    expect(res.status).toBe(200)
    expect((await res.json()).message).toBe('Model activated successfully')
    expect((await readActiveModel('column-classifier'))?.id).toBe('mine')

    const again = await call(activate.PUT, '/x', 'PUT', { id: row.id })
    expect((await again.json()).message).toBe('Session is already active')
  })

  it('flags a session the pointer already serves but the database does not', async () => {
    store.makeModel('column-classifier', 'mine')
    await activateModel({ type: 'column-classifier', id: 'mine' })
    const row = await insertSession({
      modelType: 'column-classifier',
      modelPath: 'column-classifier/mine',
    })

    const res = await call(activate.PUT, '/x', 'PUT', { id: row.id })
    expect((await res.json()).message).toBe('Model activated successfully')
    expect(await activeRows()).toEqual(['column-classifier/mine'])
  })

  it('answers 404 MODEL_FILES_MISSING, naming what is missing, for an incomplete model', async () => {
    const row = await insertSession({
      modelType: 'column-classifier',
      modelPath: 'column-classifier/none',
    })
    const res = await call(activate.PUT, '/x', 'PUT', { id: row.id })
    expect(res.status).toBe(404)
    expect(await res.json()).toMatchObject({ code: 'MODEL_FILES_MISSING', missing: ['model.json'] })
  })
})

describe('GET /api/vision/sessions', () => {
  it('says which session the pointer serves', async () => {
    store.makeModel('column-classifier', 'a')
    store.makeModel('column-classifier', 'b')
    const a = await insertSession({
      modelType: 'column-classifier',
      modelPath: 'column-classifier/a',
      isActive: true,
    })
    const b = await insertSession({
      modelType: 'column-classifier',
      modelPath: 'column-classifier/b',
    })
    await activateModel({ type: 'column-classifier', id: 'b' })

    const res = await call(list.GET, '/api/vision/sessions?modelType=column-classifier', 'GET')
    const { sessions } = (await res.json()) as {
      sessions: Array<{ id: string; isActive: boolean; isServed: boolean }>
    }
    const byId = new Map(sessions.map((s) => [s.id, s]))
    expect(byId.get(a.id)).toMatchObject({ isActive: true, isServed: false })
    expect(byId.get(b.id)).toMatchObject({ isActive: false, isServed: true })
  })
})
