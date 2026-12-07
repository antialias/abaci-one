'use client'

/**
 * Multiply's observer view (§7.4): the problem, the kid's typed answer as
 * it grows, the verdict, and the slip line; no board (the app cannot see
 * it). The broadcast is the shared `BroadcastState`: the factors as
 * `currentProblem.terms` `[a, b]`, the product as its `answer`. The watcher
 * sees what the kid sees: a miss in the last round shows the answer, as the
 * shell decides it for the kid (`round >= roundsOf(part)`).
 */

import type { ObserverViewProps } from '@/components/practice/session/sessionKind'
import type { BroadcastState } from '@/components/practice/session/types'
import { css } from '../../../../../../styled-system/css'
import { type MultiplyFact, slipLineOfTry } from '../content'
import { MultiplyFeedback } from './Feedback'
import { MultiplyProblem } from './ItemView'
import { MULTIPLY_MAX_ROUNDS } from './types'

/** The problem a broadcast carries; null when it holds none */
export function observedFactOf(state: Pick<BroadcastState, 'currentProblem'>): MultiplyFact | null {
  const [a, b] = state.currentProblem.terms
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) return null
  return state.currentProblem.answer === a * b ? { a, b } : null
}

export function MultiplyObserverView({ state, isDark, aside, itemRef, note }: ObserverViewProps) {
  const fact = observedFactOf(state)
  const judged = state.phase === 'feedback' && state.isCorrect !== null
  const wrong = judged && state.isCorrect === false
  const typed = state.studentAnswer === '' ? null : Number(state.studentAnswer)
  const showAnswer = wrong && state.item.round >= MULTIPLY_MAX_ROUNDS
  const slipLine =
    wrong && !showAnswer && fact && typed !== null ? slipLineOfTry(fact, typed) : null
  return (
    <div
      data-component="multiply-observer-view"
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
        <div
          ref={itemRef}
          className={css({
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '12px',
            flexShrink: 0,
            padding: '12px',
          })}
        >
          {fact && <MultiplyProblem fact={fact} isDark={isDark} size="watch" />}
          <div
            data-element="multiply-observed-answer"
            data-verdict={judged ? (state.isCorrect ? 'correct' : 'incorrect') : 'none'}
            className={css({
              minWidth: '6ch',
              minHeight: '2.75rem',
              padding: '0.25rem 1rem',
              borderRadius: '12px',
              border: '3px solid',
              borderColor: judged
                ? state.isCorrect
                  ? 'green.500'
                  : 'red.500'
                : isDark
                  ? 'gray.600'
                  : 'gray.300',
              fontFamily: 'monospace',
              fontSize: '1.75rem',
              fontWeight: 'bold',
              textAlign: 'center',
              color: isDark ? 'gray.100' : 'gray.900',
            })}
          >
            {state.studentAnswer || ' '}
          </div>
        </div>
        {aside}
      </div>

      {judged && state.isCorrect && (
        <div
          data-element="practice-feedback"
          data-correct
          className={css({
            padding: '0.75rem 1.5rem',
            borderRadius: '8px',
            fontSize: '1.25rem',
            fontWeight: 'bold',
            backgroundColor: isDark ? 'green.900' : 'green.100',
            color: isDark ? 'green.200' : 'green.700',
          })}
        >
          Correct!
        </div>
      )}
      {wrong && fact && (
        <MultiplyFeedback answer={fact.a * fact.b} showAnswer={showAnswer} slipLine={slipLine} />
      )}

      {note}
    </div>
  )
}
