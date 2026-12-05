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
  /** The compare-and-set script: write only if the key still holds what was read */
  eval: vi.fn(
    async (
      _script: string,
      _keys: number,
      key: string,
      expected: string,
      ttl: string,
      next: string
    ) => {
      if (store.get(key)?.value !== expected) return 0
      store.set(key, { value: next, ttl: Number(ttl) })
      return 1
    }
  ),
}

vi.mock('../../redis', () => ({ getRedisClient: () => redis }))

const {
  adoptRemoteCameraSession,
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
    redis.eval.mockClear()

    for (let i = 0; i < 50; i++) {
      vi.setSystemTime(t0 + i * 100) // 10 fps for 5 s
      await renewRemoteCameraSessionOnFrame(session.id)
    }
    expect(redis.eval).toHaveBeenCalledTimes(1)
  })

  it('a frame renewal does not write "connected" back over a disconnect made meanwhile', async () => {
    const t0 = new Date('2026-12-05T10:00:00Z').getTime()
    vi.setSystemTime(t0)
    const session = await createRemoteCameraSession()
    await markPhoneConnected(session.id, 'phone-socket')

    // The renewal reads the session; before it writes, the phone disconnects
    const read = redis.get.getMockImplementation()!
    redis.get.mockImplementationOnce(async (k: string) => {
      const before = await read(k)
      await markPhoneDisconnected(session.id, 'phone-socket')
      return before
    })
    vi.setSystemTime(t0 + 5 * 60 * 1000)
    expect(await renewRemoteCameraSessionOnFrame(session.id)).toBe(false) // skipped
    const stored = await getRemoteCameraSession(session.id)
    expect(stored?.phoneConnected).toBe(false)
  })

  it('a disconnect that lost a race is done again on the session as it is now', async () => {
    const t0 = new Date('2026-12-05T10:00:00Z').getTime()
    vi.setSystemTime(t0)
    const session = await createRemoteCameraSession()
    await markPhoneConnected(session.id, 'phone-socket')
    resetFrameRenewals()

    // The disconnect reads; a frame's renewal writes before it does
    const read = redis.get.getMockImplementation()!
    redis.get.mockImplementationOnce(async (k: string) => {
      const before = await read(k)
      vi.setSystemTime(t0 + 1000)
      await renewRemoteCameraSessionOnFrame(session.id)
      return before
    })
    expect(await markPhoneDisconnected(session.id, 'phone-socket')).toBe('marked')
    expect((await getRemoteCameraSession(session.id))?.phoneConnected).toBe(false)
  })

  it('a disconnect keeps the remaining TTL', async () => {
    const t0 = new Date('2026-12-05T10:00:00Z').getTime()
    vi.setSystemTime(t0)
    const session = await createRemoteCameraSession()

    vi.setSystemTime(t0 + 60 * 60 * 1000)
    await markPhoneDisconnected(session.id)
    expect(store.get(key(session.id))?.ttl).toBe(DAY_S - 60 * 60)
  })

  it('stores the maker and the phone token, and an adoption is a compare-and-set', async () => {
    const made = await createRemoteCameraSession({ createdBy: 'parent-a', phoneToken: true })
    expect(made.phoneToken).toBeTruthy()
    expect(JSON.parse(store.get(key(made.id))!.value)).toMatchObject({
      createdBy: 'parent-a',
      phoneToken: made.phoneToken,
    })

    // Two screens subscribe to an old pairing at once: the one whose write lands first adopts it
    const old = await createRemoteCameraSession()
    const read = redis.get.getMockImplementation()!
    redis.get.mockImplementationOnce(async (k: string) => {
      const before = await read(k)
      expect(await adoptRemoteCameraSession(old.id, 'parent-b')).toBe('adopted')
      return before
    })
    expect(await adoptRemoteCameraSession(old.id, 'parent-a')).toBe('other')
    expect((await getRemoteCameraSession(old.id))?.createdBy).toBe('parent-b')
  })
})
