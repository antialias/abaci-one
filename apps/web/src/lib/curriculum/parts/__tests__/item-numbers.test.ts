/**
 * Every kind's items count in the dots' numbering (K7 review A): Abacus 10 →
 * Read 8 → Visualize 5, the kid on Visualize #3 (dot 21).
 */

import { describe, expect, it } from 'vitest'
import { browseCells } from '@/components/practice/BrowseModeView'
import { getProblemsWithContext } from '@/components/practice/sessionSummaryUtils'
import { arithmeticRowOf, threeKindParts, threeKindPlan } from '@/test/fixtures/three-kind-plan'
import { cursorDotsIndexOf, itemNumberOf, tryCellsOf } from '../browser-registry'

/** The kid on Visualize #3: parts 0 and 1 done, part 2's cursor at its third item */
function onVisualizeThree() {
  return threeKindPlan({
    status: 'in_progress',
    currentPartIndex: 2,
    partStates: { '2': { slotIndex: 2 } },
  } as Partial<ReturnType<typeof threeKindPlan>>)
}

describe('the dots number every part of every kind (A)', () => {
  it('cursorDotsIndexOf: the kid on Visualize #3 is dot 21 ("Back to #21")', () => {
    expect(cursorDotsIndexOf(onVisualizeThree()) + 1).toBe(21)
  })

  it('itemNumberOf: a Visualize item, a read item and an Abacus item by their dots', () => {
    const plan = onVisualizeThree()
    expect(itemNumberOf(plan, 2, 'tk-p2s2')).toBe(21)
    expect(itemNumberOf(plan, 1, 'tk-r0')).toBe(11)
    expect(itemNumberOf(plan, 1, 'tk-r7')).toBe(18)
    expect(itemNumberOf(plan, 0, 'tk-p0s9')).toBe(10)
    expect(itemNumberOf(plan, 1, 'nope')).toBeNull()
  })

  it('browse and the grids have a cell per item: dot 21 is Visualize #3, dot 13 a read item', () => {
    const plan = onVisualizeThree()
    expect(tryCellsOf(plan, null).map((p) => p.length)).toEqual([10, 8, 5])
    const cells = browseCells(plan, null)
    expect(cells).toHaveLength(23)
    expect(cells[20]).toMatchObject({ partIndex: 2, itemId: 'tk-p2s2', number: 21 })
    expect(cells[20].slot?.slotId).toBe('tk-p2s2')
    expect(cells[12]).toMatchObject({ partIndex: 1, itemId: 'tk-r2', number: 13, slot: null })
  })

  it("the summary numbers Visualize's problems 19–23", () => {
    const parts = threeKindParts()
    const results = [0, 1, 2, 3, 4].map((i) => arithmeticRowOf(parts, 2, i, true, 600 + 10 * i))
    const plan = threeKindPlan({ results })
    expect(getProblemsWithContext(plan).map((p) => p.problemNumber)).toEqual([19, 20, 21, 22, 23])
  })
})
