'use client'

/**
 * Divide's observer view (multiply-divide §7.4): the division, the boxes as
 * the kid fills them, and the verdict. The broadcast is the shared
 * `BroadcastState`: `currentProblem.terms` = [dividend, divisor], `answer`
 * the quotient, and `presentationState` `{ op: '÷', remainder }`; the boxes
 * typed ride as `studentAnswer`, `21 r 6`.
 */

import { PracticeFeedback } from '@/components/practice/session/PracticeFeedback'
import type { ObserverViewProps } from '@/components/practice/session/sessionKind'
import type { BroadcastState } from '@/components/practice/session/types'
import { css } from '../../../../../../styled-system/css'
import type { DivideSlip } from '../../soroban/slips'
import { type DivideProblem, dividePayloadSlip } from '../content'
import { slipLineOf } from '../copy'
import { DivideFeedbackCard, divideFeedbackOf } from './Feedback'
import { DivideAnswerBoxes, DivideProblemLine } from './Problem'
import { DIVIDE_MAX_ROUNDS } from './types'

/** The division a broadcast carries; null when it holds none */
export function observedProblemOf(
  state: Pick<BroadcastState, 'currentProblem'>
): DivideProblem | null {
  const [dividend, divisor] = state.currentProblem.terms
  return Number.isInteger(dividend) && Number.isInteger(divisor) && divisor >= 1
    ? { dividend, divisor }
    : null
}

/** The slip the server named on the watched try, once stored; null before, or when none */
export function storedSlipOf(state: Pick<BroadcastState, 'presentationState'>): DivideSlip | null {
  const stored = (state.presentationState as { stored?: { slip?: unknown } } | undefined)?.stored
  return stored ? dividePayloadSlip(stored) : null
}

/** The two boxes as the wire's `studentAnswer` (`21 r 6`, `21`, ``) */
export function boxesOf(studentAnswer: string): { quotient: string; remainder: string } {
  const [quotient = '', remainder = ''] = studentAnswer.split(' r ')
  return { quotient, remainder }
}

export function DivideObserverView({ state, isDark, aside, itemRef, note }: ObserverViewProps) {
  const problem = observedProblemOf(state)
  const verdict = state.isCorrect === null ? undefined : state.isCorrect ? 'correct' : 'incorrect'
  const judged = state.phase === 'feedback' && verdict !== undefined
  const shows = (state.presentationState as { showRemainder?: unknown } | undefined)?.showRemainder
  const { quotient, remainder } = boxesOf(state.studentAnswer)
  const slip = storedSlipOf(state)
  const typed =
    quotient !== '' && /^\d+$/.test(quotient) && /^\d*$/.test(remainder)
      ? { quotient: Number(quotient), remainder: remainder === '' ? 0 : Number(remainder) }
      : null
  const slipLine = problem && slip && typed ? slipLineOf(slip, problem, typed) : null
  // What the kid sees: a miss in the last round shows the answer (the shell's `round >= roundsOf(part)`)
  const showAnswer = state.item.round >= DIVIDE_MAX_ROUNDS
  const head = problem ? divideFeedbackOf(problem, typed, showAnswer, shows !== false).head : ''
  return (
    <div
      data-component="divide-observer-view"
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
            flexShrink: 0,
            padding: '12px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '12px',
          })}
        >
          {problem && (
            <>
              <DivideProblemLine problem={problem} isDark={isDark} size="watch" />
              <DivideAnswerBoxes
                quotient={quotient}
                remainder={remainder}
                showRemainder={shows !== false}
                focus={null}
                verdict={judged ? verdict : undefined}
                isDark={isDark}
                size="watch"
              />
            </>
          )}
        </div>
        {aside}
      </div>

      {judged && problem && verdict === 'correct' && (
        <PracticeFeedback
          isCorrect
          correctAnswer={state.currentProblem.answer}
          showCorrectAnswer={false}
        />
      )}

      {/* A miss: the kid's card, with the slip the server named once it stored the try (§7.4) */}
      {judged && problem && verdict === 'incorrect' && (
        <DivideFeedbackCard head={head} slip={slip} line={slipLine} isDark={isDark} />
      )}

      {note}
    </div>
  )
}
