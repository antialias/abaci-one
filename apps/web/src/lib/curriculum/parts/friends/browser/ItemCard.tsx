'use client'

/**
 * Friends of 5 and 10's item card (K7's contract): the sentence and, once
 * the kid answered, the digit in its gap (green right, red wrong), or ⏱ for
 * a try whose time ran out. A grid's cell draws it small; browse large.
 */

import type { ItemCardProps } from '@/components/practice/session/sessionKind'
import { css } from '../../../../../../styled-system/css'
import { friendsContentOf, friendsPayloadItem } from '../content'
import { FriendsSentence } from './Sentence'

export function FriendsItemCard({
  part,
  index,
  itemId,
  shown,
  isCorrect,
  isDark,
  size,
}: ItemCardProps) {
  const items = friendsContentOf(part).items
  const item =
    items.find((i) => i.itemId === itemId) ?? items[index] ?? friendsPayloadItem(shown?.payload)
  if (!item) return null
  const timedOut = shown?.outcome === 'timeout'
  const gap =
    shown && !timedOut && typeof shown.studentAnswer === 'number' ? String(shown.studentAnswer) : ''
  const verdict = isCorrect === undefined ? undefined : isCorrect ? 'correct' : 'incorrect'
  return (
    <div
      data-component="friends-item-card"
      data-size={size}
      data-timed-out={timedOut}
      className={css({ display: 'flex', alignItems: 'center', gap: '2px' })}
    >
      <FriendsSentence
        fact={item}
        gap={timedOut ? '⏱' : gap}
        verdict={shown ? verdict : undefined}
        isDark={isDark}
        size={size === 'compact' ? 'compact' : 'item'}
      />
    </div>
  )
}
