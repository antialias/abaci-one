/**
 * The frame finder in the browser (Gitea #62): loads the served `frame-finder` model (its
 * finder.json and two TensorFlow.js graph models, see frameFinderManifest.ts) on first use, and
 * runs one frame at a time through frameFinder.ts on the WebGL backend.
 */

import { createActiveModelSource } from './activeModel'
import {
  CANVAS_H,
  CANVAS_W,
  type FoundFrame,
  type FrameFinderNets,
  findFrame,
  PATCH,
  type RgbaImage,
} from './frameFinder'
import { type FinderManifest, parseFinderManifest } from './frameFinderManifest'
import { loadTensorFlowWebgl } from './tensorflowWebgl'

type GraphModel = import('@tensorflow/tfjs').GraphModel
type TensorFlow = Awaited<ReturnType<typeof loadTensorFlowWebgl>>

export interface LoadedFrameFinder {
  /** The served model's id (for the trial log) */
  id: string
  /** "Abacus here" at or above this counts */
  threshold: number
  nets: FrameFinderNets
}

const activeModel = createActiveModelSource('frame-finder')

let loaded: LoadedFrameFinder | null = null
let loading: Promise<LoadedFrameFinder | null> | null = null
/** No finder is served (remembered for the life of the page, as for the other models) */
let none = false

function sameShape(a: number[], b: number[]) {
  return a.length === b.length && a.every((n, i) => n === b[i])
}

/** One network: input tensor in, numbers out, every tensor disposed. */
function runner(tf: TensorFlow, model: GraphModel, shapeOf: (count: number) => number[]) {
  return async (input: Float32Array, count = 1): Promise<Float32Array> => {
    const x = tf.tensor(input, shapeOf(count))
    let y: import('@tensorflow/tfjs').Tensor | null = null
    try {
      y = model.predict(x) as import('@tensorflow/tfjs').Tensor
      return (await y.data()) as Float32Array
    } finally {
      x.dispose()
      y?.dispose()
    }
  }
}

async function load(): Promise<LoadedFrameFinder | null> {
  const lookup = await activeModel.lookup()
  if (lookup.kind === 'none') {
    none = true
    return null
  }
  if (lookup.kind === 'unavailable') return null // asked again (at most every 30 s) when next wanted
  const { model } = lookup
  const response = await fetch(model.fileUrl('finder.json'))
  const manifest: FinderManifest | null = response.ok
    ? parseFinderManifest(await response.json())
    : null
  if (
    !manifest ||
    !sameShape(manifest.find.input, [CANVAS_H, CANVAS_W, 3]) ||
    !sameShape(manifest.refine.input, [PATCH, PATCH, 3])
  ) {
    console.error('[FrameFinder] The served finder.json is not one this page can run:', model.id)
    none = true
    return null
  }
  const tf = await loadTensorFlowWebgl()
  const started = performance.now()
  const [find, refine] = await Promise.all([
    tf.loadGraphModel(model.fileUrl(manifest.find.model)),
    tf.loadGraphModel(model.fileUrl(manifest.refine.model)),
  ])
  console.log(`[FrameFinder] ${model.id} loaded in ${Math.round(performance.now() - started)} ms`)
  const runFind = runner(tf, find, () => [1, CANVAS_H, CANVAS_W, 3])
  const runRefine = runner(tf, refine, (count) => [count, PATCH, PATCH, 3])
  return {
    id: model.id,
    threshold: manifest.threshold,
    nets: {
      find: (canvas) => runFind(canvas),
      refine: (patches, count) => runRefine(patches, count),
    },
  }
}

/**
 * The served finder, loaded once; null while none is served or it could not be loaded. "None
 * served", an unusable finder.json and a failed load are remembered for the page's life; a
 * store that can't be reached is asked again (at most every 30 s) when next wanted.
 */
export async function loadFrameFinder(): Promise<LoadedFrameFinder | null> {
  if (loaded) return loaded
  if (none) return null
  loading ??= load()
    .then((finder) => {
      loaded = finder
      return finder
    })
    .catch((error) => {
      // Not tried again on this page (no WebGL, a model that won't load): the page goes on
      // without it, as with markers only, rather than asking again on every frame
      console.error('[FrameFinder] Could not load the finder; going on without it:', error)
      none = true
      return null
    })
    .finally(() => {
      loading = null
    })
  return loading
}

let running = false

/**
 * Find the frame in one picture with the served finder. Null when no finder is served or one
 * run is already going (one at a time: the caller simply tries again on a later frame).
 */
export async function runFrameFinder(
  frame: RgbaImage
): Promise<{ found: FoundFrame; finder: LoadedFrameFinder } | null> {
  if (running) return null
  running = true
  try {
    const finder = await loadFrameFinder()
    if (!finder) return null
    return { found: await findFrame(frame, finder.nets), finder }
  } finally {
    running = false
  }
}
