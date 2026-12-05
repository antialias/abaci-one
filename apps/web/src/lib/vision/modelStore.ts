/**
 * Vision model store (server only).
 *
 * Models stay where training writes them: data/vision-training/models/<type>/<id>/
 * (locations come from ./modelPath, the one parser of a session's modelPath).
 * In production that folder is the shared volume (both pods, survives
 * deploys), which is why models are served from here rather than copied into
 * public/.
 *
 * The model served for a type is named by a pointer file,
 * data/vision-training/models/<type>/active.json = { id, activatedAt },
 * written atomically (temp file in the same folder, then rename). The laptop
 * publish script (scripts/publish-vision-model.sh) writes the same file the
 * same way.
 */

import { randomUUID } from 'crypto'
import { promises as fs } from 'fs'
import path from 'path'
import {
  isModelId,
  isPlainFileName,
  isVisionModelType,
  modelEntryFile,
  type VisionModelType,
} from './activeModel'
import { type FinderManifest, parseFinderManifest } from './frameFinderManifest'
import { type ModelLocation, modelsBaseDir } from './modelPath'

export interface ActivePointer {
  id: string
  activatedAt: string
}

export class ModelFilesMissingError extends Error {
  readonly code = 'MODEL_FILES_MISSING'
  constructor(
    readonly modelPath: string,
    readonly missing: string[]
  ) {
    super(`Model files not found in ${modelPath}: ${missing.join(', ')}`)
  }
}

/** The pointer could not be written: this server's models folder is not its to change. */
export class ModelStoreNotWritableError extends Error {
  readonly code = 'MODELS_NOT_WRITABLE'
  constructor() {
    super(
      "This server's models folder is written only by publishing " +
        '(scripts/publish-vision-model.sh); activating a model here is not possible.'
    )
  }
}

const POINTER_FILE = 'active.json'
/** Only these are served: plain names directly inside the model folder. */
const SERVABLE_FILE = /\.(json|bin)$/

function typeDir(type: VisionModelType): string {
  return path.join(modelsBaseDir(), type)
}

function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | null)?.code
}

/**
 * Absolute path of one servable file of one model, or null.
 *
 * Null unless: the type is known, the id is a model id, the file is a plain
 * name ending in .json or .bin, and its real path is a regular file directly
 * inside the model folder, which itself really is <type>/<id> (no symlink
 * leaving it). Subfolders such as heldout/ are never reachable.
 */
export async function resolveModelFile(
  type: unknown,
  id: unknown,
  file: unknown
): Promise<string | null> {
  try {
    return await resolveModelFileOrThrow(type, id, file)
  } catch {
    return null
  }
}

/** A path, or a name inside one, that is not there: the answer is "no such file". */
const ABSENT = new Set(['ENOENT', 'ENOTDIR'])

/**
 * resolveModelFile, except that an error other than "not there" (EIO, EACCES,
 * ESTALE...) is thrown rather than read as a missing file.
 */
async function resolveModelFileOrThrow(
  type: unknown,
  id: unknown,
  file: unknown
): Promise<string | null> {
  if (!isVisionModelType(type) || !isModelId(id) || !isPlainFileName(file)) return null
  if (!SERVABLE_FILE.test(file)) return null
  try {
    const realTypeDir = await fs.realpath(typeDir(type))
    const realModelDir = await fs.realpath(path.join(realTypeDir, id))
    if (realModelDir !== path.join(realTypeDir, id)) return null
    const realFile = await fs.realpath(path.join(realModelDir, file))
    if (path.dirname(realFile) !== realModelDir) return null
    const stat = await fs.stat(realFile)
    return stat.isFile() ? realFile : null
  } catch (error) {
    if (ABSENT.has(errorCode(error) ?? '')) return null
    throw error
  }
}

/** True when the model folder holds its servable entry file (model.json; finder.json for a frame finder). */
export async function hasModel(type: VisionModelType, id: string): Promise<boolean> {
  return (await resolveModelFile(type, id, modelEntryFile(type))) !== null
}

/** What one TensorFlow.js model file lacks: itself (readable JSON) and every weight file it names. */
async function missingGraphModelFiles(
  location: ModelLocation,
  modelFile: string
): Promise<string[]> {
  const modelJson = await resolveModelFile(location.type, location.id, modelFile)
  if (!modelJson) return [modelFile]
  let manifest: unknown
  try {
    manifest = (JSON.parse(await fs.readFile(modelJson, 'utf8')) as { weightsManifest?: unknown })
      .weightsManifest
  } catch {
    return [`${modelFile} (not JSON)`]
  }
  if (!Array.isArray(manifest)) return [`${modelFile} (no weightsManifest)`]
  const missing: string[] = []
  for (const group of manifest) {
    const paths: unknown[] = Array.isArray(group?.paths) ? group.paths : []
    for (const p of paths) {
      if (!(await resolveModelFile(location.type, location.id, p))) missing.push(String(p))
    }
  }
  return missing
}

