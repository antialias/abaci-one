/**
 * The camera trial log's upload body (see app/api/vision/trial-log), checked
 * before anything touches the disk: the trial and frame names become path
 * parts, so they are limited to plain letters, digits, '-' and '_'.
 */

export type TrialLogSide = 'phone' | 'desk'

export interface TrialLogFrame {
  name: string
  /** JPEG bytes, base64 without the data-URL prefix */
  jpeg: string
}

export interface TrialLogBody {
  trial: string
  side: TrialLogSide
  lines: Record<string, unknown>[]
  frames: TrialLogFrame[]
}

const SAFE_NAME = /^[A-Za-z0-9_-]{1,100}$/
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/

export function parseTrialLogBody(raw: unknown): TrialLogBody | null {
  if (!raw || typeof raw !== 'object') return null
  const body = raw as Record<string, unknown>
  const { trial, side } = body
  if (typeof trial !== 'string' || !SAFE_NAME.test(trial)) return null
  if (side !== 'phone' && side !== 'desk') return null

  const lines = body.lines ?? []
  if (!Array.isArray(lines)) return null
  if (!lines.every((line) => line !== null && typeof line === 'object' && !Array.isArray(line))) {
    return null
  }

  const frames = body.frames ?? []
  if (!Array.isArray(frames)) return null
  for (const frame of frames) {
    if (!frame || typeof frame !== 'object') return null
    const { name, jpeg } = frame as Record<string, unknown>
    if (typeof name !== 'string' || !SAFE_NAME.test(name)) return null
    if (typeof jpeg !== 'string' || !BASE64.test(jpeg)) return null
  }

  return {
    trial,
    side,
    lines: lines as Record<string, unknown>[],
    frames: frames as TrialLogFrame[],
  }
}
