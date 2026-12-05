// @vitest-environment node
/**
 * The page <-> worker messages (phonePipelineProtocol.ts): a look moves its pixels rather than
 * copying them and arrives whole; a look's result survives the trip; anything else is refused.
 */
import { describe, expect, it } from 'vitest'
import type { QuadCorners } from '@/types/vision'
import type { LoadedFrameFinder } from '../frameFinderNets'
import { createPhonePipeline, type LookResult } from '../phonePipeline'
import { decodeLook, decodeWorkerMessage, encodeLook } from '../phonePipelineProtocol'

const picture = (width: number, height: number) => {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < data.length; i++) data[i] = (i * 31) % 256
  return { width, height, data }
}

describe('a look message', () => {
  it('moves the pixels to the worker and arrives whole', () => {
    const pixels = picture(8, 6)
    const copy = pixels.data.slice()
    const { message, transfer } = encodeLook(7, pixels, 'cut')
    expect(transfer).toEqual([pixels.data.buffer])
    const sent = structuredClone(message, { transfer })
    // Moved, not copied: the page's buffer is gone
    expect(pixels.data.byteLength).toBe(0)
    const look = decodeLook(sent)
    expect(look).not.toBeNull()
    expect(look?.id).toBe(7)
    expect(look?.send).toBe('cut')
    expect(look?.pixels.width).toBe(8)
    expect(look?.pixels.height).toBe(6)
    expect(look?.pixels.data).toEqual(copy)
  })

  it('is refused when it is not a whole look', () => {
    const ok = encodeLook(1, picture(4, 4), 'any').message
    expect(decodeLook(ok)).not.toBeNull()
    expect(decodeLook(null)).toBeNull()
    expect(decodeLook({ ...ok, type: 'peek' })).toBeNull()
    expect(decodeLook({ ...ok, id: '1' })).toBeNull()
    expect(decodeLook({ ...ok, send: 'all' })).toBeNull()
    expect(decodeLook({ ...ok, width: 5 })).toBeNull()
    expect(decodeLook({ ...ok, height: 0, width: 0, buffer: new ArrayBuffer(0) })).toBeNull()
    expect(decodeLook({ ...ok, width: 2.5 })).toBeNull()
    expect(decodeLook({ ...ok, buffer: new Uint8Array(64) })).toBeNull()
  })
})

describe("the worker's messages", () => {
  it('reads each kind, and refuses the rest', () => {
    expect(decodeWorkerMessage({ type: 'ready' })).toEqual({ type: 'ready' })
    expect(decodeWorkerMessage({ type: 'wake' })).toEqual({ type: 'wake' })
    expect(decodeWorkerMessage({ type: 'unsupported', reason: 'no WebGL' })).toEqual({
      type: 'unsupported',
      reason: 'no WebGL',
    })
    expect(decodeWorkerMessage({ type: 'unsupported' })).toEqual({
      type: 'unsupported',
      reason: 'unknown',
    })
    expect(decodeWorkerMessage({ type: 'failed', id: 3, error: 'boom' })).toEqual({
      type: 'failed',
      id: 3,
      error: 'boom',
    })
    const result = { look: 1 } as LookResult
    expect(decodeWorkerMessage({ type: 'result', id: 2, result })).toEqual({
      type: 'result',
      id: 2,
      result,
    })
    expect(decodeWorkerMessage({ type: 'result', id: 2 })).toBeNull()
    expect(decodeWorkerMessage({ type: 'failed' })).toBeNull()
    expect(decodeWorkerMessage({ type: 'hello' })).toBeNull()
    expect(decodeWorkerMessage('ready')).toBeNull()
  })

  it("carries a held look's result across whole (no function, no class in it)", async () => {
    const A: QuadCorners = {
      topLeft: { x: 100, y: 100 },
      topRight: { x: 500, y: 100 },
      bottomRight: { x: 500, y: 300 },
      bottomLeft: { x: 100, y: 300 },
    }
    const finder: LoadedFrameFinder = {
      id: 'finder-test',
      threshold: 0.5,
      nets: { find: async () => [], refine: async () => [] },
    }
    let clock = 0
    const pipeline = createPhonePipeline({
      loadFrameFinder: async () => finder,
      runFrameFinder: async () => ({ finder, found: { corners: A, first: A, here: 0.99 } }),
      loadColumnCounter: async () => null,
      runColumnCounter: async () => {
        throw new Error('no counter')
      },
      encodeJpeg: () => 'jpeg',
      now: () => clock,
    })
    const results: LookResult[] = []
    for (let i = 0; i < 6; i++) {
      clock += 120
      results.push(await pipeline.look(picture(640, 480), 'any'))
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    const held = results.find((r) => r.held && r.frame && r.log.some((e) => e.kind === 'finder'))
    expect(held).toBeDefined()
    const message = { type: 'result', id: 1, result: held }
    expect(decodeWorkerMessage(structuredClone(message))).toEqual(message)
  })
})
