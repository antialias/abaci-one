/**
 * How the phone cuts a soroban (Gitea #70): with the Studio abacus's own slot cut (slotCut.ts),
 * on a "virtual quad". A port of cut_soroban1.py's `virtual_quad`
 * (~/abaci-vision-data/derived/studio2/slots/).
 *
 * The counter finds the soroban's rods as a row u_k = a + b k, in shares of the found quad's
 * width (columnCounter.ts rodRow). The virtual quad is that quad stretched across so the Studio
 * layout at n columns (slot k at 11.25 + 13 k of W(n) mm) lands on the rods:
 * u0 = a − 11.25 b / 13 and u1 = a + (W(n) − 11.25) b / 13, and from V0 to V1 of the quad's
 * depth. The phone sends it as the corners, so the laptop cuts a soroban exactly as it cuts a
 * Studio abacus.
 *
 * The depth span belongs to the column reader: it was taught on cuts at one span. A served
 * reader's folder names it in soroban-cut.json; a folder without one was taught at 0..1.
 */

import type { QuadCorners } from '@/types/vision'
import { createActiveModelSource } from './activeModel'
import type { RodRow } from './columnCounter'
import { apply3, perspective, type Quad, type Vec2 } from './frameFinder'
import { quadOf, quadWidthMm } from './slotCut'

/** The virtual quad's depth, top to bottom, as shares of the found quad's depth */
export interface SorobanDepth {
  v0: number
  v1: number
}

/** A reader without soroban-cut.json was taught on cuts at the quad's own depth */
export const DEFAULT_SOROBAN_DEPTH: SorobanDepth = { v0: 0, v1: 1 }

/**
 * soroban-cut.json, beside a served reader's model.json: { "version": 1, "depth": [V0, V1] }.
 * Null when it is not one this app can use.
 */
export function parseSorobanCut(value: unknown): SorobanDepth | null {
  if (typeof value !== 'object' || value === null) return null
  const { version, depth } = value as Record<string, unknown>
  if (version !== 1 || !Array.isArray(depth) || depth.length !== 2) return null
  const [v0, v1] = depth
  if (typeof v0 !== 'number' || typeof v1 !== 'number') return null
  if (!(v0 >= -1 && v0 < v1 && v1 <= 2)) return null
  return { v0, v1 }
}

const UNIT: Quad = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
]

/** The corners on which the Studio slot layout at n columns lands on the rod row of these corners */
export function virtualQuad(
  corners: QuadCorners,
  row: RodRow,
  n: number,
  depth: SorobanDepth
): QuadCorners {
  const { a, b } = row
  const u0 = a - (11.25 * b) / 13
  const u1 = a + ((quadWidthMm(n) - 11.25) * b) / 13
  const H = perspective(UNIT, quadOf(corners))
  const at = (u: number, v: number) => {
    const [x, y]: Vec2 = apply3(H, [u, v])
    return { x, y }
  }
  return {
    topLeft: at(u0, depth.v0),
    topRight: at(u1, depth.v0),
    bottomRight: at(u1, depth.v1),
    bottomLeft: at(u0, depth.v1),
  }
}

const reader = createActiveModelSource('column-classifier')

/**
 * The served reader's depth span: its soroban-cut.json, or the default when it has none or no
 * reader is served; `depth` null when its soroban-cut.json is not one this page can use (then no
 * soroban is cut). Null when the question could not be answered (asked again later).
 */
export async function loadSorobanDepth(): Promise<{ depth: SorobanDepth | null } | null> {
  const lookup = await reader.lookup()
  if (lookup.kind === 'none') return { depth: DEFAULT_SOROBAN_DEPTH }
  if (lookup.kind === 'unavailable') return null
  let response: Response
  try {
    response = await fetch(lookup.model.fileUrl('soroban-cut.json'))
  } catch {
    return null
  }
  if (response.status === 404) return { depth: DEFAULT_SOROBAN_DEPTH }
  if (!response.ok) return null
  const depth = parseSorobanCut(await response.json().catch(() => null))
  if (!depth)
    console.error('[sorobanCut] The served reader names a soroban cut this page cannot make')
  return { depth }
}
