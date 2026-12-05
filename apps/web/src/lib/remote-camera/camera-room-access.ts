/**
 * Who may use a remote-camera pairing's room `remote-camera:<id>`: pure
 * decisions over the pairing's record and the socket, which the
 * `remote-camera:*` handlers in `socket-server.ts` act on.
 *
 * - `subscribe` (the kid's screen, the admin capture pages): the viewer that
 *   made the pairing (`createdBy`), or an admin. A pairing from before
 *   `createdBy` is adopted by its first signed-in or guest subscriber.
 * - `join` (the phone): with the pairing's phone token, from the QR's
 *   fragment. A pairing from before the token joins without one.
 * - `frame`, `torch-state`: only from the socket that joined as the phone.
 * - `set-mode`, `set-torch`: only from a socket admitted by `subscribe`.
 *
 * A refused `join` or `subscribe`, and one of a pairing that is gone, are
 * answered alike with `REMOTE_CAMERA_REFUSAL`, so a pairing id reveals
 * nothing. Its wording is the one an old kid's screen already matches to
 * forget its pairing and show the QR again. Refused relays are dropped
 * without an answer.
 *
 * The viewer is the socket's verified one (`socket.data.viewer`); the token
 * is compared in constant time and never logged.
 *
 * What this buys: a pairing id alone no longer lets anyone join, watch or
 * steer; a forged creator cookie still can, until rotation. The token is no
 * stronger than the maker's cookie, because GET /api/remote-camera gives it
 * to whoever presents the maker's identity, and that cookie is signed with
 * AUTH_SECRET.
 */

import { createHash, timingSafeEqual } from 'node:crypto'
import type { RemoteCameraSession } from './session-manager'

/** What a refused `join` or `subscribe` hears (`remote-camera:error`). */
export const REMOTE_CAMERA_REFUSAL = {
  error: 'Invalid or expired session',
  code: 'refused',
} as const

/**
 * A subscribe: 'admit' it, 'adopt' the pairing for this viewer first (a
 * pairing with no maker), or 'refuse' it.
 */
export type SubscribeDecision = 'admit' | 'adopt' | 'refuse'

/**
 * Whether a subscribe needs to know if the viewer is an admin: only when the
 * pairing has a maker and the viewer is not it (the database read is skipped
 * otherwise).
 */
export function subscribeNeedsAdminCheck(
  session: Pick<RemoteCameraSession, 'createdBy'> | null,
  viewerId: string | null
): boolean {
  return Boolean(session?.createdBy && viewerId && session.createdBy !== viewerId)
}

/** Whether `viewerId` (null when anonymous) may subscribe to `session` (null when gone). */
export function subscribeDecision(
  session: Pick<RemoteCameraSession, 'createdBy'> | null,
  viewerId: string | null,
  isAdmin: boolean
): SubscribeDecision {
  if (!session || !viewerId) return 'refuse'
  if (!session.createdBy) return 'adopt'
  if (session.createdBy === viewerId) return 'admit'
  return isAdmin ? 'admit' : 'refuse'
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest()
}

/** Whether `given` is the pairing's phone token, compared in constant time. */
export function phoneTokenMatches(expected: string, given: unknown): boolean {
  if (typeof given !== 'string' || !given) return false
  return timingSafeEqual(digest(expected), digest(given))
}

/** Whether a phone with `phoneToken` (whatever its join carried) may join `session`. */
export function mayJoinAsPhone(
  session: Pick<RemoteCameraSession, 'phoneToken'> | null,
  phoneToken: unknown
): boolean {
  if (!session) return false
  if (!session.phoneToken) return true
  return phoneTokenMatches(session.phoneToken, phoneToken)
}

/** The part of `socket.data` these decisions read. */
export interface RemoteCameraSocketData {
  /** The pairing this socket joined as its phone */
  remoteCameraSessionId?: string
  /** The pairings this socket was admitted to by `subscribe` */
  remoteCameraViews?: Set<string>
}

/** Whether this socket is the pairing's phone (may send `frame` and `torch-state`). */
export function isPhoneOf(data: RemoteCameraSocketData, sessionId: unknown): boolean {
  return typeof sessionId === 'string' && !!sessionId && data.remoteCameraSessionId === sessionId
}

/** Whether this socket subscribed to the pairing (may send `set-mode` and `set-torch`). */
export function isViewerOf(data: RemoteCameraSocketData, sessionId: unknown): boolean {
  return typeof sessionId === 'string' && !!data.remoteCameraViews?.has(sessionId)
}
