'use client'

/**
 * Divide's item card (multiply-divide §7.4): compact, the problem alone
 * (`86÷4`) in a grid's cell, coloured by its verdict; large, alone in
 * browse, the line with the answer (`86 ÷ 4 = 21 r 2`).
 */

import type { ItemCardProps } from '@/components/practice/session/sessionKind'
import { css } from '../../../../../../styled-system/css'
import { divideAnswerOf, divideContentOf, divideLine, dividePayloadItem } from '../content'

export function DivideItemCard({
  part,
  index,
  itemId,
  shown,
  isCorrect,
  isDark,
  size,
}: ItemCardProps) {
  const content = divideContentOf(part)
  const item =
    content.items.find((i) => i.itemId === itemId) ??
    content.items[index] ??
    dividePayloadItem(shown?.payload)
  if (!item) return null
  const color =
    shown && isCorrect !== undefined
      ? isCorrect
        ? isDark
          ? 'green.300'
          : 'green.700'
        : isDark
          ? 'red.300'
          : 'red.700'
      : isDark
        ? 'gray.200'
        : 'gray.800'
  return (
    <div
      data-component="divide-item-card"
      data-size={size}
      className={css({
        fontFamily: 'monospace',
        fontWeight: 'bold',
        whiteSpace: 'nowrap',
        fontSize: size === 'compact' ? '0.75rem' : '1.5rem',
        color,
      })}
    >
      {size === 'compact'
        ? `${item.dividend}÷${item.divisor}`
        : divideLine(item, divideAnswerOf(item), content.showRemainder)}
    </div>
  )
}
