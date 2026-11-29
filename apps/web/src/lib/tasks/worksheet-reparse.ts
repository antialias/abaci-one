/**
 * Worksheet Re-Parsing Background Task
 *
 * Wraps the LLM-based selective problem re-parsing in a background task for:
 * - Real-time progress streaming via Socket.IO
 * - Survival across page reloads
 * - Event replay for late-joining clients
 * - Database persistence of results
 */

import { eq } from 'drizzle-orm'
import { readFile } from 'fs/promises'
import { join } from 'path'
import sharp from 'sharp'
import { z } from 'zod'
import { db } from '@/db'
import { type ParsingStatus, practiceAttachments } from '@/db/schema/practice-attachments'
import { AiFeature } from '@/lib/ai-usage/features'
import { createUsageRecordingMiddleware } from '@/lib/ai-usage/llm-middleware'
import { createPersistenceMiddleware, LLM_SNAPSHOT_INTERVAL_MS, llm } from '@/lib/llm'
import { prepareImageForLlm } from '@/lib/llm-image'
import { createTask, type TaskHandle } from '../task-manager'
import {
  type BoundingBox,
  CROP_PADDING,
  calculateCropRegion,
  type ParsedProblem,
  type WorksheetParsingResult,
} from '../worksheet-parsing'
import type { WorksheetReparseEvent } from './events'

/**
 * Input for worksheet re-parsing task
 */
export interface WorksheetReparseInput {
  /** Attachment ID for database association */
  attachmentId: string
  /** Player ID for database association */
  playerId: string
  /** Problem indices to re-parse (0-based) */
  problemIndices: number[]
  /** Bounding boxes for each problem (must match problemIndices length) */
  boundingBoxes: BoundingBox[]
  /** Additional context for the LLM */
  additionalContext?: string
  /** Who asked, for AI usage records */
  _userId?: string
}

/**
 * Output from worksheet re-parsing task
 */
export interface WorksheetReparseOutput {
  /** Number of problems successfully re-parsed */
  reparsedCount: number
  /** Indices of problems that were re-parsed */
  reparsedIndices: number[]
  /** Updated parsing result with merged data */
  updatedResult: WorksheetParsingResult
  /** Final status */
  status: ParsingStatus
}

// Schema for single problem re-parse response
const SingleProblemSchema = z.object({
  terms: z
    .array(z.number().int())
    .min(2)
    .max(7)
    .describe(
      'The terms (numbers) in this problem. First term is always positive. ' +
        'Negative numbers indicate subtraction. Example: "45 - 17 + 8" -> [45, -17, 8]'
    ),
  studentAnswer: z
    .number()
    .int()
    .nullable()
    .describe("The student's written answer. null if no answer is visible or answer box is empty."),
  format: z
    .enum(['vertical', 'linear'])
    .describe('Format: "vertical" for stacked column, "linear" for horizontal'),
  termsConfidence: z.number().min(0).max(1).describe('Confidence in terms reading (0-1)'),
  studentAnswerConfidence: z
    .number()
    .min(0)
    .max(1)
    .describe('Confidence in student answer reading (0-1)'),
})

/**
 * Build prompt for single problem parsing
 */
