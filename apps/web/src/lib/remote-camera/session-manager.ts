/**
 * Remote Camera Session Manager
 *
 * Manages sessions for phone-to-desktop camera streaming.
 * Uses Redis when REDIS_URL is set (production), falls back to in-memory (dev).
 * Sessions have a 60-minute TTL, renewed when the phone joins.
 */

import { createId } from '@paralleldrive/cuid2'
import { getRedisClient } from '../redis'

export interface RemoteCameraSession {
  id: string
  createdAt: string // ISO string for JSON serialization
  expiresAt: string
  lastActivityAt: string
  phoneConnected: boolean
}

// In-memory session storage (fallback when Redis not available)
// Using globalThis to persist across hot reloads in development
declare global {
  // eslint-disable-next-line no-var
  var __remoteCameraSessions: Map<string, RemoteCameraSession> | undefined
  // eslint-disable-next-line no-var
  var __remoteCameraCleanupStarted: boolean | undefined
}

const SESSION_TTL_MS = 60 * 60 * 1000 // 60 minutes
const SESSION_TTL_SECONDS = 60 * 60 // 60 minutes (for Redis)
const CLEANUP_INTERVAL_MS = 60 * 1000 // 1 minute
const REDIS_KEY_PREFIX = 'remote-camera:session:'

function getMemorySessions(): Map<string, RemoteCameraSession> {
  if (!globalThis.__remoteCameraSessions) {
    globalThis.__remoteCameraSessions = new Map()
    // Start cleanup interval only once
    if (!globalThis.__remoteCameraCleanupStarted) {
      globalThis.__remoteCameraCleanupStarted = true
      setInterval(cleanupExpiredMemorySessions, CLEANUP_INTERVAL_MS)
    }
  }
  return globalThis.__remoteCameraSessions
}

function cleanupExpiredMemorySessions(): void {
  const sessions = getMemorySessions()
  const now = new Date().toISOString()

  for (const [id, session] of sessions) {
    if (now > session.expiresAt) {
      sessions.delete(id)
    }
  }
}

/**
 * Create a new remote camera session
 */
export async function createRemoteCameraSession(): Promise<RemoteCameraSession> {
  const now = new Date()
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS)

  const session: RemoteCameraSession = {
    id: createId(),
    createdAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    lastActivityAt: now.toISOString(),
    phoneConnected: false,
  }

  const redis = getRedisClient()
  if (redis) {
    await redis.setex(REDIS_KEY_PREFIX + session.id, SESSION_TTL_SECONDS, JSON.stringify(session))
    console.log(`[SessionManager] Created session ${session.id} in Redis`)
  } else {
    getMemorySessions().set(session.id, session)
    console.log(`[SessionManager] Created session ${session.id} in memory`)
  }

  return session
}

/**
 * Get a session by ID
 */
export async function getRemoteCameraSession(
  sessionId: string
): Promise<RemoteCameraSession | null> {
  const redis = getRedisClient()

  if (redis) {
    const data = await redis.get(REDIS_KEY_PREFIX + sessionId)
    if (!data) return null

    const session: RemoteCameraSession = JSON.parse(data)

    // Check if expired (Redis TTL should handle this, but double-check)
    if (new Date().toISOString() > session.expiresAt) {
      await redis.del(REDIS_KEY_PREFIX + sessionId)
      return null
    }

    return session
  }

  const sessions = getMemorySessions()
  const session = sessions.get(sessionId)
  if (!session) return null

  // Check if expired
  if (new Date().toISOString() > session.expiresAt) {
    sessions.delete(sessionId)
    return null
  }

  return session
}

/**
 * Mark a session as having a connected phone
 */
export async function markPhoneConnected(sessionId: string): Promise<boolean> {
  const redis = getRedisClient()

  if (redis) {
    const data = await redis.get(REDIS_KEY_PREFIX + sessionId)
    if (!data) return false

    const session: RemoteCameraSession = JSON.parse(data)
    session.phoneConnected = true
    session.expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString()

    await redis.setex(REDIS_KEY_PREFIX + sessionId, SESSION_TTL_SECONDS, JSON.stringify(session))
    return true
  }

  const sessions = getMemorySessions()
  const session = sessions.get(sessionId)
  if (!session) return false

  session.phoneConnected = true
  session.expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString()
  return true
}

/**
 * Mark a session as having the phone disconnected
 */
export async function markPhoneDisconnected(sessionId: string): Promise<boolean> {
  const redis = getRedisClient()

  if (redis) {
    const data = await redis.get(REDIS_KEY_PREFIX + sessionId)
    if (!data) return false

    const session: RemoteCameraSession = JSON.parse(data)
    session.phoneConnected = false

    await redis.setex(REDIS_KEY_PREFIX + sessionId, SESSION_TTL_SECONDS, JSON.stringify(session))
    return true
  }

  const sessions = getMemorySessions()
  const session = sessions.get(sessionId)
  if (!session) return false

  session.phoneConnected = false
  return true
}
