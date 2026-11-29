'use client'

/**
 * Read the abacus's try card: one recorded try as the summary's problems to
 * review show it (K7). The number on the abacus, its right answer under it
 * (green right, red wrong) and, on a misread, what the kid read it as, in
 * the words arithmetic's review uses ("said 46").
 */

import type { SlotResult } from '@/db/schema/session-plans'
import { css } from '../../../../../../styled-system/css'
import { formatReadValue, readAbacusPayloadItem } from '../content'
import { ReadAbacusPicture } from './Picture'

export function ReadAbacusTryCard({
  result,
  isDark,
}: {
  result: SlotResult
  presentation: string
  isDark: boolean
}) {
  const item = readAbacusPayloadItem(result.payload)
  if (!item) return null
  const said = typeof result.studentAnswer === 'number' ? result.studentAnswer : null
  return (
    <div
      data-component="read-abacus-try-card"
      data-correct={result.isCorrect}
      className={css({
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '4px',
      })}
    >
      <ReadAbacusPicture value={item.value} columns={item.columns} maxHeight="120px" />
      <div className={css({ display: 'flex', alignItems: 'center', fontFamily: 'monospace' })}>
        <span
          data-element="read-abacus-try-answer"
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
          {formatReadValue(item.value)}
        </span>
        {!result.isCorrect && said !== null && (
          <span
            data-element="read-abacus-try-said"
            className={css({
              marginLeft: '0.25rem',
              padding: '0 0.25rem',
              borderRadius: '2px',
              fontSize: '0.625rem',
              backgroundColor: isDark ? 'red.900/60' : 'red.100',
              color: isDark ? 'red.300' : 'red.700',
            })}
          >
            said {formatReadValue(said)}
          </span>
        )}
      </div>
    </div>
  )
}
