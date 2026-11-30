/**
 * Read held-out crops through the browser's own classifier code, in Node.
 *
 * Loads an exported TensorFlow.js model in the same order as loadModel() in
 * src/lib/vision/columnClassifier.ts (GraphModel first, LayersModel as
 * fallback). It mirrors that order rather than calling loadModel(), so
 * loadModel()'s model-exists check and its two-output check are not covered
 * here. It decodes each crop to RGBA pixels the way a canvas ImageData holds
 * them and runs the real classifyColumnsWithModel(): fromPixels with one
 * channel, bilinear resize to 128x64, divide by 255, read the two heads.
 * Compares the digits with the Keras predictions evaluate.py --model-dir
 * wrote for the same crops.
 *
 * With --base-url instead of --model-dir it checks what a running server
 * serves: it asks /api/vision/models/column-classifier/active through the
 * browser's own lookupActiveModel() (src/lib/vision/activeModel.ts), then
 * loads model.json and its weights over HTTP from the URL that returns.
 *
 * Usage (from apps/web):
 *   python scripts/train-column-classifier/evaluate.py --data-dir DIR --model-dir MODEL --json-out /tmp/keras.json
 *   npx tsx scripts/train-column-classifier/check-browser-path.ts --model-dir MODEL --data-dir DIR --compare /tmp/keras.json
 *   npx tsx scripts/train-column-classifier/check-browser-path.ts --base-url http://localhost:3000 --data-dir DIR --compare /tmp/keras.json
 *
 * Exits 1 if the two differ by more than one point of accuracy, or if fewer
 * than 99 % of crops get the same digit from both.
 *
 * When the compare file also holds keras_confidence (drawn/export_browser.py
 * writes it), the browser path's confidence must be within 0.01 of Keras's on
 * every crop. Its optional `extra` block lists more pictures (paths relative
 * to the compare file, no labels: e.g. not-abacus pictures, which exercise the
 * abacus-column head that never changes a digit) with their Keras digits and
 * confidences; they are held to the same digit and confidence rules. Without
 * keras_confidence only digits are compared, and the output says so.
 */
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import * as tf from '@tensorflow/tfjs'
import { lookupActiveModel } from '../../src/lib/vision/activeModel'
import { classifyColumnsWithModel } from '../../src/lib/vision/columnClassifier'

interface KerasHeldOut {
  names: string[] // "<digit>/<file>.png"
  labels: number[]
  keras_predictions: number[]
  keras_confidence?: number[]
  extra?: {
    description?: string
    names: string[] // relative to the compare file's folder
    keras_predictions: number[]
    keras_confidence: number[]
  }
}

const CONFIDENCE_TOLERANCE = 0.01

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}

function fileHandler(modelDir: string): tf.io.IOHandler {
  return {
    load: async () => {
      const json = JSON.parse(fs.readFileSync(path.join(modelDir, 'model.json'), 'utf-8'))
      const weightSpecs: tf.io.WeightsManifestEntry[] = []
      const buffers: Buffer[] = []
      for (const group of json.weightsManifest) {
        weightSpecs.push(...group.weights)
        for (const p of group.paths) buffers.push(fs.readFileSync(path.join(modelDir, p)))
      }
      const all = Buffer.concat(buffers)
      return {
        modelTopology: json.modelTopology,
        format: json.format,
        generatedBy: json.generatedBy,
        convertedBy: json.convertedBy,
        signature: json.signature,
        userDefinedMetadata: json.userDefinedMetadata,
        modelInitializer: json.modelInitializer,
        weightSpecs,
        weightData: all.buffer.slice(all.byteOffset, all.byteOffset + all.byteLength),
      }
    },
  }
}

async function loadLikeTheBrowser(source: string | tf.io.IOHandler) {
  try {
    return { model: await tf.loadGraphModel(source), kind: 'GraphModel' }
  } catch (graphErr) {
    try {
      return { model: await tf.loadLayersModel(source), kind: 'LayersModel' }
    } catch (layersErr) {
      throw new Error(`neither loader accepted the model: ${graphErr} / ${layersErr}`)
    }
  }
}

// Node has no ImageData. Give it a minimal one so tf.browser.fromPixels takes
// the same `instanceof ImageData` branch it takes in the browser.
class NodeImageData {
  readonly colorSpace = 'srgb'
  constructor(
    readonly data: Uint8ClampedArray,
    readonly width: number,
    readonly height: number
  ) {}
}
if (typeof globalThis.ImageData === 'undefined') {
  ;(globalThis as unknown as { ImageData: unknown }).ImageData = NodeImageData
}

async function toImageData(file: string): Promise<ImageData> {
  // A canvas getImageData() gives RGBA bytes; sharp gives the same layout.
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const rgba = new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength)
  return new ImageData(rgba, info.width, info.height)
}

