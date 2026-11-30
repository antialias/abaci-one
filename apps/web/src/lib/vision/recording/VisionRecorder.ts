import { createId } from '@paralleldrive/cuid2'
import { eq, inArray, lt } from 'drizzle-orm'
import type { Dirent } from 'fs'
import { lstat, mkdir, readdir, rm, rmdir, stat, writeFile } from 'fs/promises'
import path from 'path'
import { db } from '@/db'
import {
  type NewVisionProblemVideo,
  type VisionProblemVideoStatus,
  visionProblemVideos,
} from '@/db/schema/vision-problem-videos'
import { VideoEncoder } from './VideoEncoder'

/**
 * Frame data received from vision-frame socket events
 */
export interface VisionFrame {
  sessionId: string
  imageData: string // base64 JPEG
  detectedValue: number | null
  confidence: number
  timestamp: number // Unix timestamp in ms
}

/**
 * Problem marker data (without offsetMs, which is calculated)
 */
export interface ProblemMarkerInput {
  problemNumber: number
  partIndex: number
  eventType: 'problem-shown' | 'answer-submitted' | 'feedback-shown'
  isCorrect?: boolean
  /** Epoch number: 0 = initial pass, 1-2 = retry epochs */
  epochNumber: number
  /** Attempt number within the epoch (1-indexed) */
  attemptNumber: number
  /** Whether this is a retry (epoch > 0) */
  isRetry: boolean
  /** Whether this is a manual redo (student clicked on completed problem) */
  isManualRedo: boolean
  /** Unique slot ID tying this recording to the specific problem slot (same ID used in answer validation) */
  slotId: string
  /** Problem data sent with 'problem-shown' markers (avoids relying on stale practice state) */
  problem?: { terms: number[]; answer: number }
}

/**
 * Practice state data for metadata capture
 */
export interface PracticeStateInput {
  currentProblem: { terms: number[]; answer: number }
  phase: 'problem' | 'feedback' | 'tutorial'
  /** The answer as typed: the broadcast's `answerText` (practice-kinds K5b) */
  answerText: string
  isCorrect: boolean | null
}

/**
 * Snapshot of practice state for metadata capture
 */
interface PracticeStateSnapshot {
  problem: { terms: number[]; answer: number } | null
  answerText: string
  phase: 'problem' | 'feedback'
  isCorrect: boolean | null
}

/**
 * Metadata entry for a single frame
 */
export interface ProblemMetadataEntry {
  /** Timestamp in ms from video start */
  t: number
  /** Detected abacus value from vision */
  detectedValue: number | null
  /** Detection confidence 0-1 */
  confidence: number
  /**
   * The answer as typed (the broadcast's `answerText`, K5b). Stored in the
   * recording's metadata file under this name, which recordings already on
   * disk use; `ProblemVideoPlayer` reads it.
   */
  studentAnswer: string
  /** Current phase */
  phase: 'problem' | 'feedback'
  /** Whether answer is correct (only in feedback phase) */
  isCorrect?: boolean
}

/**
 * Full metadata for a problem video
 */
export interface ProblemMetadata {
  /** Unique slot ID matching the session plan's problem slot */
  slotId: string
  /** Problem details */
  problem: { terms: number[]; answer: number }
  /** Time-coded entries */
  entries: ProblemMetadataEntry[]
  /** Duration in ms */
  durationMs: number
  /** Total frames */
  frameCount: number
  /** Final result */
  isCorrect: boolean | null
}

/**
 * Recording state for a single problem within a session
 */
interface ProblemRecording {
  videoId: string
  problemNumber: number
  partIndex: number
  /** Unique slot ID matching the session plan's problem slot */
  slotId: string
  /** Epoch number: 0 = initial pass, 1-2 = retry epochs */
  epochNumber: number
  /** Attempt number within the epoch (1-indexed) */
  attemptNumber: number
  /** Whether this is a retry (epoch > 0) */
  isRetry: boolean
  /** Whether this is a manual redo (student clicked on completed problem) */
  isManualRedo: boolean
  framesDir: string
  frameCount: number
  startedAt: Date
  lastFrameAt: Date
  isCorrect?: boolean
  /** Problem details from the marker (not from stale state) */
  problem: { terms: number[]; answer: number } | null
  /** Metadata entries for this problem */
  metadata: ProblemMetadataEntry[]
}

/**
 * Recording session state - tracks active session and current problem
 */
interface RecordingSession {
  sessionId: string
  playerId: string
  sessionStartedAt: Date
  currentProblem: ProblemRecording | null
  /** Latest practice state for metadata capture */
  latestPracticeState: PracticeStateSnapshot
}

/**
 * Configuration for the VisionRecorder
 */
