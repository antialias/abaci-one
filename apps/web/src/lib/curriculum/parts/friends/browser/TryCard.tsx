'use client'

/**
 * Friends of 5 and 10's try card: one recorded try as the summary's problems
 * to review show it. The sentence filled with its answer (green right, red
 * wrong) and, on a miss, what the kid typed in the words arithmetic's
 * review uses ("said 4"), or ⏱ where the time ran out.
 */

import type { SlotResult } from '@/db/schema/session-plans'
import { css } from '../../../../../../styled-system/css'
import { friendsAnswerOf, friendsPayloadItem, friendsSentence } from '../content'

export function FriendsTryCard({
  result,
  isDark,
}: {
  result: SlotResult
  presentation: string
  isDark: boolean
}) {
  const item = friendsPayloadItem(result.payload)
  if (!item) return null
  const timedOut = result.outcome === 'timeout'
  const said = !timedOut && typeof result.studentAnswer === 'number' ? result.studentAnswer : null
  const missTag = {
    marginLeft: '0.25rem',
    padding: '0 0.25rem',
    borderRadius: '2px',
    fontSize: '0.625rem',
    backgroundColor: isDark ? 'red.900/60' : 'red.100',
    color: isDark ? 'red.300' : 'red.700',
  } as const
  return (
    <div
      data-component="friends-try-card"
      data-correct={result.isCorrect}
      data-timed-out={timedOut}
      className={css({ display: 'flex', alignItems: 'center', fontFamily: 'monospace' })}
    >
      <span
        data-element="friends-try-answer"
        className={css({
          fontWeight: 'bold',
          color: result.isCorrect
            ? isDark
              ? 'green.300'
              : 'green.700'
            : isDark
              ? 'red.300'
              : 'red.700',
        })}
      >
        {friendsSentence(item, friendsAnswerOf(item))}
      </span>
      {!result.isCorrect && timedOut && (
        <span data-element="friends-try-timeout" title="Time's up." className={css(missTag)}>
          ⏱
        </span>
      )}
      {!result.isCorrect && said !== null && (
        <span data-element="friends-try-said" className={css(missTag)}>
          said {said}
        </span>
      )}
    </div>
  )
}
