/**
 * Remote Camera Session Manager
 *
 * Manages sessions for phone-to-desktop camera streaming.
 * Uses Redis when REDIS_URL is set (production), falls back to in-memory (dev).
 * A session expires 24 hours after its last activity: a join from either side
 * (the phone's join, the kid's screen's subscribe) or frames from the phone.
 * Frames renew it at most once a minute per session per process.
 *
 * On Redis every change is written only if the session is still as it was read
 * (a compare-and-set script), so two writers can't undo each other: a frame's
 * renewal can't write "phone connected" back over a disconnect.
 *
 * Who may use a pairing (camera-room-access.ts): the viewer that made it
 * (`createdBy`) or an admin watches and steers it; the phone joins with the
 * pairing's `phoneToken`, which the kid's screen puts in the QR's fragment.
 * The token is never logged.
 */

import { randomBytes } from 'node:crypto'
import { createId } from '@paralleldrive/cuid2'
import { getRedisClient } from '../redis'

export interface RemoteCameraSession {
  id: string
  createdAt: string // ISO string for JSON serialization
  expiresAt: string
  lastActivityAt: string
  phoneConnected: boolean
  /**
   * The phone's current socket (set on its join). A leave or disconnect from
   * another socket (an old one of the same phone, closing late) does not mark
   * the phone gone. Absent on sessions from before this field.
   */
  phoneSocketId?: string
  /**
   * The user id (a user's or a guest's) of the viewer that made the pairing:
   * only it, or an admin, may watch and steer it. A pairing from before this
   * field is adopted by its first signed-in or guest subscriber.
   */
  createdBy?: string
  /**
   * The phone's capability: the phone joins only with it. Kept here, not as a
   * hash, because the kid's screen that made the pairing asks for it again to
   * show the QR after a reload. Never logged. Absent on pairings from before
   * this field, and on those made by a kid's screen from before it: their
   * phone joins without one.
   */
  phoneToken?: string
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

/** A new phone token: 32 random bytes, URL-safe (it travels in the QR's fragment). */
function newPhoneToken(): string {
  return randomBytes(32).toString('base64url')
}

/**
 * Create a new remote camera session, made by `createdBy` (the creating
 * viewer's user id; absent only for callers outside the route, and then the
 * first subscriber adopts it). It carries a new phone token when `phoneToken`
 * is asked for: a kid's screen from before the token builds its QR without
 * one, so its pairing has none and its phone joins as before.
 */
export async function createRemoteCameraSession({
  createdBy,
  phoneToken = false,
}: {
  createdBy?: string
  phoneToken?: boolean
} = {}): Promise<RemoteCameraSession> {
  const now = new Date()
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS)

