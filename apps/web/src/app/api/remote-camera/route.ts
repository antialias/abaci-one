import { NextResponse } from 'next/server'
import { withAuth } from '@/lib/auth/withAuth'
import { phoneTokenMatches } from '@/lib/remote-camera/camera-room-access'
import { PHONE_TOKEN_HEADER } from '@/lib/remote-camera/phone-token'
import {
  createRemoteCameraSession,
  getRemoteCameraSession,
} from '@/lib/remote-camera/session-manager'
import { getUserId } from '@/lib/viewer'

/** The viewer's user id (a user's or a guest's), or null when the request has none. */
async function viewerIdOrNull(): Promise<string | null> {
  try {
    return await getUserId()
  } catch {
    return null
  }
}

/** Whether the POST's body asks for a phone token (`{ phoneToken: true }`). */
async function asksForPhoneToken(request: Request): Promise<boolean> {
  try {
    const body: unknown = await request.json()
    return (
      typeof body === 'object' &&
      body !== null &&
      (body as { phoneToken?: unknown }).phoneToken === true
    )
  } catch {
    return false
  }
}

/**
 * POST /api/remote-camera
 * Create a new remote camera session, made by this viewer (401 with none).
 * With `{ phoneToken: true }` in the body the pairing has a phone token and
 * the answer carries it (for the QR's fragment). Without it, as from a kid's
 * screen opened before the token, the pairing has none and its phone joins
 * as before.
 */
export const POST = withAuth(async (request) => {
  try {
    const createdBy = await viewerIdOrNull()
    if (!createdBy) {
      return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
    }
    const session = await createRemoteCameraSession({
      createdBy,
      phoneToken: await asksForPhoneToken(request),
    })

    return NextResponse.json({
      sessionId: session.id,
      expiresAt: session.expiresAt,
      phoneToken: session.phoneToken,
    })
  } catch (error) {
    console.error('Failed to create remote camera session:', error)
    return NextResponse.json({ error: 'Failed to create session' }, { status: 500 })
  }
})

/**
 * GET /api/remote-camera?sessionId=xxx
 * Check if a session is valid and get its status.
 * - Its maker, or an admin, gets its phone token too (to show the QR again
 *   after a reload; an admin's QR then works for any pairing).
 * - Anyone else needs the phone token, in the `x-remote-camera-token` header
 *   (the phone page); otherwise 403, as for a wrong token.
 * - A session from before the token answers anyone, as before.
 */
export const GET = withAuth(async (request, { userRole }) => {
  try {
    const url = new URL(request.url)
    const sessionId = url.searchParams.get('sessionId')

    if (!sessionId) {
      return NextResponse.json({ error: 'Session ID required' }, { status: 400 })
    }

    const session = await getRemoteCameraSession(sessionId)

    if (!session) {
      return NextResponse.json({ error: 'Session not found or expired' }, { status: 404 })
    }

    const status = {
      sessionId: session.id,
      phoneConnected: session.phoneConnected,
      expiresAt: session.expiresAt,
    }
    if (!session.phoneToken) return NextResponse.json(status)

    const givenToken = request.headers.get(PHONE_TOKEN_HEADER)
    if (givenToken !== null) {
      return phoneTokenMatches(session.phoneToken, givenToken)
        ? NextResponse.json(status)
        : NextResponse.json({ error: 'Invalid or expired session' }, { status: 403 })
    }
    if (
      (session.createdBy && session.createdBy === (await viewerIdOrNull())) ||
      userRole === 'admin'
    ) {
      return NextResponse.json({ ...status, phoneToken: session.phoneToken })
    }
    return NextResponse.json({ error: 'Invalid or expired session' }, { status: 403 })
  } catch (error) {
    console.error('Failed to get remote camera session:', error)
    return NextResponse.json({ error: 'Failed to get session' }, { status: 500 })
  }
})
