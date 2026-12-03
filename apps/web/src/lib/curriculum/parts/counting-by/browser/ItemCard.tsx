'use client'

/**
 * Counting by's item card (K7's contract, counting by CB7, A39): compact,
 * the step and where it ends (`+3 → 21`; a running sum's `+1…+10`); large,
 * the whole stretch
 * (`12 → +3 +3 +3 → 21`). Green right, red wrong once answered. A grid's
 * cell draws it small; browse large.
 */

import type { ItemCardProps } from '@/components/practice/session/sessionKind'
import { css } from '../../../../../../styled-system/css'
import { expectedOf, termsOf, valueAt } from '../chain'
import { countingContentOf, countingPayloadItem, runOf } from '../content'
import { stretchLineWords, stretchShortWords } from './words'

/** The stretch a cell draws: the part's item, else the stored try's */
function stretchOf(
  part: ItemCardProps['part'],
  index: number,
  itemId: string,
  shown: ItemCardProps['shown']
) {
  const content = countingContentOf(part)
  const item = content.items.find((i) => i.itemId === itemId) ?? content.items[index]
  const run = item ? runOf(content, item) : undefined
  if (item && run) {
    return {
      startValue: valueAt(run, item.from),
      terms: termsOf(run, item),
      expected: expectedOf(run, item),
      running: run.chain.shape === 'running',
    }
  }
  const stored = countingPayloadItem(shown?.payload)
  return stored
    ? {
        startValue: stored.startValue,
        terms: stored.terms,
        expected: stored.expected,
        running: stored.chain.shape === 'running',
      }
    : null
}

export function CountingItemCard({
  part,
  index,
  itemId,
  shown,
  isCorrect,
  isDark,
  size,
}: ItemCardProps) {
  const stretch = stretchOf(part, index, itemId, shown)
  if (!stretch) return null
  const colour =
    !shown || isCorrect === undefined
      ? isDark
        ? 'gray.200'
        : 'gray.800'
      : isCorrect
        ? isDark
          ? 'green.300'
          : 'green.700'
        : isDark
          ? 'red.300'
          : 'red.700'
  return (
    <div
      data-component="counting-item-card"
      data-size={size}
      className={css({
        fontFamily: 'monospace',
        fontWeight: 'bold',
        whiteSpace: size === 'compact' ? 'nowrap' : 'normal',
        fontSize: size === 'compact' ? '0.75rem' : '1.5rem',
        color: colour,
      })}
    >
      {size === 'compact'
        ? stretchShortWords(stretch.terms, stretch.expected, stretch.running)
        : stretchLineWords(stretch.startValue, stretch.terms, stretch.expected)}
    </div>
  )
}
