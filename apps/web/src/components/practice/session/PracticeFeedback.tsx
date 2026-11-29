'use client'

import { css, cx } from '@styled/css'
import { useTheme } from '@/contexts/ThemeContext'

interface PracticeFeedbackProps {
  /** Whether the answer was correct */
  isCorrect: boolean
  /** The correct answer (shown when incorrect) */
  correctAnswer: number
  /** Whether to reveal the correct answer when incorrect */
  showCorrectAnswer?: boolean
  /** Optional className for additional styling/positioning */
  className?: string
  /** The words for a miss whose answer is not shown (default "Not quite."; K9's time-up: "Time's up.") */
  missText?: string
}

/**
 * Shared feedback component for practice sessions
 *
 * Shows:
 * - "Correct!" in green for correct answers
 * - "The answer was X" in red for incorrect answers
 *
 * Used by both ActiveSession (student view) and SessionObserverModal (teacher view)
 */
export function PracticeFeedback({
  isCorrect,
  correctAnswer,
  showCorrectAnswer = true,
  className,
  missText = 'Not quite.',
}: PracticeFeedbackProps) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'

  const baseStyles = css({
    padding: '0.75rem 1.5rem',
    borderRadius: '8px',
    fontSize: '1.25rem',
    fontWeight: 'bold',
    backgroundColor: isCorrect
      ? isDark
        ? 'green.900'
        : 'green.100'
      : isDark
        ? 'red.900'
        : 'red.100',
    color: isCorrect ? (isDark ? 'green.200' : 'green.700') : isDark ? 'red.200' : 'red.700',
  })

  return (
    <div
      data-element="practice-feedback"
      data-correct={isCorrect}
      className={cx(baseStyles, className)}
    >
      {isCorrect ? 'Correct!' : showCorrectAnswer ? `The answer was ${correctAnswer}` : missText}
    </div>
  )
}

/**
 * The feedback that slides off with an answered problem (A23.1 G12, A23.5):
 * the try's settled result, never a fixed "Correct!": a wrong try slides off
 * under "The answer was N" or "Not quite." (per `showAnswer`).
 */
export function SlideOffFeedback({
  result,
  correctAnswer,
  showAnswer,
  className,
  missText,
}: {
  result: 'correct' | 'incorrect'
  correctAnswer: number
  showAnswer: boolean
  className?: string
  missText?: string
}) {
  return (
    <PracticeFeedback
      isCorrect={result === 'correct'}
      correctAnswer={correctAnswer}
      showCorrectAnswer={showAnswer}
      className={className}
      missText={missText}
    />
  )
}
