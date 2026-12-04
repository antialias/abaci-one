/**
 * The column counter in the browser (Gitea #68, #70): loads the served `column-counter` model (one
 * TensorFlow.js graph model, model.json and its weights, and counter.json naming its classes; a
 * folder without counter.json is counter c1) on first use, and counts one picture at a time
 * through columnCounter.ts on the WebGL backend.
 *
 * With it comes the served column reader's soroban depth span (sorobanCut.ts): a sure soroban
 * count is cut on a virtual quad that the reader was taught on.
 */

import type { QuadCorners } from '@/types/vision'
import { createActiveModelSource } from './activeModel'
import {
  COUNTER_C1,
  COUNTER_H,
  COUNTER_W,
  type ColumnCounterNet,
  type CountedReading,
  type CounterSpec,
  counterOutputs,
  countColumns,
  parseCounterSpec,
} from './columnCounter'
import type { Pixels } from './cvPort'
import { loadSorobanDepth, type SorobanDepth } from './sorobanCut'
import { loadTensorFlowWebgl } from './tensorflowWebgl'

type Tensor = import('@tensorflow/tfjs').Tensor

export interface LoadedColumnCounter {
  /** The served model's id (for the trial log) */
  id: string
  net: ColumnCounterNet
  spec: CounterSpec
  /** The served reader's soroban depth span; null: no soroban is cut (a soroban count is not used) */
  depth: SorobanDepth | null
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
  // counter.json: a missing one is c1; one this page can't run is no counter
  let specResponse: Response
  try {
    specResponse = await fetch(model.fileUrl('counter.json'))
  } catch {
    return null // asked again (at most every 30 s) when next wanted
  }
  let spec = COUNTER_C1
  if (specResponse.ok) {
    const parsed = parseCounterSpec(await specResponse.json().catch(() => null))
    if (!parsed) {
      console.error(
        '[ColumnCounter] The served counter names classes this page cannot read:',
        model.id
      )
      none = true
      return null
    }
    spec = parsed
  } else if (specResponse.status !== 404) {
    return null // asked again (at most every 30 s) when next wanted
  }
  const reader = await loadSorobanDepth()
  if (!reader) return null // the reader's folder could not be asked: asked again later
  const { depth } = reader
  const outputs = counterOutputs(spec)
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
      if (out.length !== outputs) throw new Error(`counter gave ${out.length} numbers`)
      return out
    } finally {
      x.dispose()
      y?.dispose()
    }
  }
  // One run on a blank picture: a graph model doesn't say its output length, and a counter whose
  // counter.json names other classes than it gives is no counter
  const given = (await net(new Float32Array(COUNTER_H * COUNTER_W * 3)).catch(() => null))?.length
  if (given !== outputs) {
    console.error(
      '[ColumnCounter] The served counter does not give what its counter.json says:',
      model.id
    )
    graph.dispose()
    none = true
    return null
  }
  return { id: model.id, net, spec, depth }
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
): Promise<CountedReading> {
  return countColumns(picture, corners, counter.net, counter.spec)
}
