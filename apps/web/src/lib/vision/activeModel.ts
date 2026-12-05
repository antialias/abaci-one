/**
 * Which vision model is being served, and where its files are.
 *
 * Shared by the browser loaders (column classifier, boundary detector), the
 * server's model store and model paths, and the Node check in
 * scripts/train-column-classifier/check-browser-path.ts. No Node imports here:
 * this file ships to the browser.
 *
 * A model is addressed by type and id: its files are served from
 * /api/vision/models/<type>/<id>/<file>, and /api/vision/models/<type>/active
 * names the id being served (404 when none is).
 */

export const VISION_MODEL_TYPES = [
  'column-classifier',
  'boundary-detector',
  'frame-finder',
  'column-counter',
] as const
export type VisionModelType = (typeof VISION_MODEL_TYPES)[number]

/**
 * The file every model folder of this type holds, which names the rest: a
 * TensorFlow.js model.json, or for the frame finder its finder.json, which
 * names its two networks' model files (frameFinderManifest.ts).
 */
export function modelEntryFile(type: VisionModelType): string {
  return type === 'frame-finder' ? 'finder.json' : 'model.json'
}

export function isVisionModelType(value: unknown): value is VisionModelType {
  return typeof value === 'string' && (VISION_MODEL_TYPES as readonly string[]).includes(value)
}

/** A model id (its folder name): letters, digits, dash, underscore; starts with a letter or digit. */
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/

export function isModelId(value: unknown): value is string {
  return typeof value === 'string' && MODEL_ID.test(value)
}

/** A file name inside a model folder: letters, digits, dot, dash, underscore; no leading dot. */
const FILE_NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$/

export function isPlainFileName(value: unknown): value is string {
  return typeof value === 'string' && FILE_NAME.test(value)
}

export function activeModelUrl(type: VisionModelType, baseUrl = ''): string {
  return `${baseUrl}/api/vision/models/${type}/active`
}

export function modelFileUrl(
  type: VisionModelType,
  id: string,
  file: string,
  baseUrl = ''
): string {
  return `${baseUrl}/api/vision/models/${type}/${id}/${file}`
}

export interface ActiveModel {
  id: string
  activatedAt: string
  /** URL of model.json; tfjs resolves the weight files beside it. (A frame finder has none: see fileUrl.) */
  modelUrl: string
  /** URL of another file in the same model folder (e.g. preprocessing.json). */
  fileUrl: (file: string) => string
}

export type ActiveModelLookup =
  | { kind: 'active'; model: ActiveModel }
  /** The server answered 404: no model of this type is served. */
  | { kind: 'none' }
  /** The question could not be answered (network, 5xx, an unusable body). */
  | { kind: 'unavailable' }

export interface LookupOptions {
  /** Origin to prefix, e.g. "http://localhost:3034". Empty in the browser. */
  baseUrl?: string
  fetch?: typeof fetch
}

/** Ask the server, once, which model of this type is being served. */
export async function lookupActiveModel(
  type: VisionModelType,
  options: LookupOptions = {}
): Promise<ActiveModelLookup> {
  const baseUrl = options.baseUrl ?? ''
  const doFetch = options.fetch ?? fetch
  try {
    const response = await doFetch(activeModelUrl(type, baseUrl), { cache: 'no-store' })
    if (response.status === 404) return { kind: 'none' }
    if (!response.ok) return { kind: 'unavailable' }
    const body = (await response.json()) as { id?: unknown; activatedAt?: unknown }
    if (!isModelId(body.id)) return { kind: 'unavailable' }
    const id = body.id
    return {
      kind: 'active',
      model: {
        id,
        activatedAt: typeof body.activatedAt === 'string' ? body.activatedAt : '',
        modelUrl: modelFileUrl(type, id, 'model.json', baseUrl),
        fileUrl: (file: string) => modelFileUrl(type, id, file, baseUrl),
      },
    }
  } catch {
    return { kind: 'unavailable' }
  }
}

/** After a failed lookup, or an answer of "none", the next one waits at least this long. */
export const RETRY_AFTER_FAILURE_MS = 30_000

export interface ActiveModelSource {
  /**
   * What the server says, remembered for a while: "none" and "unavailable"
   * are each answered from memory, without a request, until
   * RETRY_AFTER_FAILURE_MS have passed; the next caller after that asks
   * again (a model published mid-session is found without a page load). No
   * timers: the clock is read when a caller asks.
   */
  lookup(): Promise<ActiveModelLookup>
  /** Forget everything (resetModelState). */
  reset(): void
}

export function createActiveModelSource(
  type: VisionModelType,
  options: LookupOptions & { now?: () => number } = {}
): ActiveModelSource {
  const now = options.now ?? (() => Date.now())
  let remembered: { kind: 'none' | 'unavailable'; at: number } | null = null
  return {
    async lookup() {
      if (remembered !== null && now() - remembered.at < RETRY_AFTER_FAILURE_MS) {
        return { kind: remembered.kind }
      }
      const result = await lookupActiveModel(type, options)
      remembered = result.kind === 'active' ? null : { kind: result.kind, at: now() }
      return result
    },
    reset() {
      remembered = null
    },
  }
}
