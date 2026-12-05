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

/**
 * POST /api/remote-camera
 * Create a new remote camera session, made by this viewer. The answer carries
 * the phone token (for the QR's fragment).
 */
export const POST = withAuth(async () => {
  try {
    const createdBy = await viewerIdOrNull()
    const session = await createRemoteCameraSession({ createdBy: createdBy ?? undefined })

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
 * - Its maker gets its phone token too (to show the QR again after a reload).
 * - Anyone else needs the phone token, in the `x-remote-camera-token` header
 *   (the phone page), or is an admin; otherwise 403, as for a wrong token.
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
    if (session.createdBy && session.createdBy === (await viewerIdOrNull())) {
      return NextResponse.json({ ...status, phoneToken: session.phoneToken })
    }
    if (userRole === 'admin') return NextResponse.json(status)
    return NextResponse.json({ error: 'Invalid or expired session' }, { status: 403 })
  } catch (error) {
    console.error('Failed to get remote camera session:', error)
    return NextResponse.json({ error: 'Failed to get session' }, { status: 500 })
  }
})
