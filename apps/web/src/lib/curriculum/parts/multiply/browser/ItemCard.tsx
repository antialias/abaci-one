'use client'

/**
 * Multiply's item card (K7's contract): the problem and, once the kid
 * answered, the product typed (green right, red wrong). A grid's cell draws
 * it small; browse large.
 */

import type { ItemCardProps } from '@/components/practice/session/sessionKind'
import { css } from '../../../../../../styled-system/css'
import { multiplyContentOf, multiplyLine, multiplyPayloadItem } from '../content'

export function MultiplyItemCard({
  part,
  index,
  itemId,
  shown,
  isCorrect,
  isDark,
  size,
}: ItemCardProps) {
  const items = multiplyContentOf(part).items
  const item =
    items.find((i) => i.itemId === itemId) ?? items[index] ?? multiplyPayloadItem(shown?.payload)
  if (!item) return null
  const typed = shown && typeof shown.studentAnswer === 'number' ? String(shown.studentAnswer) : ''
  const colour =
    isCorrect === undefined || !shown
      ? isDark
        ? 'gray.100'
        : 'gray.900'
      : isCorrect
        ? isDark
          ? 'green.300'
          : 'green.700'
        : isDark
          ? 'red.300'
          : 'red.700'
  return (
    <div
      data-component="multiply-item-card"
      data-size={size}
      className={css({
        display: 'flex',
        alignItems: 'center',
        fontFamily: 'monospace',
        fontWeight: 'bold',
        whiteSpace: 'nowrap',
        fontSize: size === 'compact' ? '0.75rem' : '1.75rem',
        color: isDark ? 'gray.100' : 'gray.900',
      })}
    >
      {multiplyLine(item)} ={' '}
      <span data-element="multiply-item-answer" className={css({ color: colour })}>
        {typed || '?'}
      </span>
    </div>
  )
}
