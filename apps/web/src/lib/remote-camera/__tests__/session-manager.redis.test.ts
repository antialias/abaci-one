/**
 * @vitest-environment node
 *
 * The Redis path of the remote camera session manager: the key's TTL follows
 * the session's expiresAt (production runs on Redis).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const store = new Map<string, { value: string; ttl: number }>()
const redis = {
  get: vi.fn(async (key: string) => store.get(key)?.value ?? null),
  setex: vi.fn(async (key: string, ttl: number, value: string) => {
    store.set(key, { value, ttl })
    return 'OK'
  }),
  del: vi.fn(async (key: string) => (store.delete(key) ? 1 : 0)),
}

vi.mock('../../redis', () => ({ getRedisClient: () => redis }))

const {
  createRemoteCameraSession,
  getRemoteCameraSession,
  markPhoneConnected,
  markPhoneDisconnected,
  renewRemoteCameraSessionOnFrame,
  resetFrameRenewals,
} = await import('../session-manager')

const DAY_S = 24 * 60 * 60
const key = (id: string) => `remote-camera:session:${id}`

describe('remote camera sessions on Redis', () => {
  beforeEach(() => {
    store.clear()
    resetFrameRenewals()
    vi.clearAllMocks()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('creates and renews with a 24 h key TTL that matches expiresAt', async () => {
    const t0 = new Date('2026-12-05T10:00:00Z').getTime()
    vi.setSystemTime(t0)
    const session = await createRemoteCameraSession()
    expect(store.get(key(session.id))?.ttl).toBe(DAY_S)

    vi.setSystemTime(t0 + 3 * 60 * 60 * 1000)
    expect(await markPhoneConnected(session.id)).toBe(true)
    expect(store.get(key(session.id))?.ttl).toBe(DAY_S)
    const stored = await getRemoteCameraSession(session.id)
    expect(new Date(stored!.expiresAt).getTime()).toBe(t0 + 3 * 60 * 60 * 1000 + DAY_S * 1000)
  })

  it('a frame renews the key once a minute, not on every frame', async () => {
    const t0 = new Date('2026-12-05T10:00:00Z').getTime()
    vi.setSystemTime(t0)
    const session = await createRemoteCameraSession()
    redis.setex.mockClear()

    for (let i = 0; i < 50; i++) {
      vi.setSystemTime(t0 + i * 100) // 10 fps for 5 s
      await renewRemoteCameraSessionOnFrame(session.id)
    }
    expect(redis.setex).toHaveBeenCalledTimes(1)
  })

  it('a disconnect keeps the remaining TTL', async () => {
    const t0 = new Date('2026-12-05T10:00:00Z').getTime()
    vi.setSystemTime(t0)
    const session = await createRemoteCameraSession()

    vi.setSystemTime(t0 + 60 * 60 * 1000)
    await markPhoneDisconnected(session.id)
    expect(store.get(key(session.id))?.ttl).toBe(DAY_S - 60 * 60)
  })
})
