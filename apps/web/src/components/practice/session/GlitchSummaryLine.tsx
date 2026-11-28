'use client'

/**
 * The summary's one line for the grown-up (copy R1, A23.3): every glitch of
 * the session but `save_delayed`, by reference. Nothing when there is none.
 */

import { css } from '../../../../styled-system/css'
import { summaryLine } from './glitchCopy'

export function GlitchSummaryLine({
  count,
  refs,
  isDark = false,
}: {
  count: number
  refs: readonly string[]
  isDark?: boolean
}) {
  if (count <= 0) return null
  return (
    <p
      data-component="glitch-summary-line"
      data-count={count}
      className={css({
        margin: 0,
        fontSize: '14px',
        color: isDark ? '#94A3B8' : '#64748B',
        textAlign: 'center',
      })}
    >
      {summaryLine(count, refs)}
    </p>
  )
}
