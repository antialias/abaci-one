'use client'

/**
 * Divide's feedback card for a wrong answer (multiply-divide §9, picture
 * 3): the shared feedback's colours (red.100 on red.700), "Not quite." —
 * or, on the last round, "The answer was 21 r 2" — then the slip's line in
 * its two weights, the first clause dark and bold, the rest in red. No
 * button sits on it.
 */

import { css } from '../../../../../../styled-system/css'
import { type DivideAnswer, type DivideProblem, answerText, divideAnswerOf } from '../content'
import { slipLineOf, slipParts } from '../copy'
import { type DivideSlip, divideSlipOf } from '../../soroban/slips'

/** The card's words: its first line, and the slip with its line when one is named */
export function divideFeedbackOf(
  problem: DivideProblem,
  said: DivideAnswer | null,
  showAnswer: boolean,
  showRemainder: boolean
): { head: string; slip: DivideSlip | null; line: string | null } {
  const slip = said ? divideSlipOf(problem.dividend, problem.divisor, said) : null
  return {
    head: showAnswer
      ? `The answer was ${answerText(divideAnswerOf(problem), showRemainder)}`
      : 'Not quite.',
    slip,
    line: said ? slipLineOf(slip, problem, said) : null,
  }
}

export function DivideFeedback({
  problem,
  said,
  showAnswer,
  showRemainder,
  isDark,
}: {
  problem: DivideProblem
  /** What the kid typed; null when nothing was (a skip) */
  said: DivideAnswer | null
  showAnswer: boolean
  showRemainder: boolean
  isDark: boolean
}) {
  const { head, slip, line } = divideFeedbackOf(problem, said, showAnswer, showRemainder)
  return <DivideFeedbackCard head={head} slip={slip} line={line} isDark={isDark} />
}

/**
 * The miss's card as drawn: its first line, and the slip line in its two
 * weights. The kid's (`DivideFeedback`) and the watcher's, which takes the
 * slip the server stored.
 */
export function DivideFeedbackCard({
  head,
  slip,
  line,
  isDark,
}: {
  head: string
  slip: DivideSlip | null
  line: string | null
  isDark: boolean
}) {
  const [strong, rest] = line ? slipParts(line) : ['', '']
  return (
    <div
      data-element="practice-feedback"
      data-correct={false}
      data-component="divide-feedback"
      className={css({
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '0.5rem',
        maxWidth: '26rem',
        padding: '1rem 1.5rem',
        borderRadius: '12px',
        textAlign: 'center',
        backgroundColor: isDark ? 'red.900' : 'red.100',
        color: isDark ? 'red.200' : 'red.700',
      })}
    >
      <div className={css({ fontSize: '1.5rem', fontWeight: 'bold' })}>{head}</div>
      {line && (
        <div data-element="divide-slip" data-slip={slip ?? undefined} data-line={line}>
          <div
            data-element="divide-slip-strong"
            className={css({
              fontSize: '1.375rem',
              fontWeight: 'bold',
              color: isDark ? 'gray.100' : 'gray.900',
            })}
          >
            {strong}
          </div>
          {rest && (
            <div
              data-element="divide-slip-rest"
              className={css({ fontSize: '1.125rem', marginTop: '0.25rem' })}
            >
              {rest}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