/**
 * What a model folder lacks before it can be served: its entry file and every
 * file that names. For most types the entry is model.json (readable JSON) and
 * every weight file its weightsManifest names; a frame finder's is finder.json,
 * which names two such model files. Empty when the model is complete.
 */
export async function missingModelFiles(location: ModelLocation): Promise<string[]> {
  const entry = modelEntryFile(location.type)
  if (location.type !== 'frame-finder') return missingGraphModelFiles(location, entry)
  const entryPath = await resolveModelFile(location.type, location.id, entry)
  if (!entryPath) return [entry]
  let manifest: FinderManifest | null
  try {
    manifest = parseFinderManifest(JSON.parse(await fs.readFile(entryPath, 'utf8')))
  } catch {
    return [`${entry} (not JSON)`]
  }
  if (!manifest) return [`${entry} (not a finder manifest)`]
  const missing: string[] = []
  for (const net of [manifest.find, manifest.refine]) {
    missing.push(...(await missingGraphModelFiles(location, net.model)))
  }
  return missing
}

async function readPointerOnce(type: VisionModelType): Promise<ActivePointer | null> {
  const text = await fs.readFile(path.join(typeDir(type), POINTER_FILE), 'utf8')
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return null // written whole (temp file + rename), so unparseable is malformed, not torn
  }
  if (typeof parsed !== 'object' || parsed === null) return null
  const { id, activatedAt } = parsed as { id?: unknown; activatedAt?: unknown }
  if (!isModelId(id) || typeof activatedAt !== 'string') return null
  return { id, activatedAt }
}

/**
 * The model served for this type, or null ("none") when the pointer is
 * missing, malformed, or names a folder without its entry file (model.json,
 * finder.json).
 *
 * Any other failure to read (EIO, EACCES, ESTALE twice...) is thrown, not
 * answered as "none": the question could not be answered, and the caller
 * says so (the /active route answers 503, which devices ask again later).
 * A read that lands on the rename (ESTALE or ENOENT on NFS) is tried once
 * more, at once.
 */
export async function readActiveModel(type: VisionModelType): Promise<ActivePointer | null> {
  if (!isVisionModelType(type)) return null
  let pointer: ActivePointer | null = null
  for (let attempt = 0; ; attempt++) {
    try {
      pointer = await readPointerOnce(type)
      break
    } catch (error) {
      const code = errorCode(error)
      if (attempt === 0 && (code === 'ESTALE' || code === 'ENOENT')) continue
      if (code === 'ENOENT') return null
      throw error
    }
  }
  if (!pointer) return null
  const entry = await resolveModelFileOrThrow(type, pointer.id, modelEntryFile(type))
  return entry === null ? null : pointer
}

async function writePointerAtomically(type: VisionModelType, pointer: ActivePointer | null) {
  const dir = typeDir(type)
  const target = path.join(dir, POINTER_FILE)
  const temp = path.join(dir, `.${POINTER_FILE}.${process.pid}.${randomUUID()}.tmp`)
  try {
    if (pointer === null) {
      await fs.rm(target, { force: true })
      return
    }
    await fs.writeFile(temp, `${JSON.stringify(pointer)}\n`, { mode: 0o644 })
    await fs.rename(temp, target)
  } catch (error) {
    await fs.rm(temp, { force: true }).catch(() => {})
    const code = errorCode(error)
    if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
      throw new ModelStoreNotWritableError()
    }
    throw error
  }
}

/**
 * Serve this model for its type. Throws ModelFilesMissingError when the folder
 * is not a complete model (nothing is changed then), ModelStoreNotWritableError
 * when the pointer cannot be written here.
 */
export async function activateModel(location: ModelLocation): Promise<ActivePointer> {
  const missing = await missingModelFiles(location)
  if (missing.length > 0) {
    throw new ModelFilesMissingError(`${location.type}/${location.id}`, missing)
  }
  const pointer = { id: location.id, activatedAt: new Date().toISOString() }
  await writePointerAtomically(location.type, pointer)
  return pointer
}

/** Serve no model for this type. */
export async function clearActiveModel(type: VisionModelType): Promise<void> {
  await writePointerAtomically(type, null)
}

/** True when the pointer names this model and its folder can be served. */
export async function isServed(location: ModelLocation): Promise<boolean> {
  return (await readActiveModel(location.type))?.id === location.id
}
