/**
 * The phone's part of the camera trial log (see trialLog.ts): one line per
 * marker detection, and the picture the detector looked at about once a second
 * and whenever the number of markers found changes (at most every 400 ms), so
 * a marker that comes and goes can be looked at frame by frame afterwards.
 *
 * With the frame finder served, the once-a-second pictures are the ones a
 * finder run starts on, and each run writes a `finder` line naming the picture
 * it looked at (`src`, the time of that picture's `det` line, and `frame` when
 * the picture was saved), so a try can be scored afterwards.
 */

import type { QuadCorners } from '@/types/vision'
import type { MarkerDetectionResult } from './arucoDetection'
import type { FoundFrame } from './frameFinder'
import type { HoldStep } from './frameFinderHold'
import { canvasToJpegBase64, roundPoints, type TrialLog } from './trialLog'

const FRAME_EVERY_MS = 1000
const FRAME_ON_CHANGE_MIN_MS = 400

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
  let lastCount = -1
  let lastFrameAt = 0

  /** Log one detection; its time, and the saved picture's name when this one was saved */
  return (
    result: MarkerDetectionResult,
    canvas: HTMLCanvasElement,
    detectMs: number,
    pacing: DetectionPacing = {}
  ): { t: number; frame?: string } => {
    const t = Date.now()
    const n = result.markersFound
    const changed = n !== lastCount
    lastCount = n

    let frame: string | undefined
    const since = t - lastFrameAt
    // With the finder on, the periodic picture waits for a run to start (or twice as long)
    const due = pacing.finderOn
      ? (since >= FRAME_EVERY_MS && pacing.finderStarts) || since >= 2 * FRAME_EVERY_MS
      : since >= FRAME_EVERY_MS
    if (due || (changed && since >= FRAME_ON_CHANGE_MIN_MS)) {
      lastFrameAt = t
      frame = `p-${t}-n${n}`
      const name = frame
      canvasToJpegBase64(canvas, 0.95)
        .then((jpeg) => log.frame(name, jpeg))
        .catch(() => {})
    }

    log.line({
      ev: 'det',
      t,
      ms: Math.round(detectMs),
      w: canvas.width,
      h: canvas.height,
      n,
      markers: [...result.markers.entries()].map(([id, m]) => ({
        id,
        d: m.hammingDistance,
        c: roundPoints([m.topLeft, m.topRight, m.bottomRight, m.bottomLeft]),
      })),
      // the hidden marker placed from the other three: its id (the quad holds its centre)
      ...(result.inferredMarkerId !== null ? { inf: result.inferredMarkerId } : {}),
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

/** Which corners the phone cuts at, written when that changes: markers, the finder's hold, or none. */
export function cropSourceLine(by: 'markers' | 'finder' | null): Record<string, unknown> {
  return { ev: 'crop', by }
}
