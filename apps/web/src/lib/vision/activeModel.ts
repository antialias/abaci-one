/**
 * Which vision model is being served, and where its files are.
 *
 * Shared by the browser loaders (column classifier, boundary detector), the
 * server's model store and the Node check in
 * scripts/train-column-classifier/check-browser-path.ts. No Node imports here:
 * this file ships to the browser.
 *
 * A model is addressed by type and id: its files are served from
 * /api/vision/models/<type>/<id>/<file>, and /api/vision/models/<type>/active
 * names the id being served (404 when none is).
 */

export const VISION_MODEL_TYPES = ['column-classifier', 'boundary-detector'] as const
export type VisionModelType = (typeof VISION_MODEL_TYPES)[number]

export function isVisionModelType(value: unknown): value is VisionModelType {
  return typeof value === 'string' && (VISION_MODEL_TYPES as readonly string[]).includes(value)
}

/** Letters, digits, dot, dash, underscore; not starting with a dot (so never "." or ".."). */
const PLAIN_NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/

export function isPlainName(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 200 && PLAIN_NAME.test(value)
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
  /** URL of model.json; tfjs resolves the weight files beside it. */
  modelUrl: string
  /** URL of another file in the same model folder (e.g. preprocessing.json). */
  fileUrl: (file: string) => string
}

export interface FetchActiveModelOptions {
  /** Origin to prefix, e.g. "http://localhost:3034". Empty in the browser. */
  baseUrl?: string
  fetch?: typeof fetch
}

/**
 * Ask the server which model of this type is being served.
 * Returns null when none is (404), when the answer is unusable, or when the
 * request fails: every caller treats all three as "no model".
 */
export async function fetchActiveModel(
  type: VisionModelType,
  options: FetchActiveModelOptions = {}
): Promise<ActiveModel | null> {
  const baseUrl = options.baseUrl ?? ''
  const doFetch = options.fetch ?? fetch
  try {
    const response = await doFetch(activeModelUrl(type, baseUrl), { cache: 'no-store' })
    if (!response.ok) return null
    const body = (await response.json()) as { id?: unknown; activatedAt?: unknown }
    if (!isPlainName(body.id)) return null
    const id = body.id
    return {
      id,
      activatedAt: typeof body.activatedAt === 'string' ? body.activatedAt : '',
      modelUrl: modelFileUrl(type, id, 'model.json', baseUrl),
      fileUrl: (file: string) => modelFileUrl(type, id, file, baseUrl),
    }
  } catch {
    return null
  }
}
