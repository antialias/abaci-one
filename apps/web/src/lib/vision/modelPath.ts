import { promises as fs } from 'fs'
import path from 'path'

/**
 * Where a training session's model lives on disk.
 *
 * A session row stores `modelPath`, relative to `data/vision-training/models`.
 * It is always `<type>/<id>`. The row comes from a request body, so nothing
 * here trusts it: any other shape is refused, and no caller ever joins a raw
 * `modelPath` onto a directory.
 */

export type VisionModelType = 'column-classifier' | 'boundary-detector'

const MODEL_TYPES: readonly VisionModelType[] = ['column-classifier', 'boundary-detector']

/** A plain folder name: letters, digits, dash, underscore; starts with a letter or digit */
const PLAIN_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/

export interface ModelLocation {
  type: VisionModelType
  id: string
}

export function modelsBaseDir(): string {
  return path.join(process.cwd(), 'data/vision-training/models')
}

/** `<type>/<id>` and nothing else; null for every other value. */
export function parseModelPath(modelPath: unknown): ModelLocation | null {
  if (typeof modelPath !== 'string') return null
  const parts = modelPath.split('/')
  if (parts.length !== 2) return null
  const [type, id] = parts
  if (!MODEL_TYPES.includes(type as VisionModelType)) return null
  if (!PLAIN_ID.test(id)) return null
  return { type: type as VisionModelType, id }
}

/** The folder of one model. Only ever built from a parsed location. */
export function modelDirOf(location: ModelLocation, baseDir: string = modelsBaseDir()): string {
  return path.join(baseDir, location.type, location.id)
}

/**
 * Remove one model's folder. A `modelPath` that is not `<type>/<id>` removes
 * nothing and reports `refused`.
 */
export async function removeModelDir(
  modelPath: unknown,
  baseDir: string = modelsBaseDir()
): Promise<'removed' | 'refused'> {
  const location = parseModelPath(modelPath)
  if (!location) return 'refused'
  await fs.rm(modelDirOf(location, baseDir), { recursive: true, force: true })
  return 'removed'
}
