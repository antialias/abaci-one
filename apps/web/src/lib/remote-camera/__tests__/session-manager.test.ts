/**
 * @vitest-environment node
 *
 * Tests for Remote Camera Session Manager
 *
 * Tests session creation, expiry and the phone's connection state.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createRemoteCameraSession,
  getRemoteCameraSession,
  markPhoneConnected,
  markPhoneDisconnected,
} from '../session-manager'

describe('Remote Camera Session Manager', () => {
  beforeEach(() => {
    // Clear all sessions before each test
    // Access the global sessions map directly
    if (globalThis.__remoteCameraSessions) {
      globalThis.__remoteCameraSessions.clear()
    }
  })

  afterEach(() => {
    vi.restoreAllMocks()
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
      // TTL should be 60 minutes
      expect(new Date(session.expiresAt).getTime()).toBe(now.getTime() + 60 * 60 * 1000)
    })

    it('should create multiple sessions with unique IDs', async () => {
      const session1 = await createRemoteCameraSession()
      const session2 = await createRemoteCameraSession()

      expect(session1.id).not.toBe(session2.id)
      expect(await getSessionCount()).toBe(2)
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

      // Advance time past expiration (61 minutes)
      vi.setSystemTime(new Date(Date.now() + 61 * 60 * 1000))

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

      expect(result).toBe(true)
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
      // Expiry should be 60 mins from now (not from creation)
      expect(new Date(updated!.expiresAt).getTime()).toBeGreaterThan(now.getTime() + 60 * 60 * 1000)
    })

    it('should return false for non-existent session', async () => {
      expect(await markPhoneConnected('non-existent')).toBe(false)
      expect(await markPhoneDisconnected('non-existent')).toBe(false)
    })
  })
})
