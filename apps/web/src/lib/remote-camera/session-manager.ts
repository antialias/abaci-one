/**
 * Remote Camera Session Manager
 *
 * Manages sessions for phone-to-desktop camera streaming.
 * Uses Redis when REDIS_URL is set (production), falls back to in-memory (dev).
 * A session expires 24 hours after its last activity: a join from either side
 * (the phone's join, the kid's screen's subscribe) or frames from the phone.
 * Frames renew it at most once a minute per session per process.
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

/** A pairing lasts while it is used: 24 h after the last activity. */
export const SESSION_TTL_MS = 24 * 60 * 60 * 1000
const SESSION_TTL_SECONDS = SESSION_TTL_MS / 1000 // for Redis
/** Frames renew the expiry at most this often per session (per process). */
export const FRAME_RENEW_INTERVAL_MS = 60 * 1000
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
 * Read a session, change it, and write it back with its expiry: renewed to a
 * full TTL from now when `renew`, otherwise kept as it was. Returns false when
 * the session is gone or expired.
 */
async function updateSession(
  sessionId: string,
  change: (session: RemoteCameraSession) => void,
  renew: boolean
): Promise<boolean> {
  const now = Date.now()
  const redis = getRedisClient()

  if (redis) {
    const data = await redis.get(REDIS_KEY_PREFIX + sessionId)
    if (!data) return false

    const session: RemoteCameraSession = JSON.parse(data)
    change(session)
    let ttlSeconds = SESSION_TTL_SECONDS
    if (renew) {
      session.expiresAt = new Date(now + SESSION_TTL_MS).toISOString()
      session.lastActivityAt = new Date(now).toISOString()
    } else {
      ttlSeconds = Math.ceil((new Date(session.expiresAt).getTime() - now) / 1000)
      if (ttlSeconds <= 0) {
        await redis.del(REDIS_KEY_PREFIX + sessionId)
        return false
      }
    }

    await redis.setex(REDIS_KEY_PREFIX + sessionId, ttlSeconds, JSON.stringify(session))
    return true
  }

  const sessions = getMemorySessions()
  const session = sessions.get(sessionId)
  if (!session) return false
  if (new Date(now).toISOString() > session.expiresAt) {
    sessions.delete(sessionId)
    return false
  }

  change(session)
  if (renew) {
    session.expiresAt = new Date(now + SESSION_TTL_MS).toISOString()
    session.lastActivityAt = new Date(now).toISOString()
  }
  return true
}

/**
 * Renew a session's expiry: 24 h from now. Called on a join from either side.
 */
export async function touchRemoteCameraSession(sessionId: string): Promise<boolean> {
  return updateSession(sessionId, () => {}, true)
}

// When each session was last renewed by frames, in this process. A session
// whose frames stop is dropped from here once it is older than the interval
// (see pruneFrameRenewals), so the map holds only sessions streaming now.
const frameRenewedAt = new Map<string, number>()

function pruneFrameRenewals(now: number): void {
  for (const [id, at] of frameRenewedAt) {
    if (now - at >= FRAME_RENEW_INTERVAL_MS) frameRenewedAt.delete(id)
  }
}

/**
 * Renew a session because the phone sent a frame, at most once a minute per
 * session. Returns whether this call renewed it (false when throttled or gone).
 */
export async function renewRemoteCameraSessionOnFrame(sessionId: string): Promise<boolean> {
  const now = Date.now()
  const last = frameRenewedAt.get(sessionId)
  if (last !== undefined && now - last < FRAME_RENEW_INTERVAL_MS) return false
  if (frameRenewedAt.size > 1000) pruneFrameRenewals(now)
  frameRenewedAt.set(sessionId, now)
  return touchRemoteCameraSession(sessionId)
}

/** Forget the frame throttle (tests). */
export function resetFrameRenewals(): void {
  frameRenewedAt.clear()
}

/**
 * Mark a session as having a connected phone (the phone's join renews it)
 */
export async function markPhoneConnected(sessionId: string): Promise<boolean> {
  return updateSession(
    sessionId,
    (session) => {
      session.phoneConnected = true
    },
    true
  )
}

/**
 * Mark a session as having the phone disconnected. A disconnect is not
 * activity: the expiry stays where the last activity put it.
 */
export async function markPhoneDisconnected(sessionId: string): Promise<boolean> {
  return updateSession(
    sessionId,
    (session) => {
      session.phoneConnected = false
    },
    false
  )
}
