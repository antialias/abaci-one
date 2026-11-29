'use client'

/**
 * Read the abacus's item card (K7): the number on the abacus and, once the
 * kid answered, what they read it as (green right, red wrong). A grid's
 * cell draws it small; browse draws it large.
 */

import type { ItemCardProps } from '@/components/practice/session/sessionKind'
import { css } from '../../../../../../styled-system/css'
import { formatReadValue, readAbacusContentOf, readAbacusPayloadItem } from '../content'
import { ReadAbacusPicture } from './Picture'

export function ReadAbacusItemCard({
  part,
  index,
  itemId,
  shown,
  isCorrect,
  isDark,
  size,
}: ItemCardProps) {
  const planned = readAbacusContentOf(part).items.find((i) => i.itemId === itemId)
  const item =
    planned ?? readAbacusContentOf(part).items[index] ?? readAbacusPayloadItem(shown?.payload)
  if (!item) return null
  const answered = shown && typeof shown.studentAnswer === 'number' ? shown.studentAnswer : null
  return (
    <div
      data-component="read-abacus-item-card"
      data-size={size}
      data-value={item.value}
      className={css({
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '4px',
      })}
    >
      <ReadAbacusPicture
        value={item.value}
        columns={item.columns}
        maxHeight={size === 'compact' ? '64px' : '200px'}
      />
      {answered !== null && (
        <span
          data-element="read-abacus-item-answer"
          className={css({
            fontFamily: 'monospace',
            fontWeight: 'bold',
            fontSize: size === 'compact' ? 'sm' : 'xl',
            color:
              isCorrect === undefined
                ? isDark
                  ? 'gray.200'
                  : 'gray.800'
                : isCorrect
                  ? isDark
                    ? 'green.300'
                    : 'green.700'
                  : isDark
                    ? 'red.300'
                    : 'red.700',
          })}
        >
          {formatReadValue(answered)}
        </span>
      )}
    </div>
  )
}