export interface VisionRecorderConfig {
  /** Base directory for storing recordings (default: data/uploads/vision-recordings) */
  uploadDir: string
  /** Target frames per second (default: 5) */
  targetFps: number
  /** Maximum frame age in ms before dropping (default: 200) */
  maxFrameAgeMs: number
  /** Recording retention period in days (default: 7) */
  retentionDays: number
  /** Size of the ring buffer for live DVR in seconds (default: 60) */
  dvrBufferSeconds: number
}

/** At most one expired-recordings cleanup per process per this interval */
const CLEANUP_MIN_INTERVAL_MS = 60 * 60 * 1000
/** Rows per DELETE ... WHERE id IN (...) (well under SQLite's variable limit) */
const CLEANUP_DELETE_BATCH = 500

/** Whether a path exists; any error other than "not there" is thrown */
async function pathExists(p: string): Promise<boolean> {
  try {
    await stat(p)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

/** One plain path segment: no separators, not "." or "..", not empty */
function isPlainSegment(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    name.length > 0 &&
    name !== '.' &&
    name !== '..' &&
    !/[/\\\0]/.test(name) &&
    path.basename(name) === name
  )
}

/** Whether a resolved path lies strictly inside a resolved folder */
function isInside(target: string, dir: string): boolean {
  return target.startsWith(dir + path.sep)
}

const DEFAULT_CONFIG: VisionRecorderConfig = {
  uploadDir: 'data/uploads/vision-recordings',
  targetFps: 5,
  maxFrameAgeMs: 200,
  retentionDays: 7,
  dvrBufferSeconds: 60,
}

/**
 * Current problem info for DVR scrubbing
 */
interface CurrentProblemInfo {
  problemNumber: number
  startMs: number // Offset from session start
}

/**
 * Callback for when a problem video is ready
 */
export type VideoReadyCallback = (data: {
  sessionId: string
  problemNumber: number
  durationMs: number
  videoUrl: string
}) => void

/**
 * Callback for when a problem video encoding fails
 */
export type VideoFailedCallback = (data: {
  sessionId: string
  problemNumber: number
  error: string
}) => void

/**
 * VisionRecorder - Server-side service for recording vision frames during practice sessions.
 *
 * Records frames per-problem (not per-session), allowing:
 * - Incremental encoding as each problem completes
 * - Direct access to individual problem videos
 * - Click on any problem in observer nav to see that problem's video
 *
 * Usage:
 *   const recorder = VisionRecorder.getInstance()
 *   recorder.startSession(sessionId, playerId)
 *   recorder.addFrame(frameData)
 *   recorder.onProblemMarker(sessionId, marker) // Triggers encoding on problem transitions
 *   await recorder.stopSession(sessionId)
 */
export class VisionRecorder {
  private static instance: VisionRecorder | null = null

  private config: VisionRecorderConfig
  private activeSessions: Map<string, RecordingSession> = new Map()
  private frameTimestamps: Map<string, number[]> = new Map() // For FPS tracking
  private dvrBuffers: Map<string, VisionFrame[]> = new Map() // Ring buffer for DVR
  private currentProblemInfo: Map<string, CurrentProblemInfo> = new Map() // For per-problem DVR scrubbing

  // Callbacks for notifying observers when videos are ready
  private onVideoReady: VideoReadyCallback | null = null
  private onVideoFailed: VideoFailedCallback | null = null

  // Expired-recordings cleanup state (see cleanupExpiredRecordingsInBackground)
  private cleanupRunning = false
  private lastCleanupAt = 0

  private constructor(config: Partial<VisionRecorderConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config }
  }

  /**
   * Get the singleton instance
   */
  static getInstance(config?: Partial<VisionRecorderConfig>): VisionRecorder {
    if (!VisionRecorder.instance) {
      VisionRecorder.instance = new VisionRecorder(config)
    }
    return VisionRecorder.instance
  }

  /**
   * Reset the singleton (for testing)
   */
  static resetInstance(): void {
    VisionRecorder.instance = null
  }

  /**
   * Set callback for when a problem video is ready
   */
  setVideoReadyCallback(callback: VideoReadyCallback): void {
    this.onVideoReady = callback
  }

  /**
   * Set callback for when a problem video encoding fails
   */
  setVideoFailedCallback(callback: VideoFailedCallback): void {
    this.onVideoFailed = callback
  }

  /**
   * Start recording session for a practice session.
   * Does NOT create any directories yet - those are created per-problem.
   */
  startSession(sessionId: string, playerId: string): void {
    // Check if already recording
    if (this.activeSessions.has(sessionId)) {
      console.log(`[VisionRecorder] Already recording session ${sessionId}`)
      return
    }

    const now = new Date()

    // Initialize session state (no current problem yet)
    const session: RecordingSession = {
      sessionId,
      playerId,
      sessionStartedAt: now,
      currentProblem: null,
      latestPracticeState: {
        problem: null,
        answerText: '',
        phase: 'problem',
        isCorrect: null,
      },
    }

    this.activeSessions.set(sessionId, session)
    this.frameTimestamps.set(sessionId, [])
    this.dvrBuffers.set(sessionId, [])

    console.log(`[VisionRecorder] Started session for ${sessionId}`)
  }

  /**
   * Update practice state for metadata capture.
   * Called when practice-state socket event is received.
   *
   * IMPORTANT: This captures metadata even when no video frames are being recorded.
   * This ensures we have a record of student answers for all problems.
   */
  onPracticeState(sessionId: string, state: PracticeStateInput): void {
    const session = this.activeSessions.get(sessionId)
    if (!session) {
      return
    }

    const prevState = session.latestPracticeState

    // Update latest practice state snapshot
    session.latestPracticeState = {
      problem: state.currentProblem,
      answerText: state.answerText,
      phase: state.phase === 'tutorial' ? 'problem' : state.phase,
      isCorrect: state.isCorrect,
    }

    // If we have a current problem recording and no problem details yet, capture them
    if (session.currentProblem && !session.currentProblem.problem && state.currentProblem) {
      session.currentProblem.problem = state.currentProblem
    }

    // Add metadata entry when state changes (even without video frames)
    // This ensures we capture student input regardless of camera status
    const problem = session.currentProblem
    if (problem) {
      const stateChanged =
        prevState.answerText !== state.answerText ||
        prevState.phase !== (state.phase === 'tutorial' ? 'problem' : state.phase) ||
        prevState.isCorrect !== state.isCorrect

      if (stateChanged) {
        const now = Date.now()
        const tFromProblemStart = now - problem.startedAt.getTime()
        const phase = state.phase === 'tutorial' ? 'problem' : state.phase

        const metadataEntry: ProblemMetadataEntry = {
          t: tFromProblemStart,
          detectedValue: null, // No frame data
          confidence: 0,
          studentAnswer: state.answerText,
          phase,
          ...(phase === 'feedback' && state.isCorrect !== null
            ? { isCorrect: state.isCorrect }
            : {}),
        }
        problem.metadata.push(metadataEntry)
      }
    }
  }

  /**
   * Handle problem marker - this is the key method for per-problem recording.
   *
   * When 'problem-shown' is received:
   * - Finalize and encode the previous problem (if any)
   * - Start recording for the new problem
   *
   * When 'answer-submitted' is received:
   * - Store the correctness for the current problem
   */
  async onProblemMarker(sessionId: string, marker: ProblemMarkerInput): Promise<void> {
    const session = this.activeSessions.get(sessionId)
    if (!session) {
      console.warn(`[VisionRecorder] Cannot add marker - no session for ${sessionId}`)
      return
    }

    const offsetMs = Date.now() - session.sessionStartedAt.getTime()

    // Track current problem for DVR scrubbing
    if (marker.eventType === 'problem-shown') {
      this.currentProblemInfo.set(sessionId, {
        problemNumber: marker.problemNumber,
        startMs: offsetMs,
      })

      // If there was a previous problem being recorded, finalize and encode it
      if (session.currentProblem) {
        console.log(
          `[VisionRecorder] Problem ${session.currentProblem.problemNumber} ended, starting encoding`
        )
        await this.finalizeProblem(session)
      }

      // Start recording for the new problem
      await this.startProblemRecording(
        session,
        marker.problemNumber,
        marker.partIndex,
        marker.epochNumber,
        marker.attemptNumber,
        marker.isRetry,
        marker.isManualRedo,
        marker.problem ?? null,
        marker.slotId
      )

      console.log(
        `[VisionRecorder] Problem ${marker.problemNumber} started at offset ${offsetMs}ms for session ${sessionId}`
      )
    } else if (marker.eventType === 'answer-submitted') {
      // Store correctness on the current problem
      if (session.currentProblem) {
        session.currentProblem.isCorrect = marker.isCorrect
        console.log(
          `[VisionRecorder] Problem ${marker.problemNumber} answered: ${marker.isCorrect ? 'correct' : 'incorrect'}`
        )
      }
    }
  }

  /**
   * Start recording for a specific problem
   */
  private async startProblemRecording(
    session: RecordingSession,
    problemNumber: number,
    partIndex: number,
    epochNumber: number,
    attemptNumber: number,
    isRetry: boolean,
    isManualRedo: boolean,
    problem: { terms: number[]; answer: number } | null,
    slotId: string
  ): Promise<void> {
    const videoId = createId()
    // New filename pattern: problem_NNN_eX_aY.mp4
    const baseName = `problem_${problemNumber.toString().padStart(3, '0')}_e${epochNumber}_a${attemptNumber}`
    const filename = `${baseName}.mp4`
    const framesDir = path.join(
      this.config.uploadDir,
      session.playerId,
      session.sessionId,
      `${baseName}.frames`
    )
    const now = new Date()
    const expiresAt = new Date(now.getTime() + this.config.retentionDays * 24 * 60 * 60 * 1000)

    // Create frames directory
    await mkdir(framesDir, { recursive: true })

    // Create database record
    const newVideo: NewVisionProblemVideo = {
      id: videoId,
      sessionId: session.sessionId,
      playerId: session.playerId,
      problemNumber,
      partIndex,
      epochNumber,
      attemptNumber,
      isRetry,
      isManualRedo,
      filename,
      startedAt: now,
      expiresAt,
      status: 'recording',
    }

    await db.insert(visionProblemVideos).values(newVideo)

    // Update session's current problem
    session.currentProblem = {
      videoId,
      problemNumber,
      partIndex,
      slotId,
      epochNumber,
      attemptNumber,
      isRetry,
      isManualRedo,
      framesDir,
      frameCount: 0,
      startedAt: now,
      lastFrameAt: now,
      problem: problem ?? session.latestPracticeState.problem, // Prefer marker data over potentially stale state
      metadata: [],
    }

    console.log(
      `[VisionRecorder] Started problem ${problemNumber} (e${epochNumber}/a${attemptNumber}) recording: ${videoId} -> ${framesDir}`
    )
  }

  /**
   * Finalize the current problem and trigger encoding
   *
   * IMPORTANT: Metadata is always written, even if there are no video frames.
   * This ensures we have a record of student answers for all problems.
   */
  private async finalizeProblem(session: RecordingSession): Promise<void> {
    const problem = session.currentProblem
    if (!problem) return

    const endedAt = new Date()
    const durationMs = endedAt.getTime() - problem.startedAt.getTime()
    const avgFps = problem.frameCount > 0 ? (problem.frameCount / durationMs) * 1000 : 0
    const hasVideo = problem.frameCount > 0

    // Determine initial status based on whether we have video frames
    const initialStatus: VisionProblemVideoStatus = hasVideo ? 'processing' : 'no_video'

    // Update database record
    await db
      .update(visionProblemVideos)
      .set({
        status: initialStatus,
        endedAt,
        durationMs,
        frameCount: problem.frameCount,
        avgFps,
        isCorrect: problem.isCorrect,
      })
      .where(eq(visionProblemVideos.id, problem.videoId))

    // Write metadata JSON - ALWAYS, even without video frames
    // This ensures we capture student answers for playback/review
    if (problem.problem || problem.metadata.length > 0) {
      const metadata: ProblemMetadata = {
        slotId: problem.slotId,
        problem: problem.problem ?? { terms: [], answer: 0 }, // Fallback if problem details weren't captured
        entries: problem.metadata,
        durationMs,
        frameCount: problem.frameCount,
        isCorrect: problem.isCorrect ?? null,
      }

      // Match the new filename pattern: problem_NNN_eX_aY.meta.json
      const baseName = `problem_${problem.problemNumber.toString().padStart(3, '0')}_e${problem.epochNumber}_a${problem.attemptNumber}`
      const metadataPath = path.join(
        this.config.uploadDir,
        session.playerId,
        session.sessionId,
        `${baseName}.meta.json`
      )

      try {
        // Ensure directory exists (may not exist if no frames were captured)
        const dir = path.dirname(metadataPath)
        await mkdir(dir, { recursive: true })

        await writeFile(metadataPath, JSON.stringify(metadata, null, 2))
        console.log(
          `[VisionRecorder] Wrote metadata for problem ${problem.problemNumber}: ${problem.metadata.length} entries (${hasVideo ? 'with video' : 'no video'})`
        )
      } catch (error) {
        console.error(
          `[VisionRecorder] Failed to write metadata for problem ${problem.problemNumber}:`,
          error
        )
      }
    }

    console.log(
      `[VisionRecorder] Finalized problem ${problem.problemNumber}: ${problem.frameCount} frames, ${(durationMs / 1000).toFixed(1)}s, ${avgFps.toFixed(1)} fps`
    )

    // Clear current problem
    session.currentProblem = null

    // A problem's recording was saved (video or not): a good moment to drop
    // expired ones (throttled, in the background)
    this.cleanupExpiredRecordingsInBackground()

    // Only trigger encoding if we have frames
    if (hasVideo) {
      this.encodeProblemVideo(problem.videoId, session.sessionId, problem.problemNumber).catch(
        (error) => {
          console.error(
            `[VisionRecorder] Encoding failed for problem ${problem.problemNumber}:`,
            error
          )
        }
      )
    } else {
      // Clean up the empty frames directory if it exists
      try {
        await rm(problem.framesDir, { recursive: true, force: true })
      } catch {
        // Ignore if directory doesn't exist
      }
    }
  }

  /**
   * Add a frame to the current problem's recording.
   * Handles frame rate limiting and DVR buffer management.
   */
  async addFrame(frame: VisionFrame): Promise<boolean> {
    const session = this.activeSessions.get(frame.sessionId)
    if (!session) {
      return false
    }

    const now = Date.now()
    const frameAge = now - frame.timestamp

    // Drop stale frames
    if (frameAge > this.config.maxFrameAgeMs) {
      console.log(`[VisionRecorder] Dropping stale frame (${frameAge}ms old)`)
      return false
    }

    // Check frame rate
    const timestamps = this.frameTimestamps.get(frame.sessionId) || []
    const recentTimestamps = timestamps.filter((t) => now - t < 1000)

    if (recentTimestamps.length >= this.config.targetFps) {
      // At target FPS, drop frame
      return false
    }

    // Add to DVR buffer (ring buffer) - always, regardless of problem recording
    const dvrBuffer = this.dvrBuffers.get(frame.sessionId) || []
    dvrBuffer.push(frame)

    // Calculate max DVR buffer size based on FPS
    const maxDvrFrames = this.config.dvrBufferSeconds * this.config.targetFps
    while (dvrBuffer.length > maxDvrFrames) {
      dvrBuffer.shift()
    }
    this.dvrBuffers.set(frame.sessionId, dvrBuffer)

    // Save frame to disk (only if we have a current problem)
    const problem = session.currentProblem
    if (!problem) {
      // No current problem - frame goes to DVR buffer only, not saved to disk
      recentTimestamps.push(now)
      this.frameTimestamps.set(frame.sessionId, recentTimestamps)
      return true
    }

    // Save frame to problem's frames directory
    const frameNumber = problem.frameCount.toString().padStart(6, '0')
    const framePath = path.join(problem.framesDir, `frame_${frameNumber}.jpg`)

    try {
      // Remove data URL prefix if present
      const base64Data = frame.imageData.replace(/^data:image\/\w+;base64,/, '')
      const buffer = Buffer.from(base64Data, 'base64')
      await writeFile(framePath, buffer)

      // Calculate timestamp relative to problem start (for metadata)
      const tFromProblemStart = frame.timestamp - problem.startedAt.getTime()

      // Create metadata entry combining frame data with latest practice state
      const metadataEntry: ProblemMetadataEntry = {
        t: tFromProblemStart,
        detectedValue: frame.detectedValue,
        confidence: frame.confidence,
        studentAnswer: session.latestPracticeState.answerText,
        phase: session.latestPracticeState.phase,
        ...(session.latestPracticeState.phase === 'feedback' &&
        session.latestPracticeState.isCorrect !== null
          ? { isCorrect: session.latestPracticeState.isCorrect }
          : {}),
      }
      problem.metadata.push(metadataEntry)

      problem.frameCount++
      problem.lastFrameAt = new Date(frame.timestamp)

      // Update FPS tracking
      recentTimestamps.push(now)
      this.frameTimestamps.set(frame.sessionId, recentTimestamps)

      return true
    } catch (error) {
      console.error(`[VisionRecorder] Error saving frame:`, error)
      return false
    }
  }

  /**
   * Stop recording session.
   * Finalizes and encodes the current problem (if any).
   */
  async stopSession(sessionId: string): Promise<void> {
    const session = this.activeSessions.get(sessionId)
    if (!session) {
      console.log(`[VisionRecorder] No active session for ${sessionId}`)
      return
    }

    // Finalize the current problem (the last one)
    if (session.currentProblem) {
      console.log(
        `[VisionRecorder] Session ending, finalizing problem ${session.currentProblem.problemNumber}`
      )
      await this.finalizeProblem(session)
    }

    // Clean up in-memory state
    this.activeSessions.delete(sessionId)
    this.frameTimestamps.delete(sessionId)
    this.dvrBuffers.delete(sessionId)
    this.currentProblemInfo.delete(sessionId)

    console.log(`[VisionRecorder] Stopped session ${sessionId}`)
  }

  /**
   * Encode a problem's frames into MP4 video.
   */
  private async encodeProblemVideo(
    videoId: string,
    sessionId: string,
    problemNumber: number
  ): Promise<void> {
    // Get video record from database
    const video = await db.query.visionProblemVideos.findFirst({
      where: eq(visionProblemVideos.id, videoId),
    })

    if (!video) {
      console.error(`[VisionRecorder] Video ${videoId} not found`)
      return
    }

    // Derive framesDir from filename (e.g., problem_001_e0_a1.mp4 -> problem_001_e0_a1.frames)
    const baseName = video.filename.replace('.mp4', '')
    const framesDir = path.join(
      this.config.uploadDir,
      video.playerId,
      video.sessionId,
      `${baseName}.frames`
    )
    const outputPath = path.join(
      this.config.uploadDir,
      video.playerId,
      video.sessionId,
      video.filename
    )

    try {
      // Check if ffmpeg is available
      const ffmpegAvailable = await VideoEncoder.isAvailable()
      if (!ffmpegAvailable) {
        console.error('[VisionRecorder] ffmpeg not available, cannot encode video')
        // Mark as failed - ffmpeg is required for video encoding
        await db
          .update(visionProblemVideos)
          .set({
            status: 'failed',
            processingError: 'ffmpeg not available on server',
          })
          .where(eq(visionProblemVideos.id, videoId))

        // Notify observers of failure
        if (this.onVideoFailed) {
          this.onVideoFailed({
            sessionId,
            problemNumber,
            error: 'ffmpeg not available on server',
          })
        }
        return
      }

      // Encode frames to MP4
      const result = await VideoEncoder.encode({
        framesDir,
        outputPath,
        fps: this.config.targetFps,
        quality: 23, // Good balance of quality and size
        preset: 'fast', // Faster encoding, slightly larger file
      })

      if (!result.success) {
        throw new Error(result.error || 'Encoding failed')
      }

      // Update database with encoding results
      await db
        .update(visionProblemVideos)
        .set({
          status: 'ready',
          fileSize: result.fileSize,
        })
        .where(eq(visionProblemVideos.id, videoId))

      console.log(
        `[VisionRecorder] Encoded problem ${problemNumber}: ${(result.fileSize! / 1024).toFixed(1)} KB`
      )

      // Notify observers that video is ready
      if (this.onVideoReady) {
        this.onVideoReady({
          sessionId,
          problemNumber,
          durationMs: video.durationMs || 0,
          videoUrl: `/api/curriculum/${video.playerId}/sessions/${video.sessionId}/problems/${problemNumber}/video`,
        })
      }

      // Clean up frame files after successful encoding
      await VideoEncoder.cleanupFrames(framesDir)
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error'
      console.error(`[VisionRecorder] Encoding failed for problem ${problemNumber}:`, errorMessage)

      await db
        .update(visionProblemVideos)
        .set({
          status: 'failed',
          processingError: errorMessage,
        })
        .where(eq(visionProblemVideos.id, videoId))

      // Notify observers of failure
      if (this.onVideoFailed) {
        this.onVideoFailed({
          sessionId,
          problemNumber,
          error: errorMessage,
        })
      }
    }
  }

  /**
   * Get a frame from the DVR buffer for scrub-back.
   * @param sessionId The session to get the frame from
   * @param offsetMs Offset from session start
   */
  getDvrFrame(sessionId: string, offsetMs: number): VisionFrame | null {
    const dvrBuffer = this.dvrBuffers.get(sessionId)
    const session = this.activeSessions.get(sessionId)

    if (!dvrBuffer || !session || dvrBuffer.length === 0) {
      return null
    }

    // Calculate target timestamp
    const targetTimestamp = session.sessionStartedAt.getTime() + offsetMs

    // Find closest frame
    let closestFrame = dvrBuffer[0]
    let closestDiff = Math.abs(closestFrame.timestamp - targetTimestamp)

    for (const frame of dvrBuffer) {
      const diff = Math.abs(frame.timestamp - targetTimestamp)
      if (diff < closestDiff) {
        closestFrame = frame
        closestDiff = diff
      }
    }

    return closestFrame
  }

  /**
   * Get DVR buffer info for a session, including current problem boundaries
   */
  getDvrBufferInfo(sessionId: string): {
    availableFromMs: number
    availableToMs: number
    currentProblemStartMs: number | null
    currentProblemNumber: number | null
  } | null {
    const dvrBuffer = this.dvrBuffers.get(sessionId)
    const session = this.activeSessions.get(sessionId)

    if (!dvrBuffer || !session || dvrBuffer.length === 0) {
      return null
    }

    const startOffset = dvrBuffer[0].timestamp - session.sessionStartedAt.getTime()
    const endOffset = dvrBuffer[dvrBuffer.length - 1].timestamp - session.sessionStartedAt.getTime()
    const problemInfo = this.currentProblemInfo.get(sessionId)

    return {
      availableFromMs: startOffset,
      availableToMs: endOffset,
      currentProblemStartMs: problemInfo?.startMs ?? null,
      currentProblemNumber: problemInfo?.problemNumber ?? null,
    }
  }

  /**
   * Check if a session is currently being recorded
   */
  isRecording(sessionId: string): boolean {
    return this.activeSessions.has(sessionId)
  }

  /**
   * Get list of available problem videos for a session
   */
  async getSessionVideos(
    sessionId: string
  ): Promise<Array<{ problemNumber: number; status: string; durationMs: number | null }>> {
    const videos = await db.query.visionProblemVideos.findMany({
      where: eq(visionProblemVideos.sessionId, sessionId),
      orderBy: (table, { asc }) => [asc(table.problemNumber)],
    })

    return videos.map((v) => ({
      problemNumber: v.problemNumber,
      status: v.status,
      durationMs: v.durationMs,
    }))
  }

  /**
   * Run cleanupExpiredRecordings in the background, at most once an hour per
   * server process and never twice at once. Called at server start and when a
   * problem's recording is saved; errors are logged and swallowed. No timer: a quiet
   * server simply cleans up at its next start or next recording.
   */
  cleanupExpiredRecordingsInBackground(): void {
    const now = Date.now()
    if (this.cleanupRunning || now - this.lastCleanupAt < CLEANUP_MIN_INTERVAL_MS) return
    this.cleanupRunning = true
    this.lastCleanupAt = now
    this.cleanupExpiredRecordings()
      .catch((error) => {
        console.error('[VisionRecorder] Expired-recordings cleanup failed:', error)
      })
      .finally(() => {
        this.cleanupRunning = false
      })
  }

  /**
   * Delete recordings past their expiry, in two passes.
   *
   * Rows pass: for each row past expires_at (retentionDays after its problem
   * started), the video, its frames folder and its metadata file, then the
   * database rows, then the session and player folders if they are left
   * empty. Rows of any status go, including ones stuck in 'recording' (their
   * frames folder goes with them). Work is per session folder: a session
   * with no folder on disk costs no file calls, and rows are deleted in
   * bulk. A row whose files could not be removed is kept for the next run.
   *
   * Disk pass: session folders whose rows are already gone (deleting a
   * practice session cascades its rows away and leaves its files). After the
   * rows pass, an uploadDir/<player>/<session> folder is removed whole only
   * when no row in vision_problem_videos has that session id AND the folder
   * and every entry directly in it were last modified more than
   * retentionDays ago; a folder that still has rows is left to the rows
   * pass. The age rule covers a session whose first row is being inserted
   * while we look: a problem's frames folder is created in the session
   * folder just before its row, so that folder is recent. The folder itself
   * is stat'ed before its entries are read (it may be on NFS), and whether
   * this process is recording the session is checked again just before the
   * removal. Then player folders left empty go, and so does an empty player
   * folder that is itself older than retentionDays (a recent empty one may
   * be about to get its session folder). A folder that cannot be read is
   * kept for the next run; one that vanished mid-pass (another replica
   * removed it) is simply skipped.
   *
   * Both passes skip sessions this process is recording. Several replicas
   * running this at once is harmless: removing a missing file or deleting a
   * gone row does nothing.
   *
   * Nothing outside uploadDir/<player>/<session> is ever touched: a row whose
   * player id, session id or file name is not one plain path segment is
   * deleted from the database without touching the disk, and the disk pass
   * only enters real folders (never a symlink) with plain names. If uploadDir
   * itself is missing (wrong working directory, missing mount) nothing is
   * deleted at all. One summary line is logged per run.
   *
   * @returns how many rows were deleted (folders removed by the disk pass
   *   are in the summary line)
   */
  async cleanupExpiredRecordings(now: Date = new Date()): Promise<number> {
    const uploadDir = path.resolve(this.config.uploadDir)
    let uploadDirExists: boolean
    try {
      uploadDirExists = await pathExists(uploadDir)
    } catch {
      uploadDirExists = false
    }
    if (!uploadDirExists) {
      console.error(
        `[VisionRecorder] Recordings folder ${uploadDir} not found; expired-recordings cleanup skipped, nothing deleted`
      )
      return 0
    }

    const expired = await db
      .select({
        id: visionProblemVideos.id,
        playerId: visionProblemVideos.playerId,
        sessionId: visionProblemVideos.sessionId,
        filename: visionProblemVideos.filename,
      })
      .from(visionProblemVideos)
      .where(lt(visionProblemVideos.expiresAt, now))

    const deletableIds: string[] = []
    const kept = { filesNotRemoved: 0, folderUnreadable: 0 }
    let firstError: unknown = null
    let unsafe = 0

    // Group by session folder; rows with an unsafe path go from the db only
    const sessionGroups = new Map<string, typeof expired>()
    for (const video of expired) {
      // Never touch a session this process is still recording
      if (this.activeSessions.has(video.sessionId)) continue
      if (
        !isPlainSegment(video.playerId) ||
        !isPlainSegment(video.sessionId) ||
        !isPlainSegment(video.filename)
      ) {
        unsafe++
        console.warn(
          `[VisionRecorder] Expired video ${video.id} has an unsafe path; deleting its row without touching the disk`
        )
        deletableIds.push(video.id)
        continue
      }
      const key = path.join(video.playerId, video.sessionId)
      const group = sessionGroups.get(key)
      if (group) group.push(video)
      else sessionGroups.set(key, [video])
    }

    const playerDirs = new Set<string>()

    for (const [key, videos] of sessionGroups) {
      const sessionDir = path.resolve(uploadDir, key)
      let onDisk: boolean
      try {
        onDisk = await pathExists(sessionDir)
      } catch (error) {
        kept.folderUnreadable += videos.length
        firstError ??= error
        continue
      }
      if (!onDisk) {
        // Nothing on disk for this session (most rows: no video was recorded)
        for (const video of videos) deletableIds.push(video.id)
        continue
      }

      for (const video of videos) {
        const baseName = video.filename.replace('.mp4', '')
        const targets = [video.filename, `${baseName}.frames`, `${baseName}.meta.json`].map(
          (name) => path.resolve(sessionDir, name)
        )
        if (!targets.every((t) => isInside(t, sessionDir))) {
          unsafe++
          console.warn(
            `[VisionRecorder] Expired video ${video.id} resolves outside its session folder; deleting its row without touching the disk`
          )
          deletableIds.push(video.id)
          continue
        }
        try {
          for (const target of targets) await rm(target, { recursive: true, force: true })
          deletableIds.push(video.id)
        } catch (error) {
          kept.filesNotRemoved++
          firstError ??= error
        }
      }

      // Remove the session folder only if nothing else is left in it
      await rmdir(sessionDir).catch(() => {})
      playerDirs.add(path.dirname(sessionDir))
    }

    for (const playerDir of playerDirs) {
      await rmdir(playerDir).catch(() => {})
    }

    let deletedCount = 0
    for (let i = 0; i < deletableIds.length; i += CLEANUP_DELETE_BATCH) {
      const batch = deletableIds.slice(i, i + CLEANUP_DELETE_BATCH)
      const result = await db
        .delete(visionProblemVideos)
        .where(inArray(visionProblemVideos.id, batch))
      deletedCount += result.rowsAffected
    }

    // Disk pass: folders of sessions with no rows left, untouched for retentionDays
    const withRows = new Set(
      (
        await db
          .selectDistinct({ sessionId: visionProblemVideos.sessionId })
          .from(visionProblemVideos)
      ).map((r) => r.sessionId)
    )
    const cutoffMs = now.getTime() - this.config.retentionDays * 24 * 60 * 60 * 1000
    const isOld = async (p: string) => (await lstat(p)).mtimeMs < cutoffMs
    let foldersRemoved = 0
    let foldersUnreadable = 0
    // A folder another replica removed mid-pass is not an error
    const unreadable = (error: unknown) => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
      foldersUnreadable++
      firstError ??= error
    }
    let players: Dirent[] = []
    try {
      players = await readdir(uploadDir, { withFileTypes: true })
    } catch (error) {
      unreadable(error)
    }
    for (const player of players) {
      if (!player.isDirectory() || !isPlainSegment(player.name)) continue
      const playerDir = path.join(uploadDir, player.name)
      let sessions: Dirent[]
      try {
        sessions = await readdir(playerDir, { withFileTypes: true })
      } catch (error) {
        unreadable(error)
        continue
      }
      let removedHere = false
      for (const session of sessions) {
        if (!session.isDirectory() || !isPlainSegment(session.name)) continue
        if (withRows.has(session.name) || this.activeSessions.has(session.name)) continue
        const sessionDir = path.join(playerDir, session.name)
        try {
          if (!(await isOld(sessionDir))) continue
          let allOld = true
          for (const entry of await readdir(sessionDir)) {
            if (!(await isOld(path.join(sessionDir, entry)))) {
              allOld = false
              break
            }
          }
          // Recording may have started while we were looking
          if (!allOld || this.activeSessions.has(session.name)) continue
          await rm(sessionDir, { recursive: true, force: true })
          foldersRemoved++
          removedHere = true
        } catch (error) {
          unreadable(error)
        }
      }
      if (removedHere) {
        await rmdir(playerDir).catch(() => {})
      } else if (sessions.length === 0) {
        // Empty and old; a recent one may be about to get its session folder
        try {
          if (await isOld(playerDir)) await rmdir(playerDir).catch(() => {})
        } catch (error) {
          unreadable(error)
        }
      }
    }

    const keptCount = kept.filesNotRemoved + kept.folderUnreadable + foldersUnreadable
    if (deletedCount > 0 || keptCount > 0 || foldersRemoved > 0) {
      const keptText =
        keptCount > 0
          ? `; kept ${keptCount} for the next run (${kept.filesNotRemoved} whose files could not be removed, ${kept.folderUnreadable} in folders that could not be read, ${foldersUnreadable} old folders that could not be read or removed; first error: ${firstError instanceof Error ? firstError.message : String(firstError)})`
          : ''
      const unsafeText = unsafe > 0 ? ` (${unsafe} with an unsafe path, disk untouched)` : ''
      const line = `[VisionRecorder] Expired-recordings cleanup: deleted ${deletedCount} rows${unsafeText}${keptText}; removed ${foldersRemoved} session folders untouched for ${this.config.retentionDays} days`
      if (keptCount > 0) console.warn(line)
      else console.log(line)
    }

    return deletedCount
  }
}
