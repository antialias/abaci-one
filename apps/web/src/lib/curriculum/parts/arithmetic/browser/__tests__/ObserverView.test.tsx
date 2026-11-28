/**
 * The watcher's problem shows the verdict the kid's screen shows (the
 * server's once settled, A23.5), never one it works out from the digits.
 */

import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { BroadcastState } from '@/components/practice/session/types'
import { ArithmeticObserverView } from '../ObserverView'

vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ resolvedTheme: 'light', theme: 'light', setTheme: () => {} }),
}))

const state = (over: Partial<BroadcastState>): BroadcastState => ({
  currentProblem: { terms: [10, 5], answer: 15 },
  slotId: 's1',
  phase: 'feedback',
  studentAnswer: '15',
  isCorrect: true,
  startedAt: 0,
  purpose: 'focus',
  item: { partIndex: 0, itemId: 's1', doOver: false, round: 0 },
  ...over,
})

const statusOf = (presentation: string, s: BroadcastState) => {
  const { container } = render(
    <ArithmeticObserverView state={s} presentation={presentation} isDark={false} />
  )
  const problem = container.querySelector('[data-component$="-problem"][data-status]')
  return {
    status: problem?.getAttribute('data-status'),
    feedback: container.querySelector('[data-component="practice-feedback"]'),
  }
}

describe("the watcher's verdict is the kid screen's", () => {
  for (const presentation of ['abacus', 'linear']) {
    it(`${presentation}: an answer the server overruled reads wrong, though its digits match`, () => {
      expect(statusOf(presentation, state({ isCorrect: false })).status).toBe('incorrect')
    })

    it(`${presentation}: an answer the server took reads right, though its digits differ`, () => {
      expect(statusOf(presentation, state({ isCorrect: true, studentAnswer: '14' })).status).toBe(
        'correct'
      )
    })

    it(`${presentation}: with no verdict sent, the answer is not judged`, () => {
      const shown = statusOf(presentation, state({ isCorrect: null, studentAnswer: '14' }))
      expect(shown.status).toBe('active')
    })
  }
})
