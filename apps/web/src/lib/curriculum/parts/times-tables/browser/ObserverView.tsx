'use client'

/**
 * Times tables' observer view (multiply-divide §7.4): the line the kid is
 * answering, the digits as they are typed, and the verdict; no clock. The
 * broadcast is the shared `BroadcastState`, the line as
 * `currentProblem.terms = [a, b]` and the product as its `answer`, with
 * `presentationState: { op: '×' }`; a wrong try with no digits is time up.
 */

import { PracticeFeedback } from '@/components/practice/session/PracticeFeedback'
import type { ObserverViewProps } from '@/components/practice/session/sessionKind'
import type { BroadcastState } from '@/components/practice/session/types'
import { css } from '../../../../../../styled-system/css'
import { type TimesTablesFact, timesTablesAnswerOf } from '../content'
import { TIME_UP } from './ItemView'
import { TimesTablesLine } from './Line'

/** A table number: an integer 2 to 9 */
const isTableNumber = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= 2 && (v as number) <= 9

/** The line a broadcast carries; null when it holds none */
export function observedLineOf(
  state: Pick<BroadcastState, 'currentProblem'>
): TimesTablesFact | null {
  const [a, b] = state.currentProblem.terms
  if (!isTableNumber(a) || !isTableNumber(b)) return null
  return state.currentProblem.answer === a * b ? { a, b } : null
}

export function TimesTablesObserverView({
  state,
  isDark,
  aside,
  itemRef,
  note,
}: ObserverViewProps) {
  const line = observedLineOf(state)
  const verdict = state.isCorrect === null ? undefined : state.isCorrect ? 'correct' : 'incorrect'
  const judged = state.phase === 'feedback' && verdict !== undefined
  const timedOut = judged && verdict === 'incorrect' && state.studentAnswer === ''
  return (
    <div
      data-component="times-tables-observer-view"
      data-phase={state.phase}
      className={css({
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: { base: '8px', md: '16px' },
        width: '100%',
      })}
    >
      <div
        data-element="problem-with-dock"
        className={css({
          display: 'flex',
          flexDirection: { base: 'column', sm: 'row' },
          alignItems: 'center',
          justifyContent: 'center',
          gap: { base: '12px', sm: '24px' },
          width: '100%',
        })}
      >
        <div ref={itemRef} className={css({ flexShrink: 0, padding: '12px' })}>
          {line && (
            <TimesTablesLine
              fact={line}
              answer={state.studentAnswer}
              verdict={judged ? verdict : undefined}
              isDark={isDark}
              size="watch"
            />
          )}
        </div>
        {aside}
      </div>

      {judged && line && (
        <PracticeFeedback
          isCorrect={verdict === 'correct'}
          correctAnswer={timesTablesAnswerOf(line)}
          showCorrectAnswer={!timedOut}
          missText={TIME_UP}
        />
      )}

      {note}
    </div>
  )
}