async function main() {
  const modelDir = arg('model-dir')
  const baseUrl = arg('base-url')?.replace(/\/$/, '')
  const dataDir = arg('data-dir')
  const compare = arg('compare')
  if (!modelDir === !baseUrl || !dataDir || !compare) {
    console.error(
      'usage: check-browser-path.ts (--model-dir DIR | --base-url URL) --data-dir DIR --compare keras.json'
    )
    process.exit(2)
  }
  await tf.setBackend('cpu')
  await tf.ready()

  const ref: KerasHeldOut = JSON.parse(fs.readFileSync(compare, 'utf-8'))
  let source: string | tf.io.IOHandler
  let from: string
  if (baseUrl) {
    const lookup = await lookupActiveModel('column-classifier', { baseUrl })
    if (lookup.kind !== 'active') {
      console.error(`FAIL: no active column-classifier at ${baseUrl} (${lookup.kind})`)
      process.exit(1)
    }
    const active = lookup.model
    source = active.modelUrl
    from = `${active.modelUrl} (active id ${active.id}, since ${active.activatedAt})`
  } else {
    source = fileHandler(modelDir as string)
    from = modelDir as string
  }
  const { model, kind } = await loadLikeTheBrowser(source)

  const readAll = async (files: string[]) => {
    const digits: number[] = []
    const confidences: number[] = []
    const batchSize = 64
    for (let i = 0; i < files.length; i += batchSize) {
      const images = await Promise.all(files.slice(i, i + batchSize).map((f) => toImageData(f)))
      const results = await classifyColumnsWithModel(tf, model, images)
      digits.push(...results.map((r) => r.digit))
      confidences.push(...results.map((r) => r.confidence))
    }
    return { digits, confidences }
  }

  const t0 = performance.now()
  const real = await readAll(ref.names.map((n) => path.join(dataDir, n)))
  const browser = real.digits
  const ms = performance.now() - t0

  // Single-column latency on this backend (the live path reads 4-5 columns a frame)
  const one = [await toImageData(path.join(dataDir, ref.names[0]))]
  await classifyColumnsWithModel(tf, model, one)
  const t1 = performance.now()
  const reps = 20
  for (let r = 0; r < reps; r++) await classifyColumnsWithModel(tf, model, one)
  const perCall = (performance.now() - t1) / reps

  const n = ref.names.length
  const acc = (pred: number[]) => pred.filter((p, i) => p === ref.labels[i]).length / n
  const agree = browser.filter((p, i) => p === ref.keras_predictions[i]).length / n
  const kerasAcc = acc(ref.keras_predictions)
  const browserAcc = acc(browser)
  const pct = (x: number) => `${(100 * x).toFixed(1)}%`
  console.log(`model: ${kind} from ${from}`)
  console.log(`held-out crops: ${n}`)
  console.log(`Keras digit accuracy:        ${pct(kerasAcc)}`)
  console.log(`browser-path digit accuracy: ${pct(browserAcc)}`)
  console.log(`same digit as Keras:         ${pct(agree)}`)
  console.log(
    `tfjs cpu backend: ${(ms / n).toFixed(1)} ms/column batched, ${perCall.toFixed(1)} ms for one column`
  )
  let failed = false
  const largestGap = (a: number[], b: number[]) =>
    a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0)
  if (ref.keras_confidence) {
    const gap = largestGap(real.confidences, ref.keras_confidence)
    console.log(`largest confidence difference: ${gap.toFixed(6)} (limit ${CONFIDENCE_TOLERANCE})`)
    if (gap > CONFIDENCE_TOLERANCE) {
      console.log('FAIL: browser-path confidence differs from Keras by more than 0.01 on some crop')
      failed = true
    }
  } else {
    console.log('compare file has no keras_confidence: only digits were compared')
  }
  if (ref.extra) {
    const extra = ref.extra
    const base = path.dirname(compare as string)
    const got = await readAll(extra.names.map((n) => path.join(base, n)))
    const m = extra.names.length
    const same = got.digits.filter((d, i) => d === extra.keras_predictions[i]).length / m
    const gap = largestGap(got.confidences, extra.keras_confidence)
    const accepted = (c: number[]) => c.filter((v) => v >= 0.5).length
    console.log(
      `${extra.description ?? 'extra pictures'}: ${m}; same digit as Keras ${pct(same)}; ` +
        `largest confidence difference ${gap.toFixed(6)}; accepted at 0.5: browser ${accepted(got.confidences)}, Keras ${accepted(extra.keras_confidence)}`
    )
    if (same < 0.99 || gap > CONFIDENCE_TOLERANCE) {
      console.log(`FAIL: browser path and Keras disagree on the ${extra.description ?? 'extra pictures'}`)
      failed = true
    }
  }
  if (Math.abs(kerasAcc - browserAcc) > 0.01) {
    console.log('FAIL: browser path and Keras differ by more than one point of accuracy')
    failed = true
  }
  if (agree < 0.99) {
    console.log('FAIL: browser path and Keras give the same digit on fewer than 99 % of crops')
    failed = true
  }
  if (failed) process.exit(1)
  console.log('PASS: browser path reads what Keras reads')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
