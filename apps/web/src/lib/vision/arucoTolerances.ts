/**
 * Three tolerances js-aruco2 lacks, so the app finds the corner markers the Abacus Studio prints,
 * whatever the frame's colour (Gitea #57) and however big they look.
 *
 * 1. Nested squares. A printed marker sits in a white ring one cell wide. On a darker frame the
 *    ring's outer edge is found as a second square just outside the black one, and js-aruco2's
 *    `notTooNear` keeps only the bigger of two squares within 10 px of each other: the outline,
 *    which never decodes. Here two squares whose perimeters differ by more than
 *    NESTED_PERIMETER_RATIO are both kept and decoding picks the real one; near-identical squares
 *    are still merged as before.
 * 2. Reading the cells. On a light frame the black square is traced a fraction of a cell too large,
 *    so its edge cells take in some of the white ring, and js-aruco2 drops a marker if any one of its
 *    24 edge cells is more than half white. Here each cell is read from its middle only (OpenCV's
 *    perspectiveRemoveIgnoredMarginPerCell) and up to MAX_BORDER_ERRORS edge cells may read white.
 *
 * Measured on 240 drawings of the Studio print at 720×1280: all four markers found 39 % → 87 %
 * (abacus at least a third of the picture wide 49 % → 98 %), each marker within 1.2 px. On 250 real
 * frames of the January abacus: 147 → 198, none lost, corners unchanged. On 400 drawings without
 * markers: never all four, as before. Four allowed edge errors placed a marker 300 px off.
 *
 * 3. Marker size. js-aruco2 outlines dark squares by comparing each pixel with the mean of a
 *    5-pixel box around it (window 2). That suits markers 30-45 px across. On a phone a few inches
 *    above the abacus they are about 60 px, their black insides break up and the outline is lost:
 *    all four were found on 8 of 147 frames of a real try. Here the outlines are traced at each of
 *    THRESHOLD_WINDOWS, every set is read, and overlapping hits count once (mergeOverlappingHits).
 *    Measured: that try 8 → 118 of 147 (OpenCV's own ArUco detector: 116); the 240 drawings 209 →
 *    220. Merging the outlines before reading instead lost markers on both (the near-duplicate kept
 *    was often the worse one), and one larger window alone cost the drawings 209 → 189.
 */

interface Point {
  x: number
  y: number
}

/** A candidate square from js-aruco2: four clockwise corners, flagged when merged into a neighbour. */
export type ArucoCandidate = Point[] & { tooNear?: boolean }

/** js-aruco2's thresholded, perspective-corrected square (`CV.Image`): nonzero = white. */
export interface BinaryImage {
  width: number
  height: number
  data: ArrayLike<number>
}

/** A marker as js-aruco2 reports one. */
export interface DetectedArucoMarker {
  id: number
  corners: Point[]
  hammingDistance: number
}

/** The parts of a js-aruco2 Detector this module replaces or uses. */
export interface ArucoDetectorInternals {
  dictionary: {
    markSize: number
    find: (bits: number[][]) => { id: number; distance: number } | null | undefined
  }
  rotate: (bits: number[][]) => number[][]
  rotate2: (corners: Point[], rotation: number) => Point[]
  notTooNear: (candidates: ArucoCandidate[], minDist: number) => ArucoCandidate[]
  getMarker: (image: BinaryImage, candidate: Point[]) => DetectedArucoMarker | null
  // Used by the detect below: js-aruco2's work images and stages
  grey: unknown
  thres: unknown
  binary: unknown
  contours: Point[][]
  candidates: ArucoCandidate[]
  findCandidates: (
    contours: Point[][],
    minSize: number,
    epsilon: number,
    minLength: number
  ) => ArucoCandidate[]
  clockwiseCorners: (candidates: ArucoCandidate[]) => ArucoCandidate[]
  findMarkers: (
    grey: unknown,
    candidates: ArucoCandidate[],
    warpSize: number
  ) => DetectedArucoMarker[]
  detect: (image: RgbaImage) => DetectedArucoMarker[]
}

