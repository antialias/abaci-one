'use client'

/**
 * Listening's live view for the grown-up (A36): the watcher cannot hear
 * it, so it shows the problem's numbers in a row with the one being said
 * marked, from the broadcast's `presentationState` (the kid's card state,
 * from the item's first broadcast: A33 F5), then the answer as typed and
 * the verdict, as Flash's.
 */

import { PracticeFeedback } from '@/components/practice/session/PracticeFeedback'
import type { ObserverViewProps } from '@/components/practice/session/sessionKind'
import { css } from '../../../../../../../../styled-system/css'
import { formatFlashTerm } from '../../flash-anzan/browser/FlashCard'
import { flashShownOf } from '../../flash-anzan/browser/FlashObserverView'
import { PacedAnswerBox } from '../../paced/browser/AnswerBox'

export function ListeningObserverView({ state, isDark, aside, itemRef, note }: ObserverViewProps) {
  const verdict = state.isCorrect === null ? undefined : state.isCorrect ? 'correct' : 'incorrect'
  const judged = state.phase === 'feedback' && verdict !== undefined
  const shown = flashShownOf(state.presentationState)
  const terms = state.currentProblem.terms
  const done = judged || shown?.done === true
  const speaking = shown?.term ?? null

  const card = done ? (
    <PacedAnswerBox
      text={state.studentAnswer}
      verdict={judged ? verdict : undefined}
      focused={state.phase === 'problem'}
      isDark={isDark}
      element="listening-answer"
    />
  ) : (
    <div
      data-element="listening-heard"
      className={css({
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '0.5rem',
      })}
    >
      <div aria-hidden className={css({ fontSize: '2rem', lineHeight: 1 })}>
        👂
      </div>
      <div
        className={css({
          display: 'flex',
          gap: '0.75rem',
          flexWrap: 'wrap',
          justifyContent: 'center',
        })}
      >
        {terms.map((term, i) => (
          <span
            key={`term-${i}`}
            data-element="listening-term"
            data-index={i}
            data-speaking={i === speaking ? 'true' : 'false'}
            className={css({
              fontFamily: 'monospace',
              fontSize: { base: '1.75rem', md: '2.25rem' },
              fontWeight: 'bold',
              padding: '0.1rem 0.5rem',
              borderRadius: '8px',
              border: '2px solid',
            })}
            style={{
              borderColor: i === speaking ? (isDark ? '#90cdf4' : '#3182ce') : 'transparent',
              backgroundColor: i === speaking ? (isDark ? '#2a4365' : '#ebf8ff') : 'transparent',
              color: term < 0 ? (isDark ? '#fc8181' : '#c53030') : undefined,
            }}
          >
            {formatFlashTerm(term)}
          </span>
        ))}
      </div>
    </div>
  )

  return (
    <div
      data-component="arithmetic-observer-view"
      data-phase={state.phase}
      data-presentation="listening"
      data-listening={shown === null ? 'unknown' : done ? 'done' : 'running'}
      data-speaking={speaking ?? undefined}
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
