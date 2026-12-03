/**
 * TensorFlow.js, loaded once on demand (its own code-split chunk) with the WebGL
 * backend, for every browser-side vision model (column classifier, boundary
 * detector, frame finder).
 */

type TensorFlow = typeof import('@tensorflow/tfjs')

let loading: Promise<TensorFlow> | null = null

export function loadTensorFlowWebgl(): Promise<TensorFlow> {
  loading ??= (async () => {
    const tf = await import('@tensorflow/tfjs')
    await tf.setBackend('webgl')
    await tf.ready()
    return tf
  })().catch((error) => {
    loading = null // asked again when next wanted
    throw error
  })
  return loading
}