/** A picture to search, as ImageData has it. */
export interface RgbaImage {
  width: number
  height: number
  data: ArrayLike<number>
}

/** js-aruco2's image helpers (its global `CV`) that the detect below uses. */
export interface ArucoImageHelpers {
  grayscale: (image: RgbaImage, grey: unknown) => void
  adaptiveThreshold: (grey: unknown, thres: unknown, window: number, threshold: number) => void
  findContours: (thres: unknown, binary: unknown) => Point[][]
}

/** Two close squares are a tile outline and its marker, not one square found twice, above this. */
export const NESTED_PERIMETER_RATIO = 1.15
/** Share of each cell's width ignored at each of its edges when reading it. */
export const CELL_MARGIN = 0.13
/** Edge cells of the marker's black border that may read white. */
export const MAX_BORDER_ERRORS = 2
/** Box-blur radii (px) of the adaptive thresholds the square outlines are traced at. js-aruco2: 2. */
export const THRESHOLD_WINDOWS = [2, 8] as const

function perimeter(poly: Point[]): number {
  let p = 0
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    p += Math.hypot(poly[i].x - poly[j].x, poly[i].y - poly[j].y)
  }
  return p
}

/** js-aruco2's `notTooNear`, except that clearly nested squares are both kept. */
export function notTooNearKeepingNested(
  candidates: ArucoCandidate[],
  minDist: number
): ArucoCandidate[] {
  for (let i = 0; i < candidates.length; ++i) {
    for (let j = i + 1; j < candidates.length; ++j) {
      let dist = 0
      for (let k = 0; k < 4; ++k) {
        const dx = candidates[i][k].x - candidates[j][k].x
        const dy = candidates[i][k].y - candidates[j][k].y
        dist += dx * dx + dy * dy
      }
      if (dist / 4 >= minDist * minDist) continue
      const pi = perimeter(candidates[i])
      const pj = perimeter(candidates[j])
      if (Math.max(pi, pj) / Math.min(pi, pj) > NESTED_PERIMETER_RATIO) continue
      if (pi < pj) candidates[i].tooNear = true
      else candidates[j].tooNear = true
    }
  }
  return candidates.filter((c) => !c.tooNear)
}

/** js-aruco2's `getMarker`, reading each cell's middle and allowing a few white border cells. */
export function readMarkerTolerantly(
  detector: Pick<ArucoDetectorInternals, 'dictionary' | 'rotate' | 'rotate2'>,
  image: BinaryImage,
  candidate: Point[]
): DetectedArucoMarker | null {
  const n = detector.dictionary.markSize
  const cell = Math.floor(image.width / n)
  const margin = Math.round(cell * CELL_MARGIN)
  const inner = cell - 2 * margin
  const half = Math.floor((inner * inner) / 2)
  const isWhite = (row: number, col: number) => {
    let white = 0
    const top = row * cell + margin
    const left = col * cell + margin
    for (let y = top; y < top + inner; ++y) {
      for (let x = left; x < left + inner; ++x) {
        if (image.data[y * image.width + x] !== 0) ++white
      }
    }
    return white > half
  }

  let borderWhite = 0
  for (let row = 0; row < n; ++row) {
    const step = row === 0 || row === n - 1 ? 1 : n - 1
    for (let col = 0; col < n; col += step) {
      if (isWhite(row, col)) ++borderWhite
    }
  }
  if (borderWhite > MAX_BORDER_ERRORS) return null

  let bits: number[][] = []
  for (let row = 0; row < n - 2; ++row) {
    bits[row] = []
    for (let col = 0; col < n - 2; ++col) bits[row][col] = isWhite(row + 1, col + 1) ? 1 : 0
  }

  let best: { id: number; distance: number } | null = null
  let rotation = 0
  for (let i = 0; i < 4; ++i) {
    const found = detector.dictionary.find(bits)
    if (found && (best === null || found.distance < best.distance)) {
      best = found
      rotation = i
      if (best.distance === 0) break
    }
    bits = detector.rotate(bits)
  }
  if (!best) return null
  return {
    id: best.id,
    corners: detector.rotate2(candidate, 4 - rotation),
    hammingDistance: best.distance,
  }
}

