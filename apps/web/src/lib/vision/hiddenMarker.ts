/**
 * Where a hidden corner marker is, from the other three.
 *
 * The four markers sit at the corners of a rectangle on the abacus, and each is a square printed
 * square to the frame. In the picture the rectangle is seen in perspective, so a parallelogram
 * from the three centres misses the fourth (measured: 14 px typical, 31 px for the worst tenth, on
 * drawings with markers 220 px apart). Instead each pair of opposite sides is followed to its
 * vanishing point, found from the side between two found markers and the found markers' own
 * edges along it; the hidden centre is where the two sides through it meet: 4 px typical, 8 px for
 * the worst tenth on those drawings, and 10 px / 17 px on a real try with markers 460 px apart.
 *
 * Nothing is returned when the answer is doubtful: fewer than three markers, three in a line, or
 * this answer far from the parallelogram's (a misread marker). A steep view legitimately puts the
 * parallelogram's answer 30 % of a side off; misread frames put it more than a whole side off.
 */

interface Point {
  x: number
  y: number
}

/** A found marker: its corners in its own order round the square, and its centre. */
export interface FoundMarker {
  topLeft: Point
  topRight: Point
  bottomRight: Point
  bottomLeft: Point
  center: Point
}

/** Ids 0-3 go round the rectangle: top-left, top-right, bottom-right, bottom-left. */
const NEIGHBOURS: Record<number, [number, number]> = { 0: [1, 3], 1: [0, 2], 2: [1, 3], 3: [0, 2] }
const OPPOSITE: Record<number, number> = { 0: 2, 1: 3, 2: 0, 3: 1 }

/** Disagreement with the parallelogram, as a share of the shorter found side, beyond which we give up. */
export const MAX_DISAGREEMENT = 0.4
/** The side between found markers outweighs one marker edge by its length over this. */
const LONG_SIDE_WEIGHT_PX = 10

type Vec3 = [number, number, number]

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

/** The line through two points, scaled so its first two terms are a unit normal. */
function lineThrough(p: Point, q: Point): Vec3 {
  const l = cross([p.x, p.y, 1], [q.x, q.y, 1])
  const n = Math.hypot(l[0], l[1])
  return [l[0] / n, l[1] / n, l[2] / n]
}

/** The unit eigenvector of the smallest eigenvalue of a symmetric 3×3 matrix (Jacobi rotations). */
function smallestEigenvector(m: number[][]): Vec3 {
  const a = m.map((row) => [...row])
  const v = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ]
  for (let sweep = 0; sweep < 50; sweep++) {
    const off = Math.abs(a[0][1]) + Math.abs(a[0][2]) + Math.abs(a[1][2])
    if (off < 1e-15) break
    for (const [p, q] of [
      [0, 1],
      [0, 2],
      [1, 2],
    ]) {
      if (Math.abs(a[p][q]) < 1e-18) continue
      const theta = (a[q][q] - a[p][p]) / (2 * a[p][q])
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1))
      const c = 1 / Math.sqrt(t * t + 1)
      const s = t * c
      for (let k = 0; k < 3; k++) {
        const akp = a[k][p]
        const akq = a[k][q]
        a[k][p] = c * akp - s * akq
        a[k][q] = s * akp + c * akq
      }
      for (let k = 0; k < 3; k++) {
        const apk = a[p][k]
        const aqk = a[q][k]
        a[p][k] = c * apk - s * aqk
        a[q][k] = s * apk + c * aqk
      }
      for (let k = 0; k < 3; k++) {
        const vkp = v[k][p]
        const vkq = v[k][q]
        v[k][p] = c * vkp - s * vkq
        v[k][q] = s * vkp + c * vkq
      }
    }
  }
  let best = 0
  for (let i = 1; i < 3; i++) if (a[i][i] < a[best][best]) best = i
  return [v[0][best], v[1][best], v[2][best]]
}

/** The point nearest (least squares) to all the weighted lines; may be at infinity. */
function vanishingPoint(lines: Vec3[], weights: number[]): Vec3 {
  const m = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ]
  lines.forEach((l, n) => {
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[i][j] += weights[n] * l[i] * l[j]
  })
  return smallestEigenvector(m)
}

function cornersOf(m: FoundMarker): Point[] {
  return [m.topLeft, m.topRight, m.bottomRight, m.bottomLeft]
}

/**
 * The line through `near` that runs parallel, on the abacus, to the side from `from` to `to`.
 * Its vanishing point is found from that side and, of each found marker, the two edges most nearly
 * along it (a marker may be printed turned a quarter; its edges are still square to the frame).
 */
function parallelThrough(near: Point, from: Point, to: Point, found: FoundMarker[]): Vec3 {
  const lines: Vec3[] = [lineThrough(from, to)]
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  const weights: number[] = [length / LONG_SIDE_WEIGHT_PX]
  const dx = (to.x - from.x) / length
  const dy = (to.y - from.y) / length
  for (const marker of found) {
    const c = cornersOf(marker)
    const along = [0, 1, 2, 3]
      .map((i) => {
        const p = c[i]
        const q = c[(i + 1) % 4]
        const e = Math.hypot(q.x - p.x, q.y - p.y)
        return { i, alignment: e > 0 ? Math.abs(((q.x - p.x) * dx + (q.y - p.y) * dy) / e) : 0 }
      })
      .sort((a, b) => b.alignment - a.alignment)
      .slice(0, 2)
    for (const { i } of along) {
      lines.push(lineThrough(c[i], c[(i + 1) % 4]))
      weights.push(1)
    }
  }
  return cross([near.x, near.y, 1], vanishingPoint(lines, weights))
}

/**
 * The centre of the one corner marker (id 0-3) missing from `markers`, or null when there isn't
 * exactly one missing or the answer is doubtful (see the module note).
 */
export function inferHiddenMarker(
  markers: ReadonlyMap<number, FoundMarker>
): { id: number; center: Point } | null {
  const missing = [0, 1, 2, 3].filter((id) => !markers.has(id))
  if (missing.length !== 1) return null
  const id = missing[0]
  const [a, b] = NEIGHBOURS[id]
  const o = OPPOSITE[id]
  const A = markers.get(a)!.center
  const B = markers.get(b)!.center
  const O = markers.get(o)!.center
  const shorter = Math.min(Math.hypot(A.x - O.x, A.y - O.y), Math.hypot(B.x - O.x, B.y - O.y))
  // three in a line (or on top of each other) leave no rectangle to complete
  const area = Math.abs((A.x - O.x) * (B.y - O.y) - (A.y - O.y) * (B.x - O.x))
  if (shorter < 1 || area < 0.05 * shorter * shorter) return null

  const found = [a, b, o].map((k) => markers.get(k)!)
  // The hidden corner's side from b runs parallel to O→A; its side from a, to O→B.
  const fromB = parallelThrough(B, O, A, found)
  const fromA = parallelThrough(A, O, B, found)
  const meet = cross(fromB, fromA)
  if (Math.abs(meet[2]) < 1e-12) return null
  const center = { x: meet[0] / meet[2], y: meet[1] / meet[2] }

  const parallelogram = { x: A.x + B.x - O.x, y: A.y + B.y - O.y }
  const disagreement = Math.hypot(center.x - parallelogram.x, center.y - parallelogram.y)
  if (!(disagreement <= MAX_DISAGREEMENT * shorter)) return null
  return { id, center }
}
