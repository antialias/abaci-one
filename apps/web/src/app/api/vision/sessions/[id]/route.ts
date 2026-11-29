import { type NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import {
  visionTrainingSessions,
  type VisionTrainingSession,
} from '@/db/schema/vision-training-sessions'
import { withAuth } from '@/lib/auth/withAuth'
import { parseModelPath, removeModelDir } from '@/lib/vision/modelPath'
import { isServed } from '@/lib/vision/modelStore'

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
 * GET /api/vision/sessions/[id]
 * Get full details of a training session
 */
/** Camera-model sessions are admin work, whatever the route policy says */
const ADMIN_ONLY = { role: 'admin' } as const

export const GET = withAuth(async (_request, { params }) => {
  const { id } = (await params) as { id: string }

  try {
    const [session] = await db
      .select()
      .from(visionTrainingSessions)
      .where(eq(visionTrainingSessions.id, id))

    if (!session) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 })
    }

    return NextResponse.json({ session: serializeSession(session) })
  } catch (error) {
    console.error('Error fetching training session:', error)
    return NextResponse.json({ error: 'Failed to fetch training session' }, { status: 500 })
  }
}, ADMIN_ONLY)

/**
 * PUT /api/vision/sessions/[id]
 * Update session metadata (notes, tags, displayName)
 *
 * Body:
 * - displayName?: string
 * - notes?: string
 * - tags?: string[]
 */
export const PUT = withAuth(async (request, { params }) => {
  const { id } = (await params) as { id: string }

  try {
    const body = await request.json()
    const { displayName, notes, tags } = body

    // Check session exists
    const [existingSession] = await db
      .select()
      .from(visionTrainingSessions)
      .where(eq(visionTrainingSessions.id, id))

    if (!existingSession) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 })
    }

    // Build update object
    const updates: Partial<VisionTrainingSession> = {}
    if (displayName !== undefined) updates.displayName = displayName
    if (notes !== undefined) updates.notes = notes
    if (tags !== undefined) updates.tags = tags

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ error: 'No updates provided' }, { status: 400 })
    }

    const [updatedSession] = await db
      .update(visionTrainingSessions)
      .set(updates)
      .where(eq(visionTrainingSessions.id, id))
      .returning()

    return NextResponse.json({ session: serializeSession(updatedSession) })
  } catch (error) {
    console.error('Error updating training session:', error)
    return NextResponse.json({ error: 'Failed to update training session' }, { status: 500 })
  }
}, ADMIN_ONLY)

/**
 * DELETE /api/vision/sessions/[id]
 * Delete a training session and its model files
 */
export const DELETE = withAuth(async (_request, { params }) => {
  const { id } = (await params) as { id: string }

  try {
    // Get session to find model path
    const [session] = await db
      .select()
      .from(visionTrainingSessions)
      .where(eq(visionTrainingSessions.id, id))

    if (!session) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 })
    }

    // Don't allow deleting the active model without confirmation. "Active" is
    // the database flag or the store's pointer (the model devices load). The
    // pointer is checked on exactly the folder removeModelDir would remove
    // (same parser, whatever the row's modelType says), so the served
    // model's folder never goes through here.
    const location = parseModelPath(session.modelPath)
    if (session.isActive || (location && (await isServed(location)))) {
      return NextResponse.json(
        {
          error: 'Cannot delete active model. Activate a different model first.',
          code: 'ACTIVE_MODEL',
        },
        { status: 409 }
      )
    }

    // Delete model files. Only a <type>/<id> folder is ever removed: a row
    // whose modelPath is anything else loses its record and nothing on disk.
    try {
      const outcome = await removeModelDir(session.modelPath)
      if (outcome === 'refused') {
        console.warn(`Session ${id} has no valid model folder; removed the record only`)
      }
    } catch (fsError) {
      // Log but don't fail if files don't exist
      console.warn(`Could not delete model files of session ${id}:`, fsError)
    }

    // Delete database record
    await db.delete(visionTrainingSessions).where(eq(visionTrainingSessions.id, id))

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Error deleting training session:', error)
    return NextResponse.json({ error: 'Failed to delete training session' }, { status: 500 })
  }
}, ADMIN_ONLY)