function buildSingleProblemPrompt(additionalContext?: string): string {
  let prompt = `You are analyzing a cropped image showing a SINGLE arithmetic problem from an abacus workbook.

Extract the following from this cropped problem image:
1. The problem terms (numbers being added/subtracted)
2. The student's written answer (if any)
3. The format (vertical or linear)
4. Your confidence in each reading

CRITICAL: MINUS SIGN DETECTION

Minus signs are SMALL but EXTREMELY IMPORTANT. Missing a minus sign completely changes the answer!

**How minus signs appear in VERTICAL problems:**
- A small horizontal dash/line to the LEFT of a number
- May appear as: − (minus), - (hyphen), or a short horizontal stroke
- Often smaller than you expect - LOOK CAREFULLY!
- Sometimes positioned slightly above or below the number's vertical center

**Example - the ONLY difference is that tiny minus sign:**
- NO minus: 45 + 17 + 8 = 70 → terms = [45, 17, 8]
- WITH minus: 45 - 17 + 8 = 36 → terms = [45, -17, 8]

**You MUST examine the LEFT side of each number for minus signs!**

IMPORTANT:
- The first term is always positive
- Negative numbers indicate subtraction (e.g., "45 - 17" has terms [45, -17])
- If no student answer is visible, set studentAnswer to null
- Be precise about handwritten digits - common confusions: 1/7, 4/9, 6/0, 5/8

CONFIDENCE GUIDELINES:
- 0.9-1.0: Clear, unambiguous reading
- 0.7-0.89: Slightly unclear but confident
- 0.5-0.69: Uncertain, could be misread
- Below 0.5: Very uncertain`

  if (additionalContext) {
    prompt += `\n\nADDITIONAL CONTEXT FROM USER:\n${additionalContext}`
  }

  return prompt
}

/**
 * Crop image to bounding box with padding using sharp (server-side).
 */
async function cropToBoundingBox(
  imageBuffer: Buffer,
  box: BoundingBox,
  padding: number = CROP_PADDING
): Promise<Buffer> {
  const metadata = await sharp(imageBuffer).metadata()
  const imageWidth = metadata.width ?? 1
  const imageHeight = metadata.height ?? 1

  const region = calculateCropRegion(box, imageWidth, imageHeight, padding)

  return sharp(imageBuffer)
    .extract({
      left: region.left,
      top: region.top,
      width: region.width,
      height: region.height,
    })
    .toBuffer()
}

/**
 * Start a worksheet re-parsing background task
 */
export async function startWorksheetReparse(input: WorksheetReparseInput): Promise<string> {
  // Validate required fields
  if (!input.attachmentId) {
    throw new Error('Attachment ID is required')
  }
  if (!input.playerId) {
    throw new Error('Player ID is required')
  }
  if (!input.problemIndices || input.problemIndices.length === 0) {
    throw new Error('At least one problem index is required')
  }
  if (input.problemIndices.length !== input.boundingBoxes.length) {
    throw new Error('problemIndices and boundingBoxes must have the same length')
  }

  // Clear any previous error (status will be set on completion)
  await db
    .update(practiceAttachments)
    .set({
      parsingError: null,
    })
    .where(eq(practiceAttachments.id, input.attachmentId))

  return createTask<WorksheetReparseInput, WorksheetReparseOutput, WorksheetReparseEvent>(
    'worksheet-reparse',
    input,
    async (handle, config) => {
      console.log('[WorksheetReparseTask] Handler started for attachment:', config.attachmentId)
      const { attachmentId, playerId, problemIndices, boundingBoxes, additionalContext } = config

      handle.setProgress(5, 'Initializing re-parser...')
      handle.emit({
        type: 'reparse_started',
        attachmentId,
        problemCount: problemIndices.length,
        problemIndices,
      })

      try {
        await runReparse(handle, {
          attachmentId,
          playerId,
          problemIndices,
          boundingBoxes,
          additionalContext,
          _userId: config._userId,
        })
      } catch (error) {
        // Update DB with error
        const errorMessage = error instanceof Error ? error.message : String(error)
        await db
          .update(practiceAttachments)
          .set({
            parsingStatus: 'failed',
            parsingError: errorMessage,
          })
          .where(eq(practiceAttachments.id, attachmentId))
        throw error
      }
    },
    // The owner and the student; re-parsing selected problems does not
    // count against the monthly parsing allowance
    input._userId,
    { playerId: input.playerId }
  )
}

/**
 * Run the re-parsing process
 */
