/**
 * How a stretch is laid out as a trail (A39 D4, the owner's sketches 7 and
 * 8 in `docs/practice-kinds/design/counting-by/`, geometry from their
 * `trail-source/sheet.html`): the start, one hop per addition, the stops
 * between, the answer box at the end; one row, two rows, or zoomed out
 * with a row of pips for the run. Pure: the view and the watcher draw what
 * this returns, in a viewBox `TRAIL_WIDTH` wide.
 *
 * - 1 to 4 hops: one row, full size.
 * - 5 to 10 hops: two rows, small; the first holds ⌈n/2⌉ hops, the second
 *   starts with a continuation dot, set in from the start's column.
 * - Zoomed out: a running sum whose run holds more than one stretch in the
 *   part (`pips` with two or more labels): the first three hops and the
 *   last are drawn, three dots stand for those between, and a pip for each
 *   stretch of the run sits above, ten to a row.
 * - More than 10 hops otherwise (the ladder never makes one): zoomed, no pips.
 */

/** The viewBox's width (the sketches' card, less its margins) */
export const TRAIL_WIDTH = 346

const W = TRAIL_WIDTH

/** A node of the trail: `offset` is additions from the stretch's start (0 … hops) */
export interface TrailNode {
  kind: 'start' | 'stop' | 'end' | 'join'
  offset: number
  x: number
  y: number
}

/** One hop: the addition at `offset` (1 … hops), its arc and its pill */
export interface TrailHop {
  offset: number
  term: number
  /** "+3", "−4" (U+2212) */
  label: string
  /** The arc, from the node before to the node at `offset` */
  path: string
  pillX: number
  pillY: number
}

/** The dots that stand for the hops a zoomed trail does not draw: offsets after `from`, before `to` */
export interface TrailGap {
  from: number
  to: number
  y: number
  dots: number[]
  /** Where a check-in on the way among the hidden stops is shown */
  midX: number
}

export interface TrailPip {
  /** The last number its stretch adds (10, 20, …) */
  label: number
  state: 'done' | 'here' | 'todo'
  x: number
  y: number
}

export interface TrailLayout {
  hops: number
  rows: 1 | 2
  /** Small nodes: two rows, or zoomed */
  small: boolean
  zoomed: boolean
  nodes: TrailNode[]
  arcs: TrailHop[]
  gap: TrailGap | null
  /** The dashed turn from the first row to the second */
  turn: string | null
  pips: TrailPip[]
  /** The viewBox: from `top`, `height` tall */
  top: number
  height: number
}

export interface TrailInput {
  /** The stretch's terms, signed, in order */
  terms: readonly number[]
  /** The chain is a running sum */
  running: boolean
  /**
   * The stretches of this run in this part: each one's last term (its
   * label), and the index of this one. Absent, or one label: no pips
   */
  pips?: { labels: readonly number[]; at: number }
}

/** A term on its pill: +3, −4 */
export function termLabel(term: number): string {
  return term < 0 ? `−${Math.abs(term)}` : `+${term}`
}

const PIP_W = 26
const PIP_GAP = 6
const PIP_TOP = 34
const PIP_ROW = 30
const PIPS_PER_ROW = 10
/** Where the second row's first dot sits: clear of the start box's column (x 26) */
const ROW2_X0 = 62

/** Evenly spaced x from x0 to x1, `n` intervals */
const spread = (x0: number, x1: number, n: number): number[] =>
  Array.from({ length: n + 1 }, (_, i) => x0 + ((x1 - x0) * i) / Math.max(1, n))

function arc(a: number, b: number, y: number, small: boolean) {
  const top = y - (small ? 20 : 30)
  const peak = y - (small ? 52 : 74)
  const mid = (a + b) / 2
  return {
    path: `M ${a + 6} ${top} Q ${mid} ${peak} ${b - 6} ${top}`,
    pillX: mid,
    // The pill's centre: the sketch's label line, less half its font, plus its padding
    pillY: (top + peak) / 2 - (small ? 6 : 10) - (small ? 13 : 17) / 2 + 5,
  }
}

/** Whether a stretch is drawn zoomed out */
export function isZoomed(input: TrailInput): boolean {
  const n = input.terms.length
  if (n > 10) return true
  return input.running && (input.pips?.labels.length ?? 0) > 1 && n > 5
}

