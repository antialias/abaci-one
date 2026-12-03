/**
 * finder.json: what a frame-finder model folder holds (no Node imports; the
 * browser loader and the server's model store both read it).
 *
 *   {
 *     "version": 1,
 *     "threshold": 0.568,                 // "abacus here" at or above this counts
 *     "find":   { "model": "find-model.json",   "input": [320, 192, 3] },
 *     "refine": { "model": "refine-model.json", "input": [64, 64, 3] }
 *   }
 *
 * Each model file is a TensorFlow.js graph model whose weight files sit beside
 * it as plain names. Inputs are height, width, channels (BGR, 0-255).
 */

import { isPlainFileName } from './activeModel'

export const FINDER_MANIFEST_VERSION = 1

export interface FinderNetFiles {
  model: string
  input: [number, number, number]
}

export interface FinderManifest {
  version: number
  threshold: number
  find: FinderNetFiles
  refine: FinderNetFiles
}

function netFiles(value: unknown): FinderNetFiles | null {
  if (typeof value !== 'object' || value === null) return null
  const { model, input } = value as { model?: unknown; input?: unknown }
  if (!isPlainFileName(model) || !model.endsWith('.json')) return null
  if (!Array.isArray(input) || input.length !== 3) return null
  if (!input.every((n) => Number.isInteger(n) && n > 0)) return null
  return { model, input: input as [number, number, number] }
}

/** A finder.json's contents, or null when it is not one this app can run. */
export function parseFinderManifest(value: unknown): FinderManifest | null {
  if (typeof value !== 'object' || value === null) return null
  const { version, threshold, find, refine } = value as Record<string, unknown>
  if (version !== FINDER_MANIFEST_VERSION) return null
  if (typeof threshold !== 'number' || !(threshold > 0 && threshold < 1)) return null
  const f = netFiles(find)
  const r = netFiles(refine)
  if (!f || !r) return null
  return { version, threshold, find: f, refine: r }
}
