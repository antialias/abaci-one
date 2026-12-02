'use client'

/**
 * Read the abacus's observer view: the number on the abacus the kid is
 * reading, the digits typed, and the feedback. The watcher always sees the
 * picture, at the levels that hide it too, so they can follow the kid's
 * reading.
 * Columns follow the number: an item at a level shows exactly that many
 * digits (`readAbacusItems`).
 */

import { PracticeFeedback } from '@/components/practice/session/PracticeFeedback'
import type { ObserverViewProps } from '@/components/practice/session/sessionKind'
import { css } from '../../../../../../styled-system/css'
import { formatReadValue } from '../content'
import { ReadAbacusPicture } from './Picture'

/** Columns of an item's picture: its digits */
export const readColumnsOf = (value: number) => String(Math.abs(Math.trunc(value))).length

export function ReadAbacusObserverView({ state, isDark, aside, itemRef, note }: ObserverViewProps) {
  const value = state.currentProblem.answer
  const verdict = state.isCorrect === null ? undefined : state.isCorrect ? 'correct' : 'incorrect'
  const judged = state.phase === 'feedback' && verdict !== undefined
  return (
    <div
      data-component="read-abacus-observer-view"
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
          alignItems: { base: 'center', sm: 'flex-start' },
          justifyContent: 'center',
          gap: { base: '12px', sm: '24px' },
          width: '100%',
        })}
      >
        <div
          ref={itemRef}
          className={css({
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '12px',
            flexShrink: 0,
          })}
        >
          <ReadAbacusPicture value={value} columns={readColumnsOf(value)} maxHeight="260px" />
          <div
            data-element="read-abacus-answer"
            className={css({
              minWidth: '6ch',
              padding: '0.25rem 1rem',
              borderRadius: '12px',
              border: '3px solid',
              borderColor:
                verdict === 'correct' && judged
                  ? 'green.500'
                  : verdict === 'incorrect' && judged
                    ? 'red.500'
                    : isDark
                      ? 'gray.600'
                      : 'gray.300',
              color: isDark ? 'gray.100' : 'gray.900',
              fontFamily: 'monospace',
              fontSize: '2rem',
              fontWeight: 'bold',
              textAlign: 'center',
            })}
          >
            {state.studentAnswer ? formatReadValue(Number(state.studentAnswer)) : ' '}
          </div>
        </div>
        {aside}
      </div>

      {state.studentAnswer && judged && (
        <PracticeFeedback isCorrect={verdict === 'correct'} correctAnswer={value} />
      )}

      {note}
    </div>
  )
}