/**
 * One hit per marker id: the one whose pattern matched best. Two hits tied for best are ambiguous and
 * that id is dropped for this picture. A stray square can decode as one of our ids (id 0 is a black
 * square with one white stripe); without this the last hit replaced the real corner and a stray
 * counted towards "all four".
 */
export function bestHitPerId<M extends { id: number; hammingDistance?: number }>(hits: M[]): M[] {
  const best = new Map<number, { hit: M; tied: boolean }>()
  for (const hit of hits) {
    const d = hit.hammingDistance ?? 0
    const seen = best.get(hit.id)
    if (!seen || d < (seen.hit.hammingDistance ?? 0)) best.set(hit.id, { hit, tied: false })
    else if (d === (seen.hit.hammingDistance ?? 0)) seen.tied = true
  }
  return [...best.values()].filter((b) => !b.tied).map((b) => b.hit)
}

function centreOf(corners: Point[]): Point {
  let x = 0
  let y = 0
  for (const p of corners) {
    x += p.x
    y += p.y
  }
  return { x: x / corners.length, y: y / corners.length }
}

function contains(square: Point[], p: Point): boolean {
  let sign = 0
  for (let i = 0; i < square.length; i++) {
    const a = square[i]
    const b = square[(i + 1) % square.length]
    const side = Math.sign((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x))
    if (side === 0) continue
    if (sign === 0) sign = side
    else if (side !== sign) return false
  }
  return true
}

/**
 * One hit per place. Markers on the abacus never overlap, so two hits that do (either's centre
 * inside the other's square) are one marker read twice: by both thresholds, or once as itself and
 * once as the outline of the white ring round it, which the coarser threshold sometimes reads as
 * another id. The better-matching hit is kept, the earlier on a tie. Hits apart are all kept, even
 * with one id, for bestHitPerId to judge.
 */
export function mergeOverlappingHits<
  M extends { id: number; corners: Point[]; hammingDistance?: number },
>(hits: M[]): M[] {
  const kept: M[] = []
  for (const hit of hits) {
    const c = centreOf(hit.corners)
    const i = kept.findIndex(
      (k) => contains(k.corners, c) || contains(hit.corners, centreOf(k.corners))
    )
    if (i < 0) kept.push(hit)
    else if ((hit.hammingDistance ?? 0) < (kept[i].hammingDistance ?? 0)) kept[i] = hit
  }
  return kept
}

/** js-aruco2's `detect`, with the square outlines traced at each of THRESHOLD_WINDOWS. */
export function detectAtSeveralWindows(
  detector: ArucoDetectorInternals,
  cv: ArucoImageHelpers,
  image: RgbaImage
): DetectedArucoMarker[] {
  cv.grayscale(image, detector.grey)
  const hits: DetectedArucoMarker[] = []
  for (const radius of THRESHOLD_WINDOWS) {
    cv.adaptiveThreshold(detector.grey, detector.thres, radius, 7)
    detector.contours = cv.findContours(detector.thres, detector.binary)
    // js-aruco2's own stage settings
    const candidates = detector.findCandidates(detector.contours, image.width * 0.01, 0.05, 10)
    detector.candidates = detector.notTooNear(detector.clockwiseCorners(candidates), 10)
    hits.push(...detector.findMarkers(detector.grey, detector.candidates, 49))
  }
  return mergeOverlappingHits(hits)
}

/**
 * Give one js-aruco2 Detector all three tolerances (its own methods; the library is untouched).
 * `cv` is the library's global `CV`.
 */
export function applyArucoTolerances(
  detector: ArucoDetectorInternals,
  cv: ArucoImageHelpers
): void {
  detector.notTooNear = notTooNearKeepingNested
  detector.getMarker = (image, candidate) => readMarkerTolerantly(detector, image, candidate)
  detector.detect = (image) => detectAtSeveralWindows(detector, cv, image)
}
