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
import {
  activateSession,
  activationErrorResponse,
  sessionModelLocation,
} from '@/lib/vision/activateSession'
import { VISION_MODEL_TYPES } from '@/lib/vision/activeModel'
import { parseModelPath } from '@/lib/vision/modelPath'
import { missingModelFiles, readActiveModel } from '@/lib/vision/modelStore'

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
/** Camera-model sessions are admin work, whatever the route policy says */
const ADMIN_ONLY = { role: 'admin' } as const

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

    // Which model each type actually serves (the store's pointer), so the
    // page can offer Activate wherever that differs from the database flag
    const served = new Map<string, string | null>()
    for (const type of VISION_MODEL_TYPES) {
      served.set(type, (await readActiveModel(type).catch(() => null))?.id ?? null)
    }

    // Convert to summaries for list view
    const summaries = sessions.map((s) => {
      const location = sessionModelLocation(s)
      return {
        ...toVisionSessionSummary(s),
        trainedAt: s.trainedAt instanceof Date ? s.trainedAt.getTime() : s.trainedAt,
        /** The store's pointer names this session's model */
        isServed: location !== null && served.get(location.type) === location.id,
      }
    })

    return NextResponse.json({ sessions: summaries })
  } catch (error) {
    console.error('Error fetching training sessions:', error)
    return NextResponse.json({ error: 'Failed to fetch training sessions' }, { status: 500 })
  }
}, ADMIN_ONLY)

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

    // The model folder is always <type>/<id>, of this session's own type.
    // The value comes from the request, so it is checked before it is stored
    // or joined onto any directory.
    const location = parseModelPath(modelPath)
    if (!location || location.type !== modelType) {
      return NextResponse.json(
        { error: 'Invalid modelPath. Must be <modelType>/<id>' },
        { status: 400 }
      )
    }

    // A model to serve must be complete before anything is recorded
    if (setActive) {
      const missing = await missingModelFiles(location)
      if (missing.length > 0) {
        return NextResponse.json(
          { error: 'Model files not found', code: 'MODEL_FILES_MISSING', path: modelPath, missing },
          { status: 404 }
        )
      }
    }

    // Create the new session (inactive; activateSession flags it)
    let [newSession] = await db
      .insert(visionTrainingSessions)
      .values({
        modelType: modelType as ModelType,
        displayName,
        config: config as TrainingConfig,
        datasetInfo: datasetInfo as DatasetInfo,
        result: result as TrainingResult,
        epochHistory: epochHistory as EpochData[],
        modelPath,
        isActive: false,
        notes: notes || null,
        tags: tags || [],
        trainedAt: new Date(),
      })
      .returning()

    if (setActive) {
      try {
        newSession = await activateSession(newSession)
      } catch (error) {
        const answer = activationErrorResponse(error, modelPath)
        if (!answer) throw error
        // Recorded, not served
        return NextResponse.json(
          { ...answer.body, session: serializeSession(newSession) },
          { status: answer.status }
        )
      }
    }

    return NextResponse.json({ session: serializeSession(newSession) }, { status: 201 })
  } catch (error) {
    console.error('Error creating training session:', error)
    return NextResponse.json({ error: 'Failed to create training session' }, { status: 500 })
  }
}, ADMIN_ONLY)
