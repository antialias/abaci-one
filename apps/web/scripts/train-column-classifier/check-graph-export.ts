/**
 * Check a model folder written by drawn/export_graph_models.py: run each converted graph model
 * in TensorFlow.js (in Node, its CPU backend) on the made-up inputs of heldout/compare.json and
 * compare every output with the Keras one written beside them.
 *
 * Every Keras output must be matched by a graph output of the same length (a graph model may
 * give its outputs in another order) within 1e-5 + 1e-3·|value| at every number.
 *
 * Usage (from apps/web):
 *   npx tsx scripts/train-column-classifier/check-graph-export.ts data/vision-training/models/<type>/<id>
 */
import fs from 'node:fs'
import path from 'node:path'
import * as tf from '@tensorflow/tfjs'

interface CompareEntry {
  model: string
  shape: number[]
  scale: number
  inputs: number[][]
  outputs: number[][][]
}

function fileHandler(dir: string, file: string): tf.io.IOHandler {
  return {
    load: async () => {
      const json = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf-8'))
      const weightSpecs: tf.io.WeightsManifestEntry[] = []
      const buffers: Buffer[] = []
      for (const group of json.weightsManifest) {
        weightSpecs.push(...group.weights)
        for (const p of group.paths) buffers.push(fs.readFileSync(path.join(dir, p)))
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

function worst(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let w = 0
  for (let i = 0; i < a.length; i++) {
    w = Math.max(w, Math.abs(a[i] - b[i]) / (1e-5 + 1e-3 * Math.abs(b[i])))
  }
  return w
}

async function main() {
  const dir = process.argv[2]
  if (!dir) throw new Error('usage: check-graph-export.ts MODEL_DIR')
  await tf.setBackend('cpu')
  const { models } = JSON.parse(
    fs.readFileSync(path.join(dir, 'heldout', 'compare.json'), 'utf-8')
  ) as { models: CompareEntry[] }
  let failed = false
  for (const entry of models) {
    const model = await tf.loadGraphModel(fileHandler(dir, entry.model))
    let entryWorst = 0
    for (let s = 0; s < entry.inputs.length; s++) {
      const x = tf.tensor(
        entry.inputs[s].map((v) => v * entry.scale),
        [1, ...entry.shape]
      )
      const raw = model.predict(x) as tf.Tensor | tf.Tensor[]
      const ys = Array.isArray(raw) ? raw : [raw]
      const got = await Promise.all(ys.map((y) => y.data()))
      x.dispose()
      for (const y of ys) y.dispose()
      for (const want of entry.outputs[s]) {
        const scores = got.filter((g) => g.length === want.length).map((g) => worst(g, want))
        const best = scores.length ? Math.min(...scores) : Number.POSITIVE_INFINITY
        entryWorst = Math.max(entryWorst, best)
      }
    }
    const ok = entryWorst <= 1
    failed ||= !ok
    console.log(
      `${ok ? 'ok  ' : 'FAIL'} ${entry.model}: ${entry.inputs.length} inputs, worst difference ${entryWorst.toFixed(3)} of the tolerance`
    )
    model.dispose()
  }
  if (failed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
