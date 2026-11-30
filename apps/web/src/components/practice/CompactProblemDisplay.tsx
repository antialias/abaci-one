/**
 * Compact problem display components for session summary and overview
 *
 * These components show problems in a small, reviewable format:
 * - CompactVerticalProblem: Stacked format like a workbook problem
 * - CompactLinearProblem: Horizontal equation format
 */

import { css } from '../../../styled-system/css'

/**
 * Props for compact problem components
 */
export interface CompactProblemProps {
  /** Problem terms (positive for add, negative for subtract) */
  terms: number[]
  /** Correct answer */
  answer: number
  /** How the terms combine (`ItemFacts.operator`); absent = a sum */
  operator?: '×' | '÷'
  /** A division's remainder; absent or 0 writes none */
  remainder?: number
  /** The right answer as the kid's screen prints it, when the kind gives one; absent = `answer` */
  rightAnswerText?: string
  /** Student's submitted answer (if available) */
  studentAnswer?: number | string
  /** Whether the student got it correct (if available) */
  isCorrect?: boolean
  /** Whether dark mode is active */
  isDark: boolean
}

/**
 * Compact vertical problem display for review
 * Shows terms stacked with answer below, like a mini workbook problem
 */
export function CompactVerticalProblem({
  terms,
  answer,
  studentAnswer,
  isCorrect,
  isDark,
}: CompactProblemProps) {
  // Calculate max digits for alignment
  const maxDigits = Math.max(
    ...terms.map((t) => Math.abs(t).toString().length),
    answer.toString().length
  )

  return (
    <div
      data-element="compact-vertical-problem"
      className={css({
        display: 'inline-flex',
        flexDirection: 'column',
        alignItems: 'flex-end',
        fontFamily: 'monospace',
        fontSize: '0.75rem',
        lineHeight: 1.2,
      })}
    >
      {terms.map((term, i) => {
        const isNegative = term < 0
        const absValue = Math.abs(term)
        const digits = absValue.toString()
        const padding = maxDigits - digits.length

        return (
          <div
            key={i}
            className={css({
              display: 'flex',
              alignItems: 'center',
            })}
          >
            {/* Sign: show − for negative terms, + for additions after first (but usually omit +) */}
            <span
              className={css({
                width: '0.75em',
                textAlign: 'center',
                color: isDark ? 'gray.500' : 'gray.400',
              })}
            >
              {i === 0 ? '' : isNegative ? '−' : ''}
            </span>
            {/* Padding for alignment */}
            {padding > 0 && (
              <span className={css({ visibility: 'hidden' })}>{' '.repeat(padding)}</span>
            )}
            <span className={css({ color: isDark ? 'gray.300' : 'gray.700' })}>{digits}</span>
          </div>
        )
      })}
      {/* Answer line */}
      <div
        className={css({
          display: 'flex',
          alignItems: 'center',
          borderTop: '1px solid',
          borderColor: isDark ? 'gray.600' : 'gray.300',
          paddingTop: '0.125rem',
          marginTop: '0.125rem',
        })}
      >
        <span className={css({ width: '0.75em' })} />
        <span
          className={css({
            color:
              isCorrect === undefined
                ? isDark
                  ? 'gray.400'
                  : 'gray.600'
                : isCorrect
                  ? isDark
                    ? 'green.400'
                    : 'green.600'
                  : isDark
                    ? 'red.400'
                    : 'red.600',
            fontWeight: 'bold',
          })}
        >
          {answer}
        </span>
        {/* Show wrong answer if incorrect */}
        {isCorrect === false && studentAnswer !== undefined && (
          <span
            className={css({
              marginLeft: '0.375rem',
              padding: '0 0.25rem',
              borderRadius: '2px',
              fontSize: '0.625rem',
              backgroundColor: isDark ? 'red.900/60' : 'red.100',
              color: isDark ? 'red.300' : 'red.700',
            })}
          >
            said {studentAnswer}
          </span>
        )}
      </div>
    </div>
  )
}

/**
 * Compact linear problem display for review
 * Shows equation in horizontal format: "5 + 3 - 2 = 6"
 */
/**
 * A problem's terms as one line: a sum as `5 + 3 − 2`; with an operator
 * (multiply-divide §11) the terms joined by it, `23 × 4`, `86 ÷ 4`
 */
export function equationText(terms: readonly number[], operator?: '×' | '÷'): string {
  if (operator) return terms.join(` ${operator} `)
  return terms
    .map((term, i) => {
      if (i === 0) return String(term)
      return term < 0 ? ` − ${Math.abs(term)}` : ` + ${term}`
    })
    .join('')
}

/** An answer with a division's remainder when there is one: `21 r 2` */
export const answerText = (answer: number, remainder?: number): string =>
  remainder ? `${answer} r ${remainder}` : String(answer)

export function CompactLinearProblem({
  terms,
  answer,
  operator,
  remainder,
  rightAnswerText,
  studentAnswer,
  isCorrect,
  isDark,
}: CompactProblemProps) {
  const equation = equationText(terms, operator)

  return (
    <span
      data-element="compact-linear-problem"
      className={css({
        fontFamily: 'monospace',
        fontSize: '0.8125rem',
      })}
    >
      <span className={css({ color: isDark ? 'gray.300' : 'gray.700' })}>{equation} = </span>
      <span
        className={css({
          color:
            isCorrect === undefined
              ? isDark
                ? 'gray.400'
                : 'gray.600'
              : isCorrect
                ? isDark
                  ? 'green.400'
                  : 'green.600'
                : isDark
                  ? 'red.400'
                  : 'red.600',
          fontWeight: 'bold',
        })}
      >
        {rightAnswerText ?? answerText(answer, remainder)}
      </span>
      {/* Show wrong answer if incorrect */}
      {isCorrect === false && studentAnswer !== undefined && (
        <span
          className={css({
            marginLeft: '0.375rem',
            padding: '0.0625rem 0.375rem',
            borderRadius: '3px',
            fontSize: '0.75rem',
            backgroundColor: isDark ? 'red.900/60' : 'red.100',
            color: isDark ? 'red.300' : 'red.700',
          })}
        >
          said {studentAnswer}
        </span>
      )}
    </span>
  )
}
