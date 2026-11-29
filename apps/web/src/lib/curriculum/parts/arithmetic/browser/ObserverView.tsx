'use client'

/**
 * Arithmetic's observer view (practice-kinds plan §1.3, §4 K5a-3b): the
 * problem a teacher watches, drawn from the student's broadcast the way the
 * observer modal draws it today (`SessionObserverModal`: the purpose badge,
 * the problem by presentation with the student's digits, the feedback).
 * The observer modal draws it (K5b), with the watcher's abacus mirror or the
 * kid's camera beside the problem (`aside`) and the kid's glitch note under
 * the feedback (`note`).
 */

import { PracticeFeedback } from '@/components/practice/session/PracticeFeedback'
import type { ObserverViewProps } from '@/components/practice/session/sessionKind'
import { css } from '../../../../../../styled-system/css'
import { LinearProblem } from './LinearProblem'
import { PurposeBadge } from './PurposeBadge'
import { VerticalProblem } from './VerticalProblem'

export type ArithmeticObserverViewProps = ObserverViewProps

export function ArithmeticObserverView({
  state,
  presentation,
  isDark,
  aside,
  itemRef,
  note,
}: ArithmeticObserverViewProps) {
  // The verdict the kid's screen shows (the server's once settled, A23.5),
  // never one this screen works out: until the kid's screen sends one, the
  // answer is drawn as typed, unjudged
  const verdict = state.isCorrect === null ? undefined : state.isCorrect ? 'correct' : 'incorrect'
  const judged = state.phase === 'feedback' && verdict !== undefined
  const problem =
    presentation === 'linear' ? (
      <LinearProblem
        terms={state.currentProblem.terms}
        userAnswer={state.studentAnswer}
        isFocused={state.phase === 'problem'}
        isCompleted={judged}
        correctAnswer={state.currentProblem.answer}
        verdict={verdict}
        isDark={isDark}
      />
    ) : (
      <VerticalProblem
        terms={state.currentProblem.terms}
        userAnswer={state.studentAnswer}
        isFocused={state.phase === 'problem'}
        isCompleted={judged}
        correctAnswer={state.currentProblem.answer}
        verdict={verdict}
        size="large"
      />
    )

  return (
    <div
      data-component="arithmetic-observer-view"
      data-phase={state.phase}
      data-presentation={presentation}
      className={css({
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: { base: '8px', md: '16px' },
        width: '100%',
      })}
    >
      {/* Purpose badge with tooltip - matches student's view */}
      <PurposeBadge purpose={state.purpose} complexity={state.complexity} />

      {/* The problem, with the observer page's mirror or camera beside it */}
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
          {problem}
        </div>
        {aside}
      </div>

      {/* Feedback message */}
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
