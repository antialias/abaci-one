/**
 * Vision model store (server only).
 *
 * Models stay where training writes them: data/vision-training/models/<type>/<id>/.
 * In production that folder is the shared volume (both pods, survives deploys),
 * which is why models are served from here rather than copied into public/.
 *
 * The model served for a type is named by a pointer file,
 * data/vision-training/models/<type>/active.json = { id, activatedAt },
 * written atomically (temp file in the same folder, then rename). The laptop
 * publish script (scripts/publish-vision-model.sh) writes the same file the
 * same way.
 *
 * A training session's modelPath is "<type>/<id>".
 */

import { randomUUID } from 'crypto'
import { promises as fs } from 'fs'
import path from 'path'
import { isPlainName, isVisionModelType, type VisionModelType } from './activeModel'

export interface ActivePointer {
  id: string
  activatedAt: string
}

export class ModelFilesMissingError extends Error {
  readonly code = 'MODEL_FILES_MISSING'
  constructor(readonly modelPath: string) {
    super(`Model files not found: ${modelPath}`)
  }
}

const POINTER_FILE = 'active.json'
/** Only these are served: plain names directly inside the model folder. */
const SERVABLE_FILE = /\.(json|bin)$/

function modelsRoot(): string {
  return path.join(process.cwd(), 'data/vision-training/models')
}

function typeDir(type: VisionModelType): string {
  return path.join(modelsRoot(), type)
}

export function toModelPath(type: VisionModelType, id: string): string {
  return `${type}/${id}`
}

/** Split a session's modelPath ("<type>/<id>"); null if it is not exactly that. */
export function parseModelPath(modelPath: string): { type: VisionModelType; id: string } | null {
  const parts = modelPath.split('/')
  if (parts.length !== 2) return null
  const [type, id] = parts
  if (!isVisionModelType(type) || !isPlainName(id)) return null
  return { type, id }
}

/**
 * Absolute path of one servable file of one model, or null.
 *
 * Null unless: the type is known, the id and file are plain names, the file
 * ends in .json or .bin, and its real path is a regular file directly inside
 * the model folder, which itself really is <type>/<id> (no symlink leaving
 * it). Subfolders such as heldout/ are never reachable.
 */
export async function resolveModelFile(
  type: unknown,
  id: unknown,
  file: unknown
): Promise<string | null> {
  if (!isVisionModelType(type) || !isPlainName(id) || !isPlainName(file)) return null
  if (!SERVABLE_FILE.test(file)) return null
  try {
    const realTypeDir = await fs.realpath(typeDir(type))
    const realModelDir = await fs.realpath(path.join(realTypeDir, id))
    if (realModelDir !== path.join(realTypeDir, id)) return null
    const realFile = await fs.realpath(path.join(realModelDir, file))
    if (path.dirname(realFile) !== realModelDir) return null
    const stat = await fs.stat(realFile)
    return stat.isFile() ? realFile : null
  } catch {
    return null
  }
}

/** True when the model folder holds a servable model.json. */
export async function hasModel(type: VisionModelType, id: string): Promise<boolean> {
  return (await resolveModelFile(type, id, 'model.json')) !== null
}

/**
 * The model served for this type, or null when the pointer is missing,
 * malformed, or names a folder without model.json.
 */
export async function readActiveModel(type: VisionModelType): Promise<ActivePointer | null> {
  if (!isVisionModelType(type)) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(await fs.readFile(path.join(typeDir(type), POINTER_FILE), 'utf8'))
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null) return null
  const { id, activatedAt } = parsed as { id?: unknown; activatedAt?: unknown }
  if (!isPlainName(id) || typeof activatedAt !== 'string') return null
  if (!(await hasModel(type, id))) return null
  return { id, activatedAt }
}

async function writePointerAtomically(type: VisionModelType, pointer: ActivePointer | null) {
  const dir = typeDir(type)
  await fs.mkdir(dir, { recursive: true })
  const target = path.join(dir, POINTER_FILE)
  if (pointer === null) {
    await fs.rm(target, { force: true })
    return
  }
  const temp = path.join(dir, `.${POINTER_FILE}.${process.pid}.${randomUUID()}.tmp`)
  try {
    await fs.writeFile(temp, `${JSON.stringify(pointer)}\n`, { mode: 0o644 })
    await fs.rename(temp, target)
  } catch (error) {
    await fs.rm(temp, { force: true })
    throw error
  }
}

/**
 * Serve this model for its type. Throws ModelFilesMissingError when the
 * folder has no model.json (nothing is changed then).
 */
export async function activateModel(type: VisionModelType, id: string): Promise<ActivePointer> {
  if (!isVisionModelType(type) || !isPlainName(id) || !(await hasModel(type, id))) {
    throw new ModelFilesMissingError(`${type}/${id}`)
  }
  const pointer = { id, activatedAt: new Date().toISOString() }
  await writePointerAtomically(type, pointer)
  return pointer
}

/** Serve no model for this type. */
export async function clearActiveModel(type: VisionModelType): Promise<void> {
  await writePointerAtomically(type, null)
}
