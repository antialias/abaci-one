import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import {
  visionTrainingSessions,
  type VisionTrainingSession,
} from '@/db/schema/vision-training-sessions'
import { withAuth } from '@/lib/auth/withAuth'
import {
  activateSession,
  activationErrorResponse,
  isSessionActive,
} from '@/lib/vision/activateSession'

/**
 * Serialize a VisionTrainingSession for JSON response.
 */
function serializeSession(session: VisionTrainingSession) {
  return {
    ...session,
    createdAt: session.createdAt instanceof Date ? session.createdAt.getTime() : session.createdAt,
    trainedAt: session.trainedAt instanceof Date ? session.trainedAt.getTime() : session.trainedAt,
  }
}

/**
 * PUT /api/vision/sessions/[id]/activate
 * Serve this session's model for its type (see activateSession): the store's
 * pointer first, then the database flags. "Already active" only when the
 * pointer names this model and the flag says so; anything else (a pointer
 * moved by a laptop publish, a half-done earlier activation) is put right.
 */
export const PUT = withAuth(
  async (_request, { params }) => {
    const { id } = (await params) as { id: string }

    try {
      const [session] = await db
        .select()
        .from(visionTrainingSessions)
        .where(eq(visionTrainingSessions.id, id))

      if (!session) {
        return NextResponse.json({ error: 'Session not found' }, { status: 404 })
      }

      if (await isSessionActive(session)) {
        return NextResponse.json({
          session: serializeSession(session),
          message: 'Session is already active',
        })
      }

      try {
        const updatedSession = await activateSession(session)
        return NextResponse.json({
          session: serializeSession(updatedSession),
          message: 'Model activated successfully',
        })
      } catch (error) {
        const answer = activationErrorResponse(error, session.modelPath)
        if (!answer) throw error
        return NextResponse.json(answer.body, { status: answer.status })
      }
    } catch (error) {
      console.error('Error activating model:', error)
      return NextResponse.json({ error: 'Failed to activate model' }, { status: 500 })
    }
  },
  { role: 'admin' }
)
