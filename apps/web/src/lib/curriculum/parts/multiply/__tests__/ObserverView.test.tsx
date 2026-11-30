/**
 * Multiply's watcher sees what the kid sees: a miss before the last round
 * reads "Not quite." with the slip; a miss in the last round reads the
 * answer, as the shell shows the kid (`round >= maxRounds`).
 */
import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { BroadcastState } from '@/components/practice/session/types'
import { MultiplyObserverView } from '../browser/ObserverView'

vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))

const stateAt = (round: number, studentAnswer = '920') =>
  ({
    phase: 'feedback',
    isCorrect: false,
    studentAnswer,
    currentProblem: { terms: [23, 4], answer: 92 },
    item: { partIndex: 0, itemId: 'm0', doOver: false, round },
  }) as unknown as BroadcastState

const feedbackOf = (round: number) => {
  const view = render(
    <MultiplyObserverView
      state={stateAt(round)}
      presentation="multiply"
      isDark={false}
      aside={null}
      itemRef={{ current: null }}
      note={null}
    />
  )
  const text = view.container.querySelector('[data-element="practice-feedback"]')?.textContent
  view.unmount()
  return text ?? ''
}

describe("Multiply's watcher view", () => {
  it('a miss before the last round: "Not quite." and the slip, as the kid sees', () => {
    for (const round of [0, 1]) {
      const text = feedbackOf(round)
      expect(text).toContain('Not quite.')
      expect(text).toContain('Right digits, wrong rod:')
      expect(text).not.toContain('The answer was')
    }
  })

  it('a miss in the last round: the answer, as the kid sees', () => {
    const text = feedbackOf(2)
    expect(text).toContain('The answer was 92')
    expect(text).not.toContain('Not quite.')
  })
})
