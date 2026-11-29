import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { PracticeFeedback, SlideOffFeedback } from '@/components/practice/session/PracticeFeedback'
import { VerticalProblem } from '../VerticalProblem'

vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({
    theme: 'light',
    resolvedTheme: 'light',
    setTheme: vi.fn(),
  }),
}))

describe('Answer reveal policy', () => {
  it('hides the correct answer in feedback when configured', () => {
    render(<PracticeFeedback isCorrect={false} correctAnswer={44} showCorrectAnswer={false} />)
    expect(screen.getByText('Not quite.')).toBeInTheDocument()
    expect(screen.queryByText('The answer was 44')).not.toBeInTheDocument()
  })

  it('reveals the correct answer in feedback by default', () => {
    render(<PracticeFeedback isCorrect={false} correctAnswer={44} />)
    expect(screen.getByText('The answer was 44')).toBeInTheDocument()
  })

  it('keeps user answer in vertical problem when reveal is disabled', () => {
    const { container } = render(
      <VerticalProblem
        terms={[12, 3]}
        userAnswer="14"
        isCompleted={true}
        correctAnswer={15}
        showCorrectAnswerOnIncorrect={false}
      />
    )

    const answerRow = container.querySelector('[data-element="answer-row"]')
    expect(answerRow).not.toBeNull()
    expect(answerRow?.textContent).toContain('14')
    expect(container.querySelector('[data-element="user-answer"]')).toBeNull()
  })

  it('reveals correct answer in vertical problem by default', () => {
    const { container } = render(
      <VerticalProblem terms={[12, 3]} userAnswer="14" isCompleted={true} correctAnswer={15} />
    )

    const answerRow = container.querySelector('[data-element="answer-row"]')
    expect(answerRow).not.toBeNull()
    expect(answerRow?.textContent).toContain('15')
    expect(container.querySelector('[data-element="user-answer"]')).not.toBeNull()
  })

  // G12 (A23.1, A23.5): the slide-off draws the try's settled result, never a
  // fixed "Correct!"
  it('a wrong try slides off as wrong, with the answer as the policy says', () => {
    const { container, rerender } = render(
      <SlideOffFeedback result="incorrect" correctAnswer={44} showAnswer={true} />
    )
    expect(screen.queryByText('Correct!')).not.toBeInTheDocument()
    expect(screen.getByText('The answer was 44')).toBeInTheDocument()
    expect(
      container.querySelector('[data-element="practice-feedback"]')?.getAttribute('data-correct')
    ).toBe('false')

    rerender(<SlideOffFeedback result="incorrect" correctAnswer={44} showAnswer={false} />)
    expect(screen.getByText('Not quite.')).toBeInTheDocument()

    rerender(<SlideOffFeedback result="correct" correctAnswer={44} showAnswer={false} />)
    expect(screen.getByText('Correct!')).toBeInTheDocument()
  })

  it('the problem draws the verdict it is given over its own comparison', () => {
    // The kid typed the right digits; the server stored it as wrong
    const { container } = render(
      <VerticalProblem
        terms={[12, 3]}
        userAnswer="15"
        isCompleted={true}
        correctAnswer={15}
        verdict="incorrect"
        showCorrectAnswerOnIncorrect={false}
      />
    )
    expect(
      container.querySelector('[data-component="vertical-problem"]')?.getAttribute('data-status')
    ).toBe('incorrect')
  })
})
