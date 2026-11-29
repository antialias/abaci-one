import { type NextRequest, NextResponse } from 'next/server'
import { eq, and } from 'drizzle-orm'
import { db } from '@/db'
import {
  visionTrainingSessions,
  type VisionTrainingSession,
} from '@/db/schema/vision-training-sessions'
import { withAuth } from '@/lib/auth/withAuth'
import { activateModel, hasModel, parseModelPath } from '@/lib/vision/modelStore'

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
 * Set this session as the active model for its type
 *
 * This will:
 * 1. Deactivate the current active model for this type
 * 2. Point the store's active.json for this type at the session's model
 * 3. Mark this session as active
 */
export const PUT = withAuth(async (_request, { params }) => {
  const { id } = (await params) as { id: string }

  try {
    // Get session
    const [session] = await db
      .select()
      .from(visionTrainingSessions)
      .where(eq(visionTrainingSessions.id, id))

    if (!session) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 })
    }

    // If already active, nothing to do
    if (session.isActive) {
      return NextResponse.json({
        session: serializeSession(session),
        message: 'Session is already active',
      })
    }

    // Verify model files exist
    const model = parseModelPath(session.modelPath)
    if (!model || !(await hasModel(model.type, model.id))) {
      return NextResponse.json(
        {
          error: 'Model files not found',
          code: 'MODEL_FILES_MISSING',
          path: session.modelPath,
        },
        { status: 404 }
      )
    }

    // Deactivate current active model for this type
    await db
      .update(visionTrainingSessions)
      .set({ isActive: false })
      .where(
        and(
          eq(visionTrainingSessions.modelType, session.modelType),
          eq(visionTrainingSessions.isActive, true)
        )
      )

    // Serve this model (writes active.json atomically)
    await activateModel(model.type, model.id)

    // Mark this session as active
    const [updatedSession] = await db
      .update(visionTrainingSessions)
      .set({ isActive: true })
      .where(eq(visionTrainingSessions.id, id))
      .returning()

    return NextResponse.json({
      session: serializeSession(updatedSession),
      message: 'Model activated successfully',
    })
  } catch (error) {
    console.error('Error activating model:', error)
    return NextResponse.json({ error: 'Failed to activate model' }, { status: 500 })
  }
})