export function layoutTrail(input: TrailInput): TrailLayout {
  const terms = input.terms
  const n = terms.length
  const zoomed = isZoomed(input)
  const pipsOn = zoomed && (input.pips?.labels.length ?? 0) > 1 ? input.pips : undefined
  const pipRows = pipsOn ? Math.ceil(pipsOn.labels.length / PIPS_PER_ROW) : 0

  const hop = (offset: number, a: number, b: number, y: number, small: boolean): TrailHop => ({
    offset,
    term: terms[offset - 1],
    label: termLabel(terms[offset - 1]),
    ...arc(a, b, y, small),
  })

  const pips: TrailPip[] = []
  if (pipsOn) {
    const x0 = (W - (PIPS_PER_ROW * PIP_W + (PIPS_PER_ROW - 1) * PIP_GAP)) / 2
    pipsOn.labels.forEach((label, i) => {
      pips.push({
        label,
        state: i < pipsOn.at ? 'done' : i === pipsOn.at ? 'here' : 'todo',
        x: x0 + (i % PIPS_PER_ROW) * (PIP_W + PIP_GAP),
        y: PIP_TOP + Math.floor(i / PIPS_PER_ROW) * PIP_ROW,
      })
    })
  }

  if (zoomed) {
    // The sketches' trail sits 190 below the pips' top with one row of
    // them, 220 with two; with none, as a single row
    const y = pipRows > 0 ? 160 + PIP_ROW * pipRows : 150
    const offsets = [0, 1, 2, 3, n - 1, n]
    const xs = spread(32, W - 34, offsets.length - 1)
    const nodes: TrailNode[] = offsets.map((offset, i) => ({
      kind: i === 0 ? 'start' : i === offsets.length - 1 ? 'end' : 'stop',
      offset,
      x: xs[i],
      y,
    }))
    const arcs = [1, 2, 3].map((o) => hop(o, xs[o - 1], xs[o], y, true))
    arcs.push(hop(n, xs[4], xs[5], y, true))
    const dots = [1, 2, 3].map((k) => xs[3] + ((xs[4] - xs[3]) * k) / 4)
    const top = pipRows > 0 ? PIP_TOP - 6 : y - 58
    return {
      hops: n,
      rows: 1,
      small: true,
      zoomed: true,
      nodes,
      arcs,
      gap: { from: 3, to: n - 1, y, dots, midX: (xs[3] + xs[4]) / 2 },
      turn: null,
      pips,
      top,
      height: y + 50 - top,
    }
  }

  if (n <= 4) {
    const y = 150
    const xs = spread(36, W - 40, n)
    const nodes: TrailNode[] = xs.map((x, offset) => ({
      kind: offset === 0 ? 'start' : offset === n ? 'end' : 'stop',
      offset,
      x,
      y,
    }))
    const arcs = terms.map((_, i) => hop(i + 1, xs[i], xs[i + 1], y, false))
    const top = y - 82
    return {
      hops: n,
      rows: 1,
      small: false,
      zoomed: false,
      nodes,
      arcs,
      gap: null,
      turn: null,
      pips,
      top,
      height: y + 64 - top,
    }
  }

  // Two rows (sketch 6): the first ⌈n/2⌉ hops, then a dot that carries on
  const first = Math.ceil(n / 2)
  const y1 = 120
  const y2 = 230
  const xa = spread(26, W - 30, first)
  // The second row starts in from the start box's column, so a start's
  // picture hanging on its line under the start box never runs through it
  const xb = spread(ROW2_X0, W - 34, n - first)
  const nodes: TrailNode[] = [
    ...xa.map((x, offset) => ({
      kind: (offset === 0 ? 'start' : 'stop') as TrailNode['kind'],
      offset,
      x,
      y: y1,
    })),
    ...xb.map((x, i) => ({
      kind: (i === 0 ? 'join' : first + i === n ? 'end' : 'stop') as TrailNode['kind'],
      offset: first + i,
      x,
      y: y2,
    })),
  ]
  const arcs = [
    ...Array.from({ length: first }, (_, i) => hop(i + 1, xa[i], xa[i + 1], y1, true)),
    ...Array.from({ length: n - first }, (_, i) => hop(first + i + 1, xb[i], xb[i + 1], y2, true)),
  ]
  const xEnd = xa[first]
  const turn = `M ${xEnd} ${y1 + 14} C ${xEnd + 24} ${y1 + 56}, ${xb[0] + 14} ${y1 + 30}, ${xb[0]} ${y2 - 16}`
  const top = y1 - 58
  return {
    hops: n,
    rows: 2,
    small: true,
    zoomed: false,
    nodes,
    arcs,
    gap: null,
    turn,
    pips,
    top,
    height: y2 + 50 - top,
  }
}

/** The node a chain offset is drawn at; null when a zoomed trail hides it */
export function nodeAt(layout: TrailLayout, offset: number): TrailNode | null {
  return layout.nodes.find((n) => n.offset === offset && n.kind !== 'join') ?? null
}
