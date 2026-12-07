/**
 * The summary page's kind cards (`summaryCardsOf`, A47 §10): each kind asked
 * once, and a kind whose cards throw costs only its own cards, never the page.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SessionPlan } from '@/db/schema/session-plans'
import { browserKindOf, summaryCardsOf } from '../browser-registry'

const plan = {
  status: 'completed',
  parts: [{ partNumber: 1 }, { partNumber: 2, kind: 'read_abacus' }],
  results: [],
} as unknown as SessionPlan

/** Sets a kind's `summaryCards` for one test; returns its undo */
function stub(kind: object, cards: () => unknown): () => void {
  const had = Object.getOwnPropertyDescriptor(kind, 'summaryCards')
  Object.defineProperty(kind, 'summaryCards', { value: cards, configurable: true })
  return () => {
    if (had) Object.defineProperty(kind, 'summaryCards', had)
    else delete (kind as { summaryCards?: unknown }).summaryCards
  }
}

describe('summaryCardsOf', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("a kind that throws gives no cards; the other kind's still come", () => {
    const arithmetic = browserKindOf({ kind: undefined })!
    const reading = browserKindOf({ kind: 'read_abacus' })!
    expect(arithmetic).not.toBe(reading)
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const throwing = vi.fn(() => {
      throw new Error('a run it could not read')
    })
    const drawing = vi.fn(() => ['reading card'])
    const restore = [stub(arithmetic, throwing), stub(reading, drawing)]
    try {
      expect(summaryCardsOf(plan, { name: 'Robin' })).toEqual(['reading card'])
      expect(throwing).toHaveBeenCalledOnce()
      expect(error).toHaveBeenCalledOnce()
    } finally {
      for (const undo of restore) undo()
    }
  })
})
