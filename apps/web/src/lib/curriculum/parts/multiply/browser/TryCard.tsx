'use client'

/**
 * Multiply's try card: one recorded try as the summary's problems to review
 * show it (§11). The problem with its product (green right, red wrong) and,
 * on a miss, what the kid typed ("said 920") with the slip line the server
 * named under it, and a mark where Show me was opened.
 */

import type { SlotResult } from '@/db/schema/session-plans'
import { css } from '../../../../../../styled-system/css'
import {
  multiplyAnswerOf,
  multiplyLine,
  multiplyPayloadItem,
  multiplyPayloadSlip,
  slipLineOfTry,
} from '../content'

export function MultiplyTryCard({
  result,
  isDark,
}: {
  result: SlotResult
  presentation: string
  isDark: boolean
}) {
  const item = multiplyPayloadItem(result.payload)
  if (!item) return null
  const said = typeof result.studentAnswer === 'number' ? result.studentAnswer : null
  const helped = (result.payload as { help?: unknown } | undefined)?.help === true
  const slip = multiplyPayloadSlip(result.payload)
  const slipLine =
    !result.isCorrect && said !== null && slip ? slipLineOfTry(item, said, slip) : null
  const tag = {
    marginLeft: '0.25rem',
    padding: '0 0.25rem',
    borderRadius: '2px',
    fontSize: '0.625rem',
  } as const
  return (
    <div
      data-component="multiply-try-card"
      data-correct={result.isCorrect}
      className={css({ display: 'flex', flexDirection: 'column', gap: '2px' })}
    >
      <div className={css({ display: 'flex', alignItems: 'center', fontFamily: 'monospace' })}>
        <span
          data-element="multiply-try-answer"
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
          {multiplyLine(item, multiplyAnswerOf(item))}
        </span>
        {!result.isCorrect && said !== null && (
          <span
            data-element="multiply-try-said"
            className={css({
              ...tag,
              backgroundColor: isDark ? 'red.900/60' : 'red.100',
              color: isDark ? 'red.300' : 'red.700',
            })}
          >
            said {said}
          </span>
        )}
        {helped && (
          <span
            data-element="multiply-try-helped"
            title="Opened Show me"
            className={css({
              ...tag,
              backgroundColor: isDark ? 'blue.900/60' : 'blue.100',
              color: isDark ? 'blue.300' : 'blue.700',
            })}
          >
            shown
          </span>
        )}
      </div>
      {slipLine && (
        <div
          data-element="multiply-try-slip"
          className={css({ fontSize: '0.75rem', color: isDark ? 'gray.400' : 'gray.600' })}
        >
          {slipLine}
        </div>
      )}
    </div>
  )
}