async function runReparse(
  handle: TaskHandle<WorksheetReparseOutput, WorksheetReparseEvent>,
  config: WorksheetReparseInput
): Promise<void> {
  const { attachmentId, playerId, problemIndices, boundingBoxes, additionalContext } = config

  // Get attachment record
  const attachment = await db
    .select()
    .from(practiceAttachments)
    .where(eq(practiceAttachments.id, attachmentId))
    .get()

  if (!attachment) {
    throw new Error('Attachment not found')
  }

  if (!attachment.rawParsingResult) {
    throw new Error('Attachment has not been parsed yet')
  }

  const existingResult = attachment.rawParsingResult as WorksheetParsingResult

  // Read the image file
  const uploadDir = join(process.cwd(), 'data', 'uploads', 'players', playerId)
  const filepath = join(uploadDir, attachment.filename)
  const imageBuffer = await readFile(filepath)

  // Build the prompt
  const prompt = buildSingleProblemPrompt(additionalContext)

  // Usage is recorded per problem call, as worksheet:reparse
  const usageMiddleware = config._userId
    ? [
        createUsageRecordingMiddleware({
          userId: config._userId,
          feature: AiFeature.WORKSHEET_REPARSE,
          backgroundTaskId: handle.id,
        }),
      ]
    : []

  // Process each selected problem
  const reparsedProblems: Array<{
    index: number
    originalProblem: ParsedProblem
    newData: z.infer<typeof SingleProblemSchema>
  }> = []

  for (let i = 0; i < problemIndices.length; i++) {
    // Check for cancellation
    if (handle.isCancelled()) {
      handle.emit({ type: 'cancelled', reason: 'User cancelled' })
      await db
        .update(practiceAttachments)
        .set({ parsingStatus: null, parsingError: null })
        .where(eq(practiceAttachments.id, attachmentId))
      return
    }

    const problemIndex = problemIndices[i]
    const box = boundingBoxes[i]
    const originalProblem = existingResult.problems[problemIndex]

    if (!originalProblem) {
      console.warn(`[WorksheetReparseTask] Problem index ${problemIndex} not found`)
      continue
    }

    // Notify starting this problem
    const progressPercent = 10 + Math.floor((i / problemIndices.length) * 70)
    handle.setProgress(progressPercent, `Analyzing problem ${i + 1} of ${problemIndices.length}...`)
    handle.emit({
      type: 'problem_start',
      problemIndex,
      problemNumber: originalProblem.problemNumber,
      currentIndex: i,
      totalProblems: problemIndices.length,
    })

    try {
      // Crop image to bounding box
      const croppedBuffer = await cropToBoundingBox(imageBuffer, box)
      const croppedDataUrl = await prepareImageForLlm(croppedBuffer)

      // Create per-problem middleware-enhanced client (captures problemIndex in closure)
      const problemLLM = llm.with(
        createPersistenceMiddleware({
          snapshotIntervalMs: LLM_SNAPSHOT_INTERVAL_MS,
          onReasoning: (text, isDelta) => {
            handle.emitTransient({
              type: 'reasoning',
              problemIndex,
              text,
              isDelta,
            } as WorksheetReparseEvent)
          },
          onOutputDelta: (text) => {
            handle.emitTransient({
              type: 'output_delta',
              problemIndex,
              text,
            } as WorksheetReparseEvent)
          },
          onOutputReset: () => {
            handle.emitTransient({ type: 'output_reset', problemIndex } as WorksheetReparseEvent)
          },
          onReasoningSnapshot: (text) => {
            handle.emit({
              type: 'reasoning_snapshot',
              problemIndex,
              text,
            } as WorksheetReparseEvent)
          },
          onOutputSnapshot: (text) => {
            handle.emit({
              type: 'output_snapshot',
              problemIndex,
              text,
            } as WorksheetReparseEvent)
          },
        }),
        ...usageMiddleware
      )

      // Stream the LLM call for this problem
      const llmStream = problemLLM.stream({
        prompt,
        images: [croppedDataUrl],
        schema: SingleProblemSchema,
        reasoning: { effort: 'medium' },
      })

      let problemResult: z.infer<typeof SingleProblemSchema> | null = null

      for await (const event of llmStream) {
        // Check for cancellation during streaming
        if (handle.isCancelled()) {
          handle.emit({ type: 'cancelled', reason: 'User cancelled' })
          await db
            .update(practiceAttachments)
            .set({ parsingStatus: null, parsingError: null })
            .where(eq(practiceAttachments.id, attachmentId))
          return
        }

        // Handle domain-specific events (reasoning/output_delta handled by middleware)
        if (event.type === 'error') {
          handle.emit({
            type: 'problem_error',
            problemIndex,
            message: event.message,
            code: event.code,
          })
        } else if (event.type === 'complete') {
          problemResult = event.data
        }
        // reasoning and output_delta events are handled by middleware
      }

      if (problemResult) {
        reparsedProblems.push({
          index: problemIndex,
          originalProblem,
          newData: problemResult,
        })

        // Notify client this problem is done
        handle.emit({
          type: 'problem_complete',
          problemIndex,
          problemNumber: originalProblem.problemNumber,
          result: problemResult,
          currentIndex: i,
          totalProblems: problemIndices.length,
        })
      }
    } catch (err) {
      console.error(`[WorksheetReparseTask] Failed to re-parse problem ${problemIndex}:`, err)
      handle.emit({
        type: 'problem_error',
        problemIndex,
        message: err instanceof Error ? err.message : 'Unknown error',
      })
      // Continue with other problems
    }
  }

  // Final cancellation check
  if (handle.isCancelled()) {
    handle.emit({ type: 'cancelled', reason: 'User cancelled' })
    await db
      .update(practiceAttachments)
      .set({ parsingStatus: null, parsingError: null })
      .where(eq(practiceAttachments.id, attachmentId))
    return
  }

  handle.setProgress(90, 'Merging results...')

  // Merge results back into existing parsing result
  const adjustedBoxMap = new Map<number, BoundingBox>()
  for (let i = 0; i < problemIndices.length; i++) {
    adjustedBoxMap.set(problemIndices[i], boundingBoxes[i])
  }

  const updatedProblems = [...existingResult.problems]
  for (const { index, originalProblem, newData } of reparsedProblems) {
    const correctAnswer = newData.terms.reduce((a, b) => a + b, 0)
    const userAdjustedBox = adjustedBoxMap.get(index) ?? originalProblem.problemBoundingBox
    updatedProblems[index] = {
      ...originalProblem,
      terms: newData.terms,
      studentAnswer: newData.studentAnswer,
      correctAnswer,
      format: newData.format,
      termsConfidence: newData.termsConfidence,
      studentAnswerConfidence: newData.studentAnswerConfidence,
      problemBoundingBox: userAdjustedBox,
    }
  }

  // Update the parsing result
  const updatedResult: WorksheetParsingResult = {
    ...existingResult,
    problems: updatedProblems,
    overallConfidence:
      updatedProblems.reduce(
        (sum, p) => sum + Math.min(p.termsConfidence, p.studentAnswerConfidence),
        0
      ) / updatedProblems.length,
    needsReview: updatedProblems.some(
      (p) => Math.min(p.termsConfidence, p.studentAnswerConfidence) < 0.7
    ),
  }

  // Save updated result to database
  const status: ParsingStatus = updatedResult.needsReview ? 'needs_review' : 'approved'
  await db
    .update(practiceAttachments)
    .set({
      rawParsingResult: updatedResult,
      confidenceScore: updatedResult.overallConfidence,
      needsReview: updatedResult.needsReview,
      parsingStatus: status,
      parsingError: null,
    })
    .where(eq(practiceAttachments.id, attachmentId))

  handle.emit({
    type: 'reparse_complete',
    reparsedCount: reparsedProblems.length,
    reparsedIndices: reparsedProblems.map((p) => p.index),
    status,
  })

  handle.complete({
    reparsedCount: reparsedProblems.length,
    reparsedIndices: reparsedProblems.map((p) => p.index),
    updatedResult,
    status,
  })
}
