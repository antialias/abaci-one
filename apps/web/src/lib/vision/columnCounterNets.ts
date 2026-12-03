/**
 * The column counter in the browser (Gitea #68): loads the served `column-counter` model (one
 * TensorFlow.js graph model, model.json and its weights) on first use, and counts one picture at a
 * time through columnCounter.ts on the WebGL backend.
 */

import type { QuadCorners } from '@/types/vision'
import { createActiveModelSource } from './activeModel'
import {
  COUNTER_H,
  COUNTER_OUTPUTS,
  COUNTER_W,
  type ColumnCounterNet,
  type CountReading,
  countColumns,
} from './columnCounter'
import type { Pixels } from './cvPort'
import { loadTensorFlowWebgl } from './tensorflowWebgl'

type Tensor = import('@tensorflow/tfjs').Tensor

export interface LoadedColumnCounter {
  /** The served model's id (for the trial log) */
  id: string
  net: ColumnCounterNet
}

const activeModel = createActiveModelSource('column-counter')

let loaded: LoadedColumnCounter | null = null
let loading: Promise<LoadedColumnCounter | null> | null = null
/** No counter is served, or it can't run here (remembered for the life of the page) */
let none = false

async function load(): Promise<LoadedColumnCounter | null> {
  const lookup = await activeModel.lookup()
  if (lookup.kind === 'none') {
    none = true
    return null
  }
  if (lookup.kind === 'unavailable') return null // asked again (at most every 30 s) when next wanted
  const { model } = lookup
  const tf = await loadTensorFlowWebgl()
  const started = performance.now()
  const graph = await tf.loadGraphModel(model.modelUrl)
  const shape = graph.inputs[0]?.shape ?? []
  if (shape[1] !== COUNTER_H || shape[2] !== COUNTER_W || shape[3] !== 3) {
    console.error(
      '[ColumnCounter] The served counter takes a picture this page does not make:',
      model.id,
      shape
    )
    graph.dispose()
    none = true
    return null
  }
  console.log(`[ColumnCounter] ${model.id} loaded in ${Math.round(performance.now() - started)} ms`)
  const net: ColumnCounterNet = async (input) => {
    const x = tf.tensor(input, [1, COUNTER_H, COUNTER_W, 3])
    let y: Tensor | null = null
    try {
      y = graph.predict(x) as Tensor
      const out = (await y.data()) as Float32Array
      if (out.length !== COUNTER_OUTPUTS) throw new Error(`counter gave ${out.length} numbers`)
      return out
    } finally {
      x.dispose()
      y?.dispose()
    }
  }
  return { id: model.id, net }
}

/**
 * The served counter, loaded once; null while none is served or it could not be loaded. "None
 * served", an unusable model and a failed load are remembered for the page's life; a store that
 * can't be reached is asked again (at most every 30 s) when next wanted.
 */
export async function loadColumnCounter(): Promise<LoadedColumnCounter | null> {
  if (loaded) return loaded
  if (none) return null
  loading ??= load()
    .then((counter) => {
      loaded = counter
      return counter
    })
    .catch((error) => {
      // Not tried again on this page: the page goes on without counting (the laptop's setting)
      console.error('[ColumnCounter] Could not load the counter; going on without it:', error)
      none = true
      return null
    })
    .finally(() => {
      loading = null
    })
  return loading
}

/** Count the columns at these corners in one picture (RGBA) with a loaded counter */
export function runColumnCounter(
  counter: LoadedColumnCounter,
  picture: Pixels,
  corners: QuadCorners
): Promise<CountReading> {
  return countColumns(picture, corners, counter.net)
}
