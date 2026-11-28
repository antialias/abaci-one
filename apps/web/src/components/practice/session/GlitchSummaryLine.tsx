'use client'

/**
 * The summary's one line for the grown-up (copy R1, A23.3): every glitch of
 * the session but `save_delayed`, by reference. Nothing when there is none.
 *
 * Takes the report's `glitches` as it came: a server before K5a-3c R1 sends
 * a report without it, and a report is read in whatever shape the server
 * that wrote it had (D9), so nothing here is assumed present.
 */

import { css } from '../../../../styled-system/css'
import { summaryLine } from './glitchCopy'

export function GlitchSummaryLine({
  glitches,
  isDark = false,
}: {
  /** The report's `glitches`; absent from a pre-R1 server's report */
  glitches?: { count?: unknown; refs?: unknown } | null
  isDark?: boolean
}) {
  const count = typeof glitches?.count === 'number' ? glitches.count : 0
  const refs = Array.isArray(glitches?.refs)
    ? glitches.refs.filter((r): r is string => typeof r === 'string')
    : []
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
