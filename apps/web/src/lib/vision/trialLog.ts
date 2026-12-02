/**
 * The camera trial log, browser side: the phone and the computer each write
 * what they saw and did during a try at reading a physical abacus, so the try
 * can be looked at afterwards without anyone describing it.
 *
 * On only when NEXT_PUBLIC_VISION_TRIAL_LOG is '1' (a local server, which also
 * sets VISION_TRIAL_LOG_DIR for app/api/vision/trial-log). Otherwise every
 * call is a no-op and nothing is sent.
 *
 * Lines and pictures are queued and sent about once a second in one request;
 * while a request is out the queue keeps growing. Pictures beyond MAX_QUEUED_FRAMES
 * are dropped (oldest first) and the drop is written into the log, so a slow
 * link costs pictures, never the per-frame lines.
 */

import type { TrialLogFrame, TrialLogSide } from './trialLogBody'

export const TRIAL_LOG_ENABLED = process.env.NEXT_PUBLIC_VISION_TRIAL_LOG === '1'

const FLUSH_MS = 1000
const MAX_QUEUED_FRAMES = 12

export interface TrialLog {
  /** Queue one log line; `t` (Date.now()) is added when missing */
  line: (entry: Record<string, unknown>) => void
  /** Queue one JPEG picture (base64, with or without the data-URL prefix) */
  frame: (name: string, jpeg: string) => void
  /** Send what is queued and stop */
  close: () => void
}

const NOOP_LOG: TrialLog = { line: () => {}, frame: () => {}, close: () => {} }

export function openTrialLog(trial: string, side: TrialLogSide): TrialLog {
  if (!TRIAL_LOG_ENABLED || typeof window === 'undefined') return NOOP_LOG

  let lines: Record<string, unknown>[] = []
  let frames: TrialLogFrame[] = []
  let dropped = 0
  let sending = false
  let closed = false

  const flush = () => {
    if (sending || (lines.length === 0 && frames.length === 0)) return
    if (dropped > 0) {
      lines.push({ ev: 'frames-dropped', t: Date.now(), count: dropped })
      dropped = 0
    }
    const body = JSON.stringify({ trial, side, lines, frames })
    lines = []
    frames = []
    sending = true
    fetch('/api/vision/trial-log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: body.length < 60_000,
    })
      .catch(() => {})
      .finally(() => {
        sending = false
      })
  }

  const timer = window.setInterval(flush, FLUSH_MS)

  return {
    line: (entry) => {
      if (closed) return
      lines.push(entry.t === undefined ? { t: Date.now(), ...entry } : entry)
    },
    frame: (name, jpeg) => {
      if (closed) return
      frames.push({ name, jpeg: jpeg.replace(/^data:image\/\w+;base64,/, '') })
      if (frames.length > MAX_QUEUED_FRAMES) {
        frames.shift()
        dropped++
      }
    },
    close: () => {
      if (closed) return
      closed = true
      window.clearInterval(timer)
      sending = false
      flush()
    },
  }
}

/** A canvas's current picture as base64 JPEG (no data-URL prefix), without blocking the page */
export function canvasToJpegBase64(canvas: HTMLCanvasElement, quality = 0.92): Promise<string> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) return reject(new Error('empty canvas'))
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result).replace(/^data:image\/\w+;base64,/, ''))
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(blob)
      },
      'image/jpeg',
      quality
    )
  })
}

/** A point list rounded to 0.1 px, flattened: [x0, y0, x1, y1, …] */
export function roundPoints(points: { x: number; y: number }[]): number[] {
  return points.flatMap((p) => [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10])
}