  const session: RemoteCameraSession = {
    id: createId(),
    createdAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    lastActivityAt: now.toISOString(),
    phoneConnected: false,
    ...(createdBy ? { createdBy } : {}),
    ...(phoneToken ? { phoneToken: newPhoneToken() } : {}),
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
 * Write `next` over the session key only if it still holds `expected` (what
 * was read): 1 when written, 0 when the session changed (or went) meanwhile.
 */
const COMPARE_AND_SET = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
redis.call('SETEX', KEYS[1], ARGV[2], ARGV[3])
return 1
`

/**
 * What to do when the session changed between the read and the write: `retry`
 * reads it again and redoes the change on what is there now (a join, a
 * disconnect), at most MAX_ATTEMPTS times, at once (no waiting); `skip` gives
 * up (a frame's renewal: the next minute renews).
 */
type OnConflict = 'retry' | 'skip'
const MAX_ATTEMPTS = 3

/**
 * Read a session, change it, and write it back with its expiry: renewed to a
 * full TTL from now when `renew`, otherwise kept as it was. `change` returns
 * false to write nothing. Returns whether it was written: false when the
 * session is gone or expired, `change` declined, or (on Redis) the session
 * kept changing under it.
 */
async function updateSession(
  sessionId: string,
  change: (session: RemoteCameraSession) => boolean,
  renew: boolean,
  onConflict: OnConflict
): Promise<boolean> {
  const redis = getRedisClient()

  if (redis) {
    const key = REDIS_KEY_PREFIX + sessionId
    const attempts = onConflict === 'retry' ? MAX_ATTEMPTS : 1
    for (let attempt = 0; attempt < attempts; attempt++) {
      const now = Date.now()
      const data = await redis.get(key)
      if (!data) return false

      const session: RemoteCameraSession = JSON.parse(data)
      if (new Date(session.expiresAt).getTime() <= now) {
        await redis.del(key)
        return false
      }
      if (!change(session)) return false
      let ttlSeconds = SESSION_TTL_SECONDS
      if (renew) {
        session.expiresAt = new Date(now + SESSION_TTL_MS).toISOString()
        session.lastActivityAt = new Date(now).toISOString()
      } else {
        ttlSeconds = Math.max(1, Math.ceil((new Date(session.expiresAt).getTime() - now) / 1000))
      }

      const written = await redis.eval(
        COMPARE_AND_SET,
        1,
        key,
        data,
        String(ttlSeconds),
        JSON.stringify(session)
      )
      if (written === 1) return true
    }
    return false
  }

  // In memory the read, the change and the write happen with no await between
  // them, so nothing can change the session meanwhile
  const now = Date.now()
  const sessions = getMemorySessions()
  const session = sessions.get(sessionId)
  if (!session) return false
  if (new Date(now).toISOString() > session.expiresAt) {
    sessions.delete(sessionId)
    return false
  }

  if (!change(session)) return false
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
  return updateSession(sessionId, () => true, true, 'retry')
}

// When each session was last renewed by frames, in this process. Entries are
// pruned (those older than the interval) only once the map holds more than
// 1000, so it may keep up to about 1000 stale entries: bounded, but not only
// the sessions streaming now.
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
  // Skipped if the session changes meanwhile (a disconnect, say): the next minute renews
  return updateSession(sessionId, () => true, true, 'skip')
}

/** Forget the frame throttle (tests). */
export function resetFrameRenewals(): void {
  frameRenewedAt.clear()
}

/**
 * Mark a session as having a connected phone on this socket (the phone's join
 * renews it). The socket is the phone's current one from now on.
 */
export async function markPhoneConnected(sessionId: string, socketId?: string): Promise<boolean> {
  return updateSession(
    sessionId,
    (session) => {
      session.phoneConnected = true
      session.phoneSocketId = socketId
      return true
    },
    true,
    'retry'
  )
}

/**
 * Mark a session as having the phone disconnected, when the leave or
 * disconnect comes from the phone's current socket (or the session names
 * none). Answers:
 * - 'marked': the phone is marked gone
 * - 'other-socket': nothing changed, another socket is the phone's current one
 *   (an old socket of the same phone closing late must not mark a streaming
 *   phone gone)
 * - 'gone': the session is gone or expired, or kept changing under the write
 * A disconnect is not activity: the expiry stays where the last activity put it.
 */
export async function markPhoneDisconnected(
  sessionId: string,
  socketId?: string
): Promise<'marked' | 'other-socket' | 'gone'> {
  let otherSocket = false
  const written = await updateSession(
    sessionId,
    (session) => {
      otherSocket = Boolean(socketId && session.phoneSocketId && session.phoneSocketId !== socketId)
      if (otherSocket) return false
      session.phoneConnected = false
      session.phoneSocketId = undefined
      return true
    },
    false,
    'retry'
  )
  if (written) return 'marked'
  return otherSocket ? 'other-socket' : 'gone'
}

/**
 * A subscriber takes a pairing that names no maker (one from before
 * `createdBy`): it becomes the maker. Answers, decided on the session as it is
 * at the write:
 * - 'adopted': it was nobody's and is now this viewer's
 * - 'owner': it was this viewer's already
 * - 'other': another viewer made or adopted it first
 * - 'gone': the session is gone or expired, or kept changing under the write
 * Not activity by itself: the subscribe renews it.
 */
export async function adoptRemoteCameraSession(
  sessionId: string,
  viewerId: string
): Promise<'adopted' | 'owner' | 'other' | 'gone'> {
  // Why the last attempt wrote nothing, when it found a maker
  let maker = null as 'owner' | 'other' | null
  const written = await updateSession(
    sessionId,
    (session) => {
      maker = null
      if (session.createdBy) {
        maker = session.createdBy === viewerId ? 'owner' : 'other'
        return false
      }
      session.createdBy = viewerId
      return true
    },
    false,
    'retry'
  )
  if (written) return 'adopted'
  return maker ?? 'gone'
}
