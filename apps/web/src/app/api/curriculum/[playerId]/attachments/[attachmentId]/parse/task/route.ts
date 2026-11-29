/**
 * Background Task API for LLM-powered worksheet parsing
 *
 * POST /api/curriculum/[playerId]/attachments/[attachmentId]/parse/task
 *   - Start parsing as a background task
 *   - Returns a taskId for Socket.IO subscription
 *   - Survives page reloads with event replay
 *
 * GET /api/curriculum/[playerId]/attachments/[attachmentId]/parse/task
 *   - Get task ID for an attachment (if parsing is in progress)
 */

import { eq } from 'drizzle-orm'
import { readFile } from 'fs/promises'
import { NextResponse } from 'next/server'
import { join } from 'path'
import { db } from '@/db'
import { backgroundTasks } from '@/db/schema/background-tasks'
import { practiceAttachments } from '@/db/schema/practice-attachments'
import { withAuth } from '@/lib/auth/withAuth'
import { canPerformAction, isParentOf } from '@/lib/classroom'
import { getEffectiveTierForStudent, getLimitsForTier, getLimitsForUser } from '@/lib/subscription'
import { TaskAllowanceExceededError, usedUpTaskCap } from '@/lib/task-manager'
import { startWorksheetParsing } from '@/lib/tasks/worksheet-parse'
import { worksheetParseAllowance } from '@/lib/tasks/worksheet-parse-allowance'
import { getUserId } from '@/lib/viewer'

/**
 * POST - Start worksheet parsing as a background task
 *
 * Body (optional):
 *   - additionalContext: string - Additional context/hints for the LLM
 *   - preservedBoundingBoxes: Record<number, BoundingBox> - Bounding boxes to preserve
 *
 * Returns:
 *   - taskId: string - ID to subscribe via Socket.IO
 */
export const POST = withAuth(async (request, { userId, params }) => {
  try {
    const { playerId, attachmentId } = (await params) as { playerId: string; attachmentId: string }

    if (!playerId || !attachmentId) {
      return NextResponse.json({ error: 'Player ID and Attachment ID required' }, { status: 400 })
    }

    // Authorization check
    const userId = await getUserId()
    const canParse = await canPerformAction(userId, playerId, 'start-session')
    if (!canParse) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 })
    }

    // Get attachment record
    const attachment = await db
      .select()
      .from(practiceAttachments)
      .where(eq(practiceAttachments.id, attachmentId))
      .get()

    if (!attachment) {
      return NextResponse.json({ error: 'Attachment not found' }, { status: 404 })
    }

    if (attachment.playerId !== playerId) {
      return NextResponse.json({ error: 'Attachment not found' }, { status: 404 })
    }

    // Check if there's already an active task for this attachment
    // The background_tasks table is the source of truth for in-progress tasks
    const runningTasks = await db
      .select()
      .from(backgroundTasks)
      .where(eq(backgroundTasks.status, 'running'))
      .all()
    const existingTask = runningTasks.find((t) => {
      const input = t.input as { attachmentId?: string } | null
      return input?.attachmentId === attachmentId
    })

    if (existingTask) {
      return NextResponse.json({
        taskId: existingTask.id,
        status: 'already_running',
        message: 'Parsing already in progress',
      })
    }

    // Enforce the monthly parsing allowance: the student's, counted whoever
    // scans, and as large as the better of the student's plan (best among
    // the student's parents) and the scanner's own plan (which knows
    // household plans), so nobody scans less than their own plan allows. A
    // scanner who is not a parent (a teacher) is also held to their own
    // plan's number. Parses that did not fail, this month. The count here
    // turns most requests away early; the task's creation checks it again
    // atomically
    const { tier: studentTier } = await getEffectiveTierForStudent(playerId, userId)
    const scannerMax = (await getLimitsForUser(userId)).maxOfflineParsingPerMonth
    const allowance = worksheetParseAllowance({
      studentMax: Math.max(getLimitsForTier(studentTier).maxOfflineParsingPerMonth, scannerMax),
      scannerMax: (await isParentOf(userId, playerId)) ? undefined : scannerMax,
    })
    const usedUp = await usedUpTaskCap('worksheet-parse', { userId, playerId }, allowance)
    if (usedUp) return parsingLimitReached(usedUp.max, usedUp.used)

    // Parse request body
    let additionalContext: string | undefined
    let preservedBoundingBoxes:
      | Record<number, { x: number; y: number; width: number; height: number }>
      | undefined
    try {
      const body = await request.json()
      additionalContext = body?.additionalContext
      preservedBoundingBoxes = body?.preservedBoundingBoxes
    } catch {
      // No body or invalid JSON is fine
    }

    // Read the image file
    const uploadDir = join(process.cwd(), 'data', 'uploads', 'players', playerId)
    const filepath = join(uploadDir, attachment.filename)
    const imageBuffer = await readFile(filepath)
    const base64Image = imageBuffer.toString('base64')
    const mimeType = attachment.mimeType || 'image/jpeg'
    const imageDataUrl = `data:${mimeType};base64,${base64Image}`

    // Start the background task
    console.log('[ParseTaskAPI] Starting worksheet parsing task for attachment:', attachmentId)
    let taskId: string
    try {
      taskId = await startWorksheetParsing(
        {
          imageDataUrl,
          attachmentId,
          playerId,
          promptOptions: additionalContext ? { additionalContext } : undefined,
          preservedBoundingBoxes,
          _userId: userId,
        },
        allowance
      )
    } catch (error) {
      if (error instanceof TaskAllowanceExceededError) {
        return parsingLimitReached(error.max, error.max)
      }
      throw error
    }
    console.log('[ParseTaskAPI] Task created with ID:', taskId)

    return NextResponse.json({
      taskId,
      status: 'started',
      message: 'Parsing task started',
    })
  } catch (error) {
    console.error('Error starting parse task:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to start parsing' },
      { status: 500 }
    )
  }
})

/** The 403 the client shows as the monthly limit (with the upgrade). */
function parsingLimitReached(limit: number, count: number) {
  return NextResponse.json(
    { error: 'Monthly parsing limit reached', code: 'PARSING_LIMIT_REACHED', limit, count },
    { status: 403 }
  )
}

/**
 * GET - Get active task ID for an attachment
 */
export const GET = withAuth(async (_request, { params }) => {
  try {
    const { playerId, attachmentId } = (await params) as { playerId: string; attachmentId: string }

    if (!playerId || !attachmentId) {
      return NextResponse.json({ error: 'Player ID and Attachment ID required' }, { status: 400 })
    }

    // Authorization check
    const userId = await getUserId()
    const canView = await canPerformAction(userId, playerId, 'view')
    if (!canView) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 })
    }

    // Find active task for this attachment
    const tasks = await db
      .select()
      .from(backgroundTasks)
      .where(eq(backgroundTasks.type, 'worksheet-parse'))
      .all()

    const activeTask = tasks.find((t) => {
      if (t.status !== 'running' && t.status !== 'pending') return false
      const input = t.input as { attachmentId?: string } | null
      return input?.attachmentId === attachmentId
    })

    if (activeTask) {
      return NextResponse.json({
        taskId: activeTask.id,
        status: activeTask.status,
        progress: activeTask.progress,
        progressMessage: activeTask.progressMessage,
      })
    }

    return NextResponse.json({
      taskId: null,
      status: 'none',
      message: 'No active parsing task',
    })
  } catch (error) {
    console.error('Error getting parse task:', error)
    return NextResponse.json({ error: 'Failed to get task status' }, { status: 500 })
  }
})
