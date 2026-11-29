'use client'

/**
 * Friends of 5 and 10's observer view: the sentence the kid is filling, the
 * digit typed, and the verdict; no clock. The broadcast is the shared
 * `BroadcastState`, the number shown as `currentProblem.terms[0]` and the
 * target as its `answer`; a wrong try with no digit is time up.
 */

import { PracticeFeedback } from '@/components/practice/session/PracticeFeedback'
import type { ObserverViewProps } from '@/components/practice/session/sessionKind'
import type { BroadcastState } from '@/components/practice/session/types'
import { css } from '../../../../../../styled-system/css'
import type { FriendsFact } from '../content'
import { TIME_UP } from './ItemView'
import { FriendsSentence } from './Sentence'

/** The fact a broadcast carries; null when it holds none */
export function observedFactOf(state: Pick<BroadcastState, 'currentProblem'>): FriendsFact | null {
  const target = state.currentProblem.answer
  const shown = state.currentProblem.terms[0]
  if ((target !== 5 && target !== 10) || typeof shown !== 'number') return null
  return { target, shown }
}

export function FriendsObserverView({ state, isDark, aside, itemRef, note }: ObserverViewProps) {
  const fact = observedFactOf(state)
  const verdict = state.isCorrect === null ? undefined : state.isCorrect ? 'correct' : 'incorrect'
  const judged = state.phase === 'feedback' && verdict !== undefined
  const timedOut = judged && verdict === 'incorrect' && state.studentAnswer === ''
  return (
    <div
      data-component="friends-observer-view"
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
          {fact && (
            <FriendsSentence
              fact={fact}
              gap={state.studentAnswer}
              verdict={judged ? verdict : undefined}
              isDark={isDark}
              size="watch"
            />
          )}
        </div>
        {aside}
      </div>

      {judged && fact && (
        <PracticeFeedback
          isCorrect={verdict === 'correct'}
          correctAnswer={fact.target - fact.shown}
          showCorrectAnswer={!timedOut}
          missText={TIME_UP}
        />
      )}

      {note}
    </div>
  )
}
