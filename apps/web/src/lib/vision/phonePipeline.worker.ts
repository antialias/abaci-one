/**
 * The phone pipeline (phonePipeline.ts) in a worker, so the models, the cut and the JPEG leave
 * the camera page's thread. TensorFlow.js runs here on WebGL through an OffscreenCanvas; the
 * models load through the same loaders as in the page (fetch works here, their addresses are
 * root-relative); the JPEG is OffscreenCanvas.convertToBlob.
 *
 * What it answers, and when it says it can't, is phonePipelineWorkerCore.ts.
 */

import { loadColumnCounter, runColumnCounter } from './columnCounterNets'
import { loadFrameFinder, runFrameFinder } from './frameFinderNets'
import { createOffscreenJpegEncoder } from './phoneJpeg'
import { createPhonePipeline } from './phonePipeline'
import { startPhonePipelineWorker, type WorkerScope } from './phonePipelineWorkerCore'
import { loadTensorFlowWebgl } from './tensorflowWebgl'

startPhonePipelineWorker(self as unknown as WorkerScope, {
  loadTensorFlow: loadTensorFlowWebgl,
  createPipeline: (wake) =>
    createPhonePipeline({
      loadFrameFinder,
      runFrameFinder,
      loadColumnCounter,
      runColumnCounter,
      encodeJpeg: createOffscreenJpegEncoder(),
      now: () => performance.now(),
      wake,
    }),
})
