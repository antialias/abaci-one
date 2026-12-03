/**
 * The trail's layout (A39 D4): one row up to four hops, two rows from five
 * to ten (the first with ⌈n/2⌉, the second from a dot), zoomed out for a
 * running sum whose run holds more than one stretch (the first three hops
 * and the last, three dots, pips ten to a row), and zoomed with no pips past
 * ten hops otherwise. Pure.
 */

import { describe, expect, it } from 'vitest'
import { isZoomed, layoutTrail, nodeAt, termLabel, TRAIL_WIDTH } from '../browser/trailLayout'

const same = (step: number, n: number) => Array.from({ length: n }, () => step)
const running = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) => from + 1 + i)

describe('layoutTrail', () => {
  it('1 to 4 hops: one row, full size, start … end', () => {
    for (const n of [1, 2, 3, 4]) {
      const l = layoutTrail({ terms: same(3, n), running: false })
      expect(l.rows).toBe(1)
      expect(l.small).toBe(false)
      expect(l.zoomed).toBe(false)
      expect(l.arcs).toHaveLength(n)
      expect(l.nodes.map((x) => x.kind)).toEqual([
        'start',
        ...same(0, n - 1).map(() => 'stop'),
        'end',
      ])
      expect(new Set(l.nodes.map((x) => x.y)).size).toBe(1)
    }
    const four = layoutTrail({ terms: same(-4, 4), running: false })
    expect(four.nodes[0].x).toBe(36)
    expect(four.nodes[4].x).toBe(TRAIL_WIDTH - 40)
    expect(four.arcs.map((a) => a.label)).toEqual(['−4', '−4', '−4', '−4'])
  })

  it('5 to 10 hops: two rows, the first with ⌈n/2⌉ hops, the second from a dot', () => {
    for (const n of [5, 6, 7, 10]) {
      const l = layoutTrail({ terms: same(2, n), running: false })
      const first = Math.ceil(n / 2)
      expect(l.rows).toBe(2)
      expect(l.small).toBe(true)
      expect(l.arcs).toHaveLength(n)
      const [y1, y2] = [l.nodes[0].y, l.nodes[l.nodes.length - 1].y]
      expect(y2).toBeGreaterThan(y1)
      expect(l.nodes.filter((x) => x.y === y1)).toHaveLength(first + 1)
      const second = l.nodes.filter((x) => x.y === y2)
      expect(second[0].kind).toBe('join')
      expect(second[0].offset).toBe(first)
      // Set in from the start's column: a start picture's line under the
      // start box passes clear of the dot (F5), by more than the dot's room
      expect(second[0].x - l.nodes[0].x).toBeGreaterThanOrEqual(30)
      expect(second[second.length - 1]).toMatchObject({ kind: 'end', offset: n })
      expect(l.turn).not.toBeNull()
    }
    // A running sum alone in its run is drawn whole (sketch 6)
    const ten = layoutTrail({ terms: running(0, 10), running: true, pips: { labels: [10], at: 0 } })
    expect(ten.zoomed).toBe(false)
    expect(ten.arcs.map((a) => a.label)).toEqual(running(0, 10).map((t) => `+${t}`))
  })

  it('zoomed: a running sum whose run holds more stretches; three hops, dots, the last; pips', () => {
    const labels = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]
    const l = layoutTrail({ terms: running(30, 40), running: true, pips: { labels, at: 3 } })
    expect(l.zoomed).toBe(true)
    expect(l.arcs.map((a) => a.label)).toEqual(['+31', '+32', '+33', '+40'])
    expect(l.nodes.map((x) => x.offset)).toEqual([0, 1, 2, 3, 9, 10])
    expect(l.gap).toMatchObject({ from: 3, to: 9 })
    expect(l.gap?.dots).toHaveLength(3)
    expect(l.pips.map((p) => p.state)).toEqual([
      'done',
      'done',
      'done',
      'here',
      ...same(0, 6).map(() => 'todo'),
    ])
    expect(l.pips.map((p) => p.label)).toEqual(labels)
    expect(new Set(l.pips.map((p) => p.y)).size).toBe(1)
    // A hidden stop: no node
    expect(nodeAt(l, 5)).toBeNull()
    expect(nodeAt(l, 3)?.offset).toBe(3)
  })

  it('pips go ten to a row; the trail moves down a row with them', () => {
    const labels = Array.from({ length: 20 }, (_, i) => (i + 1) * 10)
    const one = layoutTrail({
      terms: running(30, 40),
      running: true,
      pips: { labels: labels.slice(0, 10), at: 3 },
    })
    const two = layoutTrail({ terms: running(100, 110), running: true, pips: { labels, at: 10 } })
    expect(new Set(two.pips.map((p) => p.y)).size).toBe(2)
    expect(two.pips.filter((p) => p.y === two.pips[0].y)).toHaveLength(10)
    expect(two.nodes[0].y - one.nodes[0].y).toBe(30)
    expect(two.arcs.map((a) => a.label)).toEqual(['+101', '+102', '+103', '+110'])
  })

  it('more than ten hops otherwise: zoomed, no pips', () => {
    const l = layoutTrail({ terms: same(3, 12), running: false })
    expect(l.zoomed).toBe(true)
    expect(l.pips).toEqual([])
    expect(l.arcs).toHaveLength(4)
    expect(isZoomed({ terms: same(3, 10), running: false })).toBe(false)
  })

  it('stays inside its viewBox', () => {
    for (const terms of [same(3, 3), same(2, 7), running(30, 40)]) {
      const l = layoutTrail({
        terms,
        running: terms[0] !== terms[1],
        pips: { labels: [10, 20, 30, 40], at: 3 },
      })
      for (const node of l.nodes) {
        expect(node.x).toBeGreaterThan(0)
        expect(node.x).toBeLessThan(TRAIL_WIDTH)
        expect(node.y).toBeGreaterThan(l.top)
        expect(node.y).toBeLessThan(l.top + l.height)
      }
    }
  })

  it('a term on its pill: +3, −4 with U+2212', () => {
    expect(termLabel(3)).toBe('+3')
    expect(termLabel(-4)).toBe('−4')
  })
})
