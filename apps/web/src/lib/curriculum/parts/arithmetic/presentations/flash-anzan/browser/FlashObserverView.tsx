'use client'

/**
 * Flash's live view for the grown-up (K8): the same card as the kid's, in
 * step, from the broadcast's `presentationState` (the kid's `FlashShown`),
 * then the answer as typed and the verdict. A broadcast without it (a kid's
 * screen from before K8) draws the whole problem, as arithmetic's view does.
 */

import { PracticeFeedback } from '@/components/practice/session/PracticeFeedback'
import type { ObserverViewProps } from '@/components/practice/session/sessionKind'
import { css } from '../../../../../../../../styled-system/css'
import type { FlashShown } from '../../../browser/useDigitEntry'
import { VerticalProblem } from '../../../browser/VerticalProblem'
import { FlashAnswerBox, FlashTerm } from './FlashCard'

/** The broadcast's card state, when it is one */
export function flashShownOf(value: unknown): FlashShown | null {
  if (!value || typeof value !== 'object') return null
  const { term, done, replays } = value as Record<string, unknown>
  if (term !== null && typeof term !== 'number') return null
  if (typeof done !== 'boolean') return null
  return { term, done, replays: typeof replays === 'number' ? replays : 0 }
}

export function FlashObserverView({ state, isDark, aside, itemRef, note }: ObserverViewProps) {
  const verdict = state.isCorrect === null ? undefined : state.isCorrect ? 'correct' : 'incorrect'
  const judged = state.phase === 'feedback' && verdict !== undefined
  const shown = flashShownOf(state.presentationState)
  const terms = state.currentProblem.terms
  const done = judged || shown === null || shown.done

  const card =
    shown === null ? (
      <VerticalProblem
        terms={terms}
        userAnswer={state.studentAnswer}
        isFocused={state.phase === 'problem'}
        isCompleted={judged}
        correctAnswer={state.currentProblem.answer}
        verdict={verdict}
        size="large"
      />
    ) : done ? (
      <FlashAnswerBox
        text={state.studentAnswer}
        verdict={judged ? verdict : undefined}
        focused={state.phase === 'problem'}
        isDark={isDark}
      />
    ) : (
      <FlashTerm
        term={shown.term === null ? null : (terms[shown.term] ?? null)}
        index={shown.term}
        isDark={isDark}
      />
    )

  return (
    <div
      data-component="arithmetic-observer-view"
      data-phase={state.phase}
      data-presentation="flash_anzan"
      data-flash={shown === null ? 'unknown' : shown.done ? 'done' : 'running'}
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
        <div ref={itemRef} className={css({ flexShrink: 0 })}>
          {card}
        </div>
        {aside}
      </div>

      {state.studentAnswer && judged && (
        <PracticeFeedback
          isCorrect={verdict === 'correct'}
          correctAnswer={state.currentProblem.answer}
        />
      )}

      {note}
    </div>
  )
}
