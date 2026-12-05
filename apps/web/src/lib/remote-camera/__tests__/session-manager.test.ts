/**
 * @vitest-environment node
 *
 * Tests for Remote Camera Session Manager
 *
 * Tests session creation, expiry and the phone's connection state.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  adoptRemoteCameraSession,
  createRemoteCameraSession,
  getRemoteCameraSession,
  FRAME_RENEW_INTERVAL_MS,
  markPhoneConnected,
  markPhoneDisconnected,
  renewRemoteCameraSessionOnFrame,
  resetFrameRenewals,
  SESSION_TTL_MS,
  touchRemoteCameraSession,
} from '../session-manager'

const DAY_MS = 24 * 60 * 60 * 1000
const MINUTE_MS = 60 * 1000

describe('Remote Camera Session Manager', () => {
  beforeEach(() => {
    // Clear all sessions before each test
    // Access the global sessions map directly
    if (globalThis.__remoteCameraSessions) {
      globalThis.__remoteCameraSessions.clear()
    }
    resetFrameRenewals()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  describe('createRemoteCameraSession', () => {
    it('should create a new session with unique ID', async () => {
      const session = await createRemoteCameraSession()

      expect(session.id).toBeDefined()
      expect(session.id.length).toBeGreaterThan(0)
      expect(session.phoneConnected).toBe(false)
    })

    it('should set correct timestamps on creation', async () => {
      const now = new Date()
      vi.setSystemTime(now)

      const session = await createRemoteCameraSession()

      expect(new Date(session.createdAt).getTime()).toBe(now.getTime())
      expect(new Date(session.lastActivityAt).getTime()).toBe(now.getTime())
      // TTL is 24 hours
      expect(SESSION_TTL_MS).toBe(DAY_MS)
      expect(new Date(session.expiresAt).getTime()).toBe(now.getTime() + DAY_MS)
    })

    it('should create multiple sessions with unique IDs', async () => {
      const session1 = await createRemoteCameraSession()
      const session2 = await createRemoteCameraSession()

      expect(session1.id).not.toBe(session2.id)
    })
  })

  describe('who made it, and the phone token', () => {
    it('records its maker and, when asked, a new random phone token', async () => {
      const a = await createRemoteCameraSession({ createdBy: 'parent-a', phoneToken: true })
      const b = await createRemoteCameraSession({ createdBy: 'parent-a', phoneToken: true })

      expect(a.createdBy).toBe('parent-a')
      expect(a.phoneToken).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(b.phoneToken).not.toBe(a.phoneToken)
      expect(await getRemoteCameraSession(a.id)).toMatchObject({
        createdBy: 'parent-a',
        phoneToken: a.phoneToken,
      })
    })

    it("not asked (a kid's screen from before the token), it has no token, but keeps its maker", async () => {
      const session = await createRemoteCameraSession({ createdBy: 'parent-a' })
      expect(session.createdBy).toBe('parent-a')
      expect(session).not.toHaveProperty('phoneToken')
      expect(await getRemoteCameraSession(session.id)).not.toHaveProperty('phoneToken')
    })

    it('a pairing made with no viewer names no maker (its first subscriber adopts it)', async () => {
      const session = await createRemoteCameraSession({ phoneToken: true })
      expect(session.createdBy).toBeUndefined()
      expect(session.phoneToken).toBeTruthy()
    })

    it('never logs the token', async () => {
      const log = vi.spyOn(console, 'log').mockImplementation(() => {})
      const session = await createRemoteCameraSession({ createdBy: 'parent-a', phoneToken: true })
      expect(session.phoneToken).toBeTruthy()
      expect(JSON.stringify(log.mock.calls)).not.toContain(session.phoneToken)
    })
  })

  describe('adoption (a pairing from before its maker was kept)', () => {
    it('the first subscriber adopts it; it is then theirs, and not another’s', async () => {
      const session = await createRemoteCameraSession()

      expect(await adoptRemoteCameraSession(session.id, 'parent-a')).toBe('adopted')
      expect((await getRemoteCameraSession(session.id))?.createdBy).toBe('parent-a')
      expect(await adoptRemoteCameraSession(session.id, 'parent-a')).toBe('owner')
      expect(await adoptRemoteCameraSession(session.id, 'parent-b')).toBe('other')
      expect((await getRemoteCameraSession(session.id))?.createdBy).toBe('parent-a')
    })

    it('a pairing with a maker is not adopted', async () => {
      const session = await createRemoteCameraSession({ createdBy: 'parent-a' })
      expect(await adoptRemoteCameraSession(session.id, 'parent-b')).toBe('other')
      expect(await adoptRemoteCameraSession(session.id, 'parent-a')).toBe('owner')
    })

    it('a pairing that is gone is not adopted', async () => {
      expect(await adoptRemoteCameraSession('no-such-pairing', 'parent-a')).toBe('gone')
    })

    it('is not activity: the expiry stays', async () => {
      const now = new Date('2026-12-05T10:00:00Z')
      vi.setSystemTime(now)
      const session = await createRemoteCameraSession()
      vi.setSystemTime(new Date(now.getTime() + 5 * MINUTE_MS))
      await adoptRemoteCameraSession(session.id, 'parent-a')
      const stored = await getRemoteCameraSession(session.id)
      expect(new Date(stored!.expiresAt).getTime()).toBe(now.getTime() + DAY_MS)
    })
  })

  describe('getRemoteCameraSession', () => {
    it('should retrieve an existing session', async () => {
      const created = await createRemoteCameraSession()
      const retrieved = await getRemoteCameraSession(created.id)

      expect(retrieved).not.toBeNull()
      expect(retrieved?.id).toBe(created.id)
    })

    it('should return null for non-existent session', async () => {
      const session = await getRemoteCameraSession('non-existent-id')
      expect(session).toBeNull()
    })

    it('should return null for expired session', async () => {
      const session = await createRemoteCameraSession()
      const sessionId = session.id

      // Advance time past expiration (24 h and a minute)
      vi.setSystemTime(new Date(Date.now() + DAY_MS + MINUTE_MS))

      const retrieved = await getRemoteCameraSession(sessionId)
      expect(retrieved).toBeNull()
    })
  })

  describe('phone connection state', () => {
    it('should mark phone as connected', async () => {
      const session = await createRemoteCameraSession()

      const result = await markPhoneConnected(session.id)

      expect(result).toBe(true)
      const updated = await getRemoteCameraSession(session.id)
      expect(updated?.phoneConnected).toBe(true)
    })

    it('should mark phone as disconnected', async () => {
      const session = await createRemoteCameraSession()
      await markPhoneConnected(session.id)

      const result = await markPhoneDisconnected(session.id)

      expect(result).toBe('marked')
      const updated = await getRemoteCameraSession(session.id)
      expect(updated?.phoneConnected).toBe(false)
    })

    it('should extend TTL when phone connects', async () => {
      const now = new Date()
      vi.setSystemTime(now)

      const session = await createRemoteCameraSession()

      // Advance time
      vi.setSystemTime(new Date(now.getTime() + 30 * 60 * 1000))

      await markPhoneConnected(session.id)

      const updated = await getRemoteCameraSession(session.id)
      // Expiry is 24 h from the join (not from creation)
      expect(new Date(updated!.expiresAt).getTime()).toBe(now.getTime() + 30 * MINUTE_MS + DAY_MS)
      expect(new Date(updated!.lastActivityAt).getTime()).toBe(now.getTime() + 30 * MINUTE_MS)
    })

    it('a disconnect keeps the expiry where the last activity put it', async () => {
      const now = new Date('2026-12-05T10:00:00Z')
      vi.setSystemTime(now)
      const session = await createRemoteCameraSession()
      await markPhoneConnected(session.id)

      vi.setSystemTime(new Date(now.getTime() + 5 * MINUTE_MS))
      await markPhoneDisconnected(session.id)

      const updated = await getRemoteCameraSession(session.id)
      expect(new Date(updated!.expiresAt).getTime()).toBe(now.getTime() + DAY_MS)
    })

    it('should return false for non-existent session', async () => {
      expect(await markPhoneConnected('non-existent')).toBe(false)
      expect(await markPhoneDisconnected('non-existent')).toBe('gone')
    })

    it("only the phone's current socket marks it gone: an old socket's late disconnect does not", async () => {
      const session = await createRemoteCameraSession()
      await markPhoneConnected(session.id, 'old-socket')
      await markPhoneConnected(session.id, 'new-socket')

      expect(await markPhoneDisconnected(session.id, 'old-socket')).toBe('other-socket')
      let stored = await getRemoteCameraSession(session.id)
      expect(stored).toMatchObject({ phoneConnected: true, phoneSocketId: 'new-socket' })

      expect(await markPhoneDisconnected(session.id, 'new-socket')).toBe('marked')
      stored = await getRemoteCameraSession(session.id)
      expect(stored?.phoneConnected).toBe(false)
      expect(stored?.phoneSocketId).toBeUndefined()
    })
  })
  describe('sliding expiry', () => {
    it('a join from either side renews it to 24 h after the join', async () => {
      const now = new Date('2026-12-05T10:00:00Z')
      vi.setSystemTime(now)
      const session = await createRemoteCameraSession()

      // Twenty hours later the kid's screen subscribes again
      vi.setSystemTime(new Date(now.getTime() + 20 * 60 * MINUTE_MS))
      expect(await touchRemoteCameraSession(session.id)).toBe(true)

      // Past the first 24 h it is still there, because the join renewed it
      vi.setSystemTime(new Date(now.getTime() + 30 * 60 * MINUTE_MS))
      const later = await getRemoteCameraSession(session.id)
      expect(later).not.toBeNull()
      expect(new Date(later!.expiresAt).getTime()).toBe(
        now.getTime() + 20 * 60 * MINUTE_MS + DAY_MS
      )
    })

    it('an expired session is not renewed', async () => {
      const now = new Date('2026-12-05T10:00:00Z')
      vi.setSystemTime(now)
      const session = await createRemoteCameraSession()
      vi.setSystemTime(new Date(now.getTime() + DAY_MS + MINUTE_MS))

      expect(await touchRemoteCameraSession(session.id)).toBe(false)
      expect(await renewRemoteCameraSessionOnFrame(session.id)).toBe(false)
      expect(await getRemoteCameraSession(session.id)).toBeNull()
    })

    it('frames renew it, at most once a minute per session', async () => {
      const t0 = new Date('2026-12-05T10:00:00Z').getTime()
      vi.setSystemTime(t0)
      const a = await createRemoteCameraSession()
      const b = await createRemoteCameraSession()

      // The first frame renews
      vi.setSystemTime(t0 + 1000)
      expect(await renewRemoteCameraSessionOnFrame(a.id)).toBe(true)
      expect(new Date((await getRemoteCameraSession(a.id))!.expiresAt).getTime()).toBe(
        t0 + 1000 + DAY_MS
      )

      // Frames within the minute do not touch the store
      for (const dt of [1100, 20_000, 1000 + FRAME_RENEW_INTERVAL_MS - 1]) {
        vi.setSystemTime(t0 + dt)
        expect(await renewRemoteCameraSessionOnFrame(a.id)).toBe(false)
      }
      expect(new Date((await getRemoteCameraSession(a.id))!.expiresAt).getTime()).toBe(
        t0 + 1000 + DAY_MS
      )

      // Another session has its own throttle
      expect(await renewRemoteCameraSessionOnFrame(b.id)).toBe(true)

      // A minute after the last renewal, a frame renews again
      const t1 = t0 + 1000 + FRAME_RENEW_INTERVAL_MS
      vi.setSystemTime(t1)
      expect(await renewRemoteCameraSessionOnFrame(a.id)).toBe(true)
      const renewed = await getRemoteCameraSession(a.id)
      expect(new Date(renewed!.expiresAt).getTime()).toBe(t1 + DAY_MS)
      expect(new Date(renewed!.lastActivityAt).getTime()).toBe(t1)
    })

    it('a session kept streaming outlives the first 24 h', async () => {
      const t0 = new Date('2026-12-05T10:00:00Z').getTime()
      vi.setSystemTime(t0)
      const session = await createRemoteCameraSession()
      for (let hour = 1; hour <= 30; hour++) {
        vi.setSystemTime(t0 + hour * 60 * MINUTE_MS)
        await renewRemoteCameraSessionOnFrame(session.id)
      }
      expect(await getRemoteCameraSession(session.id)).not.toBeNull()
    })
  })
})
