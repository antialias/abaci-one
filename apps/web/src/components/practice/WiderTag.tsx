/**
 * C92 `Wider` (number size N6): beside the Challenge label of a stretch
 * problem's card, in the summary and in browse. Drawn only for a slot with
 * `stretch`; an ordinary challenge card has none.
 */

import type { ProblemSlot } from '@/db/schema/session-plans'
import { css } from '../../../styled-system/css'

export function WiderTag({
  slot,
  isDark,
}: {
  slot: Pick<ProblemSlot, 'stretch'>
  isDark: boolean
}) {
  if (!slot.stretch) return null
  return (
    <span
      data-element="wider-tag"
      className={css({
        padding: '0.125rem 0.375rem',
        borderRadius: '4px',
        border: '1px solid',
        fontSize: '0.6875rem',
        fontWeight: '500',
        whiteSpace: 'nowrap',
        borderColor: isDark ? 'orange.700' : 'orange.300',
        color: isDark ? 'orange.200' : 'orange.700',
      })}
    >
      Wider
    </span>
  )
}
