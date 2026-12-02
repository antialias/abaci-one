/**
 * The phone's part of the camera trial log (see trialLog.ts): one line per
 * marker detection, and the picture the detector looked at about once a second
 * and whenever the number of markers found changes (at most every 400 ms), so
 * a marker that comes and goes can be looked at frame by frame afterwards.
 */

import type { MarkerDetectionResult } from './arucoDetection'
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

export function createPhoneTrialRecorder(log: TrialLog) {
  let lastCount = -1
  let lastFrameAt = 0

  return (result: MarkerDetectionResult, canvas: HTMLCanvasElement, detectMs: number) => {
    const t = Date.now()
    const n = result.markersFound
    const changed = n !== lastCount
    lastCount = n

    let frame: string | undefined
    const since = t - lastFrameAt
    if (since >= FRAME_EVERY_MS || (changed && since >= FRAME_ON_CHANGE_MIN_MS)) {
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
  }
}
