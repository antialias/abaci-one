/**
 * The phone's part of the camera trial log (see trialLog.ts): one `det` line
 * per look at the video, and the picture it looked at about once a second.
 *
 * With the frame finder served, the once-a-second pictures are the ones a
 * finder run starts on, and each run writes a `finder` line naming the picture
 * it looked at (`src`, the time of that picture's `det` line, and `frame` when
 * the picture was saved), so a try can be scored afterwards.
 */

import type { QuadCorners } from '@/types/vision'
import type { FoundFrame } from './frameFinder'
import type { HoldStep } from './frameFinderHold'
import type { LookResult } from './phonePipeline'
import { canvasToJpegBase64, roundPoints, type TrialLog } from './trialLog'

const FRAME_EVERY_MS = 1000

/** What the phone's camera actually delivers, for the log's start line */
export function cameraSettings(stream: MediaStream): Record<string, unknown> {
  const track = stream.getVideoTracks()[0]
  if (!track) return {}
  const s = track.getSettings() as MediaTrackSettings & Record<string, unknown>
  return {
    label: track.label,
    width: s.width,
    height: s.height,
    frameRate: s.frameRate,
    facingMode: s.facingMode,
    zoom: s.zoom,
    focusMode: s.focusMode,
    exposureMode: s.exposureMode,
    whiteBalanceMode: s.whiteBalanceMode,
  }
}

export interface DetectionPacing {
  /** The frame finder is served on this page: its runs set the pace of the saved pictures */
  finderOn?: boolean
  /** A finder run starts on this very picture */
  finderStarts?: boolean
}

export function createPhoneTrialRecorder(log: TrialLog) {
  let lastFrameAt = 0

  /** Log one look; its time, and the saved picture's name when this one was saved */
  return (
    canvas: HTMLCanvasElement,
    grabMs: number,
    pacing: DetectionPacing = {}
  ): { t: number; frame?: string } => {
    const t = Date.now()

    let frame: string | undefined
    const since = t - lastFrameAt
    // With the finder on, the periodic picture waits for a run to start (or twice as long)
    const due = pacing.finderOn
      ? (since >= FRAME_EVERY_MS && pacing.finderStarts) || since >= 2 * FRAME_EVERY_MS
      : since >= FRAME_EVERY_MS
    if (due) {
      lastFrameAt = t
      frame = `p-${t}`
      const name = frame
      canvasToJpegBase64(canvas, 0.95)
        .then((jpeg) => log.frame(name, jpeg))
        .catch(() => {})
    }

    log.line({
      ev: 'det',
      t,
      ms: Math.round(grabMs),
      w: canvas.width,
      h: canvas.height,
      ...(frame ? { frame } : {}),
    })
    return { t, frame }
  }
}

const corners = (q: QuadCorners) =>
  roundPoints([q.topLeft, q.topRight, q.bottomRight, q.bottomLeft])

/** One frame-finder run: what it found, and what the hold made of it. */
export function finderRunLine(run: {
  /** The `det` line's time of the picture it looked at, and that picture's name if saved */
  src: { t: number; frame?: string }
  model: string
  ms: number
  w: number
  h: number
  found: FoundFrame
  step: HoldStep
}): Record<string, unknown> {
  const { found, step } = run
  return {
    ev: 'finder',
    src: run.src.t,
    ...(run.src.frame ? { frame: run.src.frame } : {}),
    model: run.model,
    ms: Math.round(run.ms),
    w: run.w,
    h: run.h,
    here: Math.round(found.here * 1000) / 1000,
    q: corners(found.corners),
    q1: corners(found.first),
    hold: step.decision,
    ...(step.dropped ? { dropped: true } : {}),
    held: step.state.held ? corners(step.state.held) : null,
  }
}

/** Whether the phone cuts at the finder's hold, written when that changes. */
export function cropSourceLine(by: 'finder' | null): Record<string, unknown> {
  return { ev: 'crop', by }
}

/**
 * The trial log of a look loop (lookLoop.ts), for the phone page and the computer's own camera
 * alike: each answered look's `det` line (and its picture about once a second), the pipeline's
 * own lines, and each finder run's line naming the picture its run started on.
 */
export function createLookTrialLog(log: TrialLog) {
  const det = createPhoneTrialRecorder(log)
  // Each finder run's picture, by the look it started on
  const sources = new Map<number, { t: number; frame?: string }>()
  return {
    /** One answered look; `canvas` still holds the picture looked at */
    record(canvas: HTMLCanvasElement, result: LookResult, grabMs: number) {
      const logged = det(canvas, grabMs, {
        finderOn: result.finderOn,
        finderStarts: result.finderStarted,
      })
      if (result.finderStarted) sources.set(result.look, logged)
      for (const entry of result.log) {
        if (entry.kind === 'line') {
          log.line(entry.line)
          continue
        }
        const { look, ...run } = entry.run
        const src = sources.get(look)
        sources.delete(look)
        log.line(finderRunLine({ src: src ?? { t: Date.now() }, ...run }))
      }
      // A run starts only after the last one ended, whose line came by this look at the latest
      if (result.finderStarted) {
        for (const look of sources.keys()) if (look < result.look) sources.delete(look)
      }
    },
    /** The pipeline started over in the page (a worker fell back): it numbers its looks from 1 */
    restart() {
      sources.clear()
    },
  }
}
