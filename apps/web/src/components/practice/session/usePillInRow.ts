'use client'

import { type RefObject, useEffect, useLayoutEffect, useState } from 'react'

/**
 * Whether the save pill fits in the student row (A25 (22)). The row's one
 * stretchy box is the progress dots' section list; `free` is the room it has
 * beyond its dots. In the row, the pill fits while that room is not negative;
 * on its own row, it comes back only when the room holds it and the gap, so
 * the choice cannot flip back and forth.
 */
export function pillFitsInRow(free: number, pillWidth: number, gap: number, inRow: boolean) {
  return inRow ? free >= 0 : free >= pillWidth + gap
}

/** The room the dots' section list has beyond its dots, or null unmeasurable */
function freeRoom(row: HTMLElement): number | null {
  const sections = row.querySelector<HTMLElement>('[data-element="sections"]')
  if (!sections) return row.clientWidth - row.scrollWidth
  const kids = Array.from(sections.children) as HTMLElement[]
  if (kids.length === 0) return sections.clientWidth
  const first = kids[0].getBoundingClientRect()
  const last = kids[kids.length - 1].getBoundingClientRect()
  return sections.clientWidth - (last.right - first.left)
}

/**
 * The save pill's row: in the student row when it fits there (image 4), else
 * its own row just under it. Measured after each render and on resize; no
 * timer. Never squeezes or clips the row's other chips.
 */
export function usePillInRow(
  rowRef: RefObject<HTMLElement | null>,
  pillRef: RefObject<HTMLElement | null>,
  shown: boolean
): boolean {
  const [inRow, setInRow] = useState(true)
  const [, setResized] = useState(0)
  useLayoutEffect(() => {
    const row = rowRef.current
    const pill = pillRef.current
    if (!shown || !row || !pill) return
    const free = freeRoom(row)
    if (free === null) return
    const gap = Number.parseFloat(getComputedStyle(row).columnGap) || 0
    const next = pillFitsInRow(free, pill.offsetWidth, gap, inRow)
    if (next !== inRow) setInRow(next)
  })
  useEffect(() => {
    if (!shown) return
    const remeasure = () => setResized((n) => n + 1)
    window.addEventListener('resize', remeasure)
    return () => window.removeEventListener('resize', remeasure)
  }, [shown])
  return inRow
}
