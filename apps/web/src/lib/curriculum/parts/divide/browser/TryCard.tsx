'use client'

/**
 * Divide's try card (multiply-divide §7.4): one recorded try as the
 * summary's problems to review show it. The line with its answer,
 * `86 ÷ 4 = 21 r 2` (green right, red wrong), and on a miss what the kid
 * typed, struck through, and under it the slip line the server named (§11).
 */

import type { SlotResult } from '@/db/schema/session-plans'
import { css } from '../../../../../../styled-system/css'
import {
  answerText,
  divideAnswerOf,
  divideLine,
  dividePayloadItem,
  dividePayloadSaid,
  dividePayloadSlip,
} from '../content'
import { slipLineOf } from '../copy'

export function DivideTryCard({
  result,
  isDark,
}: {
  result: SlotResult
  presentation: string
  isDark: boolean
}) {
  const item = dividePayloadItem(result.payload)
  if (!item) return null
  const level = (result.payload as { level?: unknown } | undefined)?.level
  const shows = level !== 1
  const said = dividePayloadSaid(result.payload)
  // The slip the server stored (§11), under the miss
  const slip = result.isCorrect ? null : dividePayloadSlip(result.payload)
  const slipLine = slip && said ? slipLineOf(slip, item, said) : null
  return (
    <div
      data-component="divide-try-card"
      data-correct={result.isCorrect}
      className={css({ display: 'flex', flexDirection: 'column', gap: '0.125rem' })}
    >
      <div
        className={css({
          display: 'flex',
          alignItems: 'center',
          gap: '0.375rem',
          fontFamily: 'monospace',
        })}
      >
        <span
          data-element="divide-try-answer"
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
          {divideLine(item, divideAnswerOf(item), shows)}
        </span>
        {!result.isCorrect && said && (
          <span
            data-element="divide-try-said"
            className={css({
              textDecoration: 'line-through',
              fontSize: '0.75rem',
              color: isDark ? 'red.300' : 'red.700',
            })}
          >
            {answerText(said, shows)}
          </span>
        )}
      </div>
      {slipLine && (
        <div
          data-element="divide-try-slip"
          data-slip={slip ?? undefined}
          className={css({ fontSize: '0.8125rem', color: isDark ? 'gray.300' : 'gray.700' })}
        >
          {slipLine}
        </div>
      )}
    </div>
  )
}
