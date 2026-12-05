/**
 * The phone pipeline (phonePipeline.ts) in a worker, so the models, the cut and the JPEG leave
 * the camera page's thread. TensorFlow.js runs here on WebGL through an OffscreenCanvas; the
 * models load through the same loaders as in the page (fetch works here, their addresses are
 * root-relative); the JPEG is OffscreenCanvas.convertToBlob.
 *
 * It answers once when it starts: `ready`, or `unsupported` with the reason (no OffscreenCanvas
 * here, or TensorFlow.js has no WebGL here), and the page then looks itself. Then one `result`
 * (or `failed`) per look. See phonePipelineProtocol.ts.
 */

import { loadColumnCounter, runColumnCounter } from './columnCounterNets'
import { loadFrameFinder, runFrameFinder } from './frameFinderNets'
import { createOffscreenJpegEncoder } from './phoneJpeg'
import { createPhonePipeline, type PhonePipeline } from './phonePipeline'
import { decodeLook, type WorkerMessage } from './phonePipelineProtocol'
import { loadTensorFlowWebgl } from './tensorflowWebgl'

const post = (message: WorkerMessage) => self.postMessage(message)

const why = (err: unknown) => (err instanceof Error ? err.message : String(err))

async function start(): Promise<PhonePipeline | null> {
  if (typeof OffscreenCanvas === 'undefined') {
    post({ type: 'unsupported', reason: 'no OffscreenCanvas in a worker' })
    return null
  }
  const probe = new OffscreenCanvas(1, 1)
  if (!probe.getContext('2d') || typeof probe.convertToBlob !== 'function') {
    post({ type: 'unsupported', reason: 'no OffscreenCanvas 2D or JPEG in a worker' })
    return null
  }
  try {
    const tf = await loadTensorFlowWebgl()
    // A backend that failed to start leaves TensorFlow.js on another (the CPU): not here
    if (tf.getBackend() !== 'webgl') {
      post({ type: 'unsupported', reason: `TensorFlow.js runs on ${tf.getBackend()}, not WebGL` })
      return null
    }
  } catch (err) {
    post({ type: 'unsupported', reason: `TensorFlow.js WebGL: ${why(err)}` })
    return null
  }
  post({ type: 'ready' })
  return createPhonePipeline({
    loadFrameFinder,
    runFrameFinder,
    loadColumnCounter,
    runColumnCounter,
    encodeJpeg: createOffscreenJpegEncoder(),
    now: () => performance.now(),
  })
}

const starting = start()

self.onmessage = (event: MessageEvent) => {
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
