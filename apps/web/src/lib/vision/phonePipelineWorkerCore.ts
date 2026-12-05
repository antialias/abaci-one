/**
 * What the phone pipeline's worker (phonePipeline.worker.ts) does, apart from the worker's own
 * global, so it can be tested: check it can run the pipeline, answer `ready` or `unsupported`,
 * then answer each look. See phonePipelineProtocol.ts.
 *
 * `ready` needs OffscreenCanvas with 2D and JPEG, and TensorFlow.js computing on WebGL: on the
 * WebGL backend AND a tiny sum read back right. Picking WebGL is not computing with it: in a
 * worker TensorFlow.js may not know it is on Safari (no navigator.vendor there) and take the
 * OffscreenCanvas path it avoids on Safari's page. A probe that never answers is not caught (no
 * timer): the page then waits for the worker's answer while its own send loop sends the desk.
 */

import type { PhonePipeline } from './phonePipeline'
import { decodeLook, type WorkerMessage } from './phonePipelineProtocol'

type TensorFlow = typeof import('@tensorflow/tfjs')

/** The bit of TensorFlow.js the probe uses */
export type TensorFlowProbe = Pick<TensorFlow, 'getBackend' | 'tensor1d' | 'tidy' | 'mul' | 'add'>

export interface WorkerScope {
  postMessage(message: WorkerMessage): void
  onmessage: ((event: MessageEvent) => void) | null
}

export interface WorkerStartDeps {
  loadTensorFlow: () => Promise<TensorFlowProbe>
  /** The pipeline, told how to wake the page */
  createPipeline: (wake: () => void) => PhonePipeline
}

const why = (err: unknown) => (err instanceof Error ? err.message : String(err))

/** 1, 2, 3 times 2 plus 1 */
const PROBE_IN = [1, 2, 3]
const PROBE_OUT = [3, 5, 7]

/** Null when TensorFlow.js computes on WebGL here; else why not (a throw included) */
export async function probeWebgl(tf: TensorFlowProbe): Promise<string | null> {
  const made: { dispose(): void }[] = []
  try {
    const backend = tf.getBackend()
    if (backend !== 'webgl') return `TensorFlow.js runs on ${backend}, not WebGL`
    const x = tf.tensor1d(PROBE_IN)
    made.push(x)
    const sum = tf.tidy(() => tf.add(tf.mul(x, 2), 1))
    made.push(sum)
    const got = Array.from(await sum.data())
    if (got.length !== PROBE_OUT.length || got.some((v, i) => v !== PROBE_OUT[i])) {
      return `WebGL computed ${got.join(',')} for ${PROBE_OUT.join(',')}`
    }
    return null
  } catch (err) {
    return `WebGL check failed: ${why(err)}`
  } finally {
    for (const t of made) t.dispose()
  }
}

/** Whether this worker can draw and JPEG off the page */
function offscreenReason(): string | null {
  if (typeof OffscreenCanvas === 'undefined') return 'no OffscreenCanvas in a worker'
  try {
    const probe = new OffscreenCanvas(1, 1)
    if (!probe.getContext('2d') || typeof probe.convertToBlob !== 'function') {
      return 'no OffscreenCanvas 2D or JPEG in a worker'
    }
    return null
  } catch (err) {
    return `OffscreenCanvas failed in a worker: ${why(err)}`
  }
}

/** Start answering on this scope; resolves with the pipeline, or null when unsupported */
export function startPhonePipelineWorker(
  scope: WorkerScope,
  deps: WorkerStartDeps
): Promise<PhonePipeline | null> {
  const post = (message: WorkerMessage) => scope.postMessage(message)
  const unsupported = (reason: string) => {
    post({ type: 'unsupported', reason })
    return null
  }

  const starting = (async (): Promise<PhonePipeline | null> => {
    const offscreen = offscreenReason()
    if (offscreen) return unsupported(offscreen)
    let tf: TensorFlowProbe
    try {
      tf = await deps.loadTensorFlow()
    } catch (err) {
      return unsupported(`TensorFlow.js WebGL: ${why(err)}`)
    }
    const webgl = await probeWebgl(tf)
    if (webgl) return unsupported(webgl)
    const pipeline = deps.createPipeline(() => post({ type: 'wake' }))
    post({ type: 'ready' })
    return pipeline
  })().catch((err) =>
    // Whatever else throws on the way: the page must hear an answer, or it waits for good
    unsupported(`the worker did not start: ${why(err)}`)
  )

  scope.onmessage = (event: MessageEvent) => {
    const look = decodeLook(event.data)
    if (!look) return
    starting.then(async (pipeline) => {
      if (!pipeline) return
      try {
        const result = await pipeline.look(look.pixels, look.send)
        post({ type: 'result', id: look.id, result })
      } catch (err) {
        post({ type: 'failed', id: look.id, error: why(err) })
      }
    })
  }
  return starting
}
