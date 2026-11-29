'use client'

/**
 * Read the abacus's try card: one recorded try, the number on the abacus
 * and what the kid read it as. As arithmetic's, nothing in the app renders
 * it yet.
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
      <span
        className={css({
          fontFamily: 'monospace',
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
        {formatReadValue(Number(result.studentAnswer))}
      </span>
    </div>
  )
}
