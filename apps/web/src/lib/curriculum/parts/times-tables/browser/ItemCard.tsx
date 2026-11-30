'use client'

/**
 * Times tables' item card (K7's contract, multiply-divide §7.4): the line
 * and, once the kid answered, the number in its box (green right, red
 * wrong), or ⏱ for a try whose time ran out. A grid's cell draws it small;
 * browse large.
 */

import type { ItemCardProps } from '@/components/practice/session/sessionKind'
import { css } from '../../../../../../styled-system/css'
import { timesTablesContentOf, timesTablesPayloadItem } from '../content'
import { TimesTablesLine } from './Line'

export function TimesTablesItemCard({
  part,
  index,
  itemId,
  shown,
  isCorrect,
  isDark,
  size,
}: ItemCardProps) {
  const items = timesTablesContentOf(part).items
  const item =
    items.find((i) => i.itemId === itemId) ?? items[index] ?? timesTablesPayloadItem(shown?.payload)
  if (!item) return null
  const timedOut = shown?.outcome === 'timeout'
  const answer =
    shown && !timedOut && typeof shown.studentAnswer === 'number' ? String(shown.studentAnswer) : ''
  const verdict = isCorrect === undefined ? undefined : isCorrect ? 'correct' : 'incorrect'
  return (
    <div
      data-component="times-tables-item-card"
      data-size={size}
      data-timed-out={timedOut}
      className={css({ display: 'flex', alignItems: 'center', gap: '2px' })}
    >
      <TimesTablesLine
        fact={item}
        answer={timedOut ? '⏱' : answer}
        verdict={shown ? verdict : undefined}
        isDark={isDark}
        size={size === 'compact' ? 'compact' : 'item'}
      />
    </div>
  )
}
