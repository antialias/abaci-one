import { type NextRequest, NextResponse } from 'next/server'
import { eq, desc, and } from 'drizzle-orm'
import { db } from '@/db'
import {
  visionTrainingSessions,
  type VisionTrainingSession,
  toVisionSessionSummary,
} from '@/db/schema/vision-training-sessions'
import type {
  DatasetInfo,
  EpochData,
  ModelType,
  TrainingConfig,
  TrainingResult,
} from '@/app/vision-training/train/components/wizard/types'
import { withAuth } from '@/lib/auth/withAuth'
import { activateModel, hasModel, parseModelPath } from '@/lib/vision/modelStore'

/**
 * Serialize a VisionTrainingSession for JSON response.
 * Converts Date objects to timestamps (milliseconds) for consistent client handling.
 */
function serializeSession(session: VisionTrainingSession) {
  return {
    ...session,
    createdAt: session.createdAt instanceof Date ? session.createdAt.getTime() : session.createdAt,
    trainedAt: session.trainedAt instanceof Date ? session.trainedAt.getTime() : session.trainedAt,
  }
}

/**
 * GET /api/vision/sessions
 * List all training sessions, optionally filtered by model type
 *
 * Query params:
 * - modelType: 'column-classifier' | 'boundary-detector' (optional)
 * - activeOnly: 'true' (optional) - only return active sessions
 */
export const GET = withAuth(async (request) => {
  try {
    const { searchParams } = new URL(request.url)
    const modelType = searchParams.get('modelType') as ModelType | null
    const activeOnly = searchParams.get('activeOnly') === 'true'

    // Build query conditions
    const conditions = []
    if (modelType) {
      conditions.push(eq(visionTrainingSessions.modelType, modelType))
    }
    if (activeOnly) {
      conditions.push(eq(visionTrainingSessions.isActive, true))
    }

    // Fetch sessions
    const sessions = await db
      .select()
      .from(visionTrainingSessions)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(visionTrainingSessions.trainedAt))

    // Convert to summaries for list view
    const summaries = sessions.map((s) => ({
      ...toVisionSessionSummary(s),
      trainedAt: s.trainedAt instanceof Date ? s.trainedAt.getTime() : s.trainedAt,
    }))

    return NextResponse.json({ sessions: summaries })
  } catch (error) {
    console.error('Error fetching training sessions:', error)
    return NextResponse.json({ error: 'Failed to fetch training sessions' }, { status: 500 })
  }
})

/**
 * POST /api/vision/sessions
 * Create a new training session record
 *
 * Body:
 * - modelType: 'column-classifier' | 'boundary-detector' (required)
 * - displayName: string (required)
 * - config: TrainingConfig (required)
 * - datasetInfo: DatasetInfo (required)
 * - result: TrainingResult (required)
 * - epochHistory: EpochData[] (required)
 * - modelPath: string (required)
 * - notes?: string
 * - tags?: string[]
 * - setActive?: boolean - whether to set this as the active model (default: false)
 */
export const POST = withAuth(async (request) => {
  try {
    const body = await request.json()
    const {
      modelType,
      displayName,
      config,
      datasetInfo,
      result,
      epochHistory,
      modelPath,
      notes,
      tags,
      setActive = false,
    } = body

    // Validate required fields
    if (
      !modelType ||
      !displayName ||
      !config ||
      !datasetInfo ||
      !result ||
      !epochHistory ||
      !modelPath
    ) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
    }

    // Validate modelType
    if (modelType !== 'column-classifier' && modelType !== 'boundary-detector') {
      return NextResponse.json(
        {
          error: 'Invalid modelType. Must be column-classifier or boundary-detector',
        },
        { status: 400 }
      )
    }

    // If setActive, first deactivate any existing active model for this type
    // and point the store's active.json at this model
    if (setActive) {
      const model = parseModelPath(modelPath)
      if (!model || model.type !== modelType || !(await hasModel(model.type, model.id))) {
        return NextResponse.json(
          { error: 'Model files not found', code: 'MODEL_FILES_MISSING', path: modelPath },
          { status: 404 }
        )
      }

      await db
        .update(visionTrainingSessions)
        .set({ isActive: false })
        .where(
          and(
            eq(visionTrainingSessions.modelType, modelType as ModelType),
            eq(visionTrainingSessions.isActive, true)
          )
        )

      // Serve this model (writes active.json atomically)
      await activateModel(model.type, model.id)
    }

    // Create the new session
    const [newSession] = await db
      .insert(visionTrainingSessions)
      .values({
        modelType: modelType as ModelType,
        displayName,
        config: config as TrainingConfig,
        datasetInfo: datasetInfo as DatasetInfo,
        result: result as TrainingResult,
        epochHistory: epochHistory as EpochData[],
        modelPath,
        isActive: setActive,
        notes: notes || null,
        tags: tags || [],
        trainedAt: new Date(),
      })
      .returning()

    return NextResponse.json({ session: serializeSession(newSession) }, { status: 201 })
  } catch (error) {
    console.error('Error creating training session:', error)
    return NextResponse.json({ error: 'Failed to create training session' }, { status: 500 })
  }
})
