/**
 * The screen holds for the server's reply where the server chooses the next
 * item (A47 Flash: `nextChosenAfterTry`): a first try mid-part does not move
 * the screen on until it lands, and the reply's plan shows the item the
 * server made. Every other presentation still moves on at once.
 */

import { describe, expect, it } from 'vitest'
import type { SessionPlan } from '@/db/schema/session-plans'
import { projectShownItem } from '../advance'

function planOf(
  presentation: string
): Pick<SessionPlan, 'parts' | 'currentPartIndex' | 'partStates' | 'results'> {
  return {
    currentPartIndex: 0,
    partStates: { '0': { slotIndex: 0 } },
    results: [],
    parts: [
      {
        kind: 'arithmetic',
        partNumber: 1,
        type: presentation,
        presentation,
        format: 'vertical',
        useAbacus: false,
        estimatedMinutes: 2,
        slots: [0, 1, 2].map((index) => ({
          slotId: `slot-${index}`,
          index,
          purpose: 'focus',
          constraints: {},
          problem: { terms: [1, 2], answer: 3, skillsRequired: [] },
        })),
      },
    ] as unknown as SessionPlan['parts'],
  }
}

const first = {
  tryId: 'try-0',
  partIndex: 0,
  itemId: 'slot-0',
  round: 0,
  mode: 'first_or_retry' as const,
  skipped: false,
  answer: 3,
}

describe('projectShownItem: the server chooses the next Flash item', () => {
  it('Flash: a pending first try holds the screen on its item', () => {
    const { shown, held } = projectShownItem(planOf('flash_anzan'), [first])
    expect(shown?.itemId).toBe('slot-0')
    expect(held?.tryId).toBe('try-0')
  })

  it("Flash: once the reply's plan is in, it shows the server's next item", () => {
    const plan = {
      ...planOf('flash_anzan'),
      partStates: { '0': { slotIndex: 1 } },
      results: [{ tryId: 'try-0' }] as unknown as SessionPlan['results'],
    }
    const { shown, held } = projectShownItem(plan, [{ ...first, landed: true }])
    expect(shown?.itemId).toBe('slot-1')
    expect(held).toBeNull()
  })

  it('another presentation still moves on at once', () => {
    const { shown, held } = projectShownItem(planOf('abacus'), [first])
    expect(shown?.itemId).toBe('slot-1')
    expect(held).toBeNull()
  })
})
