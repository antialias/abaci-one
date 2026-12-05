/**
 * What the camera page and the phone pipeline's worker (phonePipeline.worker.ts) say to each
 * other. The worker answers once when it starts, `ready` or `unsupported`, then once per look.
 * A look carries the frame's pixels as a transferred buffer (no copy); the page lets go of them.
 */

import type { LookResult, SendWanted } from './phonePipeline'
import type { RgbaPicture } from './phoneCut'

/** Page -> worker: look at one frame */
export interface LookMessage {
  type: 'look'
  id: number
  width: number
  height: number
  /** The frame's RGBA bytes, transferred */
  buffer: ArrayBuffer
  send: SendWanted
}

/** Worker -> page */
export type WorkerMessage =
  /** The worker can run the pipeline: looks go to it */
  | { type: 'ready' }
  /** It can't (no OffscreenCanvas, or TensorFlow.js has no WebGL there): the page looks itself */
  | { type: 'unsupported'; reason: string }
  /** One look's result */
  | { type: 'result'; id: number; result: LookResult }
  /** One look failed (the next is still sent to the worker) */
  | { type: 'failed'; id: number; error: string }
  /** A run or a load ended: the next look may want a frame (phonePipeline.ts's wake) */
  | { type: 'wake' }

const SENDS: readonly SendWanted[] = ['none', 'cut', 'any']

/** A look at these pixels as a message, and what to transfer with it */
export function encodeLook(
  id: number,
  pixels: { width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> },
  send: SendWanted
): { message: LookMessage; transfer: Transferable[] } {
  const { buffer } = pixels.data
  return {
    message: { type: 'look', id, width: pixels.width, height: pixels.height, buffer, send },
    transfer: [buffer],
  }
}

/** The look a message asks for, or null when it is not one */
export function decodeLook(
  data: unknown
): { id: number; pixels: RgbaPicture; send: SendWanted } | null {
  if (!data || typeof data !== 'object') return null
  const m = data as Partial<LookMessage>
  if (m.type !== 'look' || typeof m.id !== 'number') return null
  if (!(m.buffer instanceof ArrayBuffer) || !SENDS.includes(m.send as SendWanted)) return null
  const { width, height } = m
  if (!Number.isInteger(width) || !Number.isInteger(height)) return null
  const w = width as number
  const h = height as number
  if (w <= 0 || h <= 0 || m.buffer.byteLength !== w * h * 4) return null
  return {
    id: m.id,
    pixels: { width: w, height: h, data: new Uint8ClampedArray(m.buffer) },
    send: m.send as SendWanted,
  }
}

/** A worker's message, or null when it is not one */
export function decodeWorkerMessage(data: unknown): WorkerMessage | null {
  if (!data || typeof data !== 'object') return null
  const m = data as Record<string, unknown>
  switch (m.type) {
    case 'ready':
      return { type: 'ready' }
    case 'wake':
      return { type: 'wake' }
    case 'unsupported':
      return { type: 'unsupported', reason: typeof m.reason === 'string' ? m.reason : 'unknown' }
    case 'result':
      if (typeof m.id !== 'number' || !m.result || typeof m.result !== 'object') return null
      return { type: 'result', id: m.id, result: m.result as LookResult }
    case 'failed':
      if (typeof m.id !== 'number') return null
      return { type: 'failed', id: m.id, error: typeof m.error === 'string' ? m.error : 'unknown' }
    default:
      return null
  }
}
