'use client'

/**
 * Times tables' try card (multiply-divide §7.4): one recorded try as the
 * summary's problems to review show it. The line with its answer (green
 * right, red wrong) and, on a miss, what the kid typed struck through
 * (`3 × 4 = 12  15`), or ⏱ where the time ran out.
 */

import type { SlotResult } from '@/db/schema/session-plans'
import { css } from '../../../../../../styled-system/css'
import { timesTablesAnswerOf, timesTablesLine, timesTablesPayloadItem } from '../content'
import { TIME_UP } from './ItemView'

export function TimesTablesTryCard({
  result,
  isDark,
}: {
  result: SlotResult
  presentation: string
  isDark: boolean
}) {
  const item = timesTablesPayloadItem(result.payload)
  if (!item) return null
  const timedOut = result.outcome === 'timeout'
  const said = !timedOut && typeof result.studentAnswer === 'number' ? result.studentAnswer : null
  const missTag = {
    marginLeft: '0.375rem',
    padding: '0 0.25rem',
    borderRadius: '2px',
    fontSize: '0.75rem',
    backgroundColor: isDark ? 'red.900/60' : 'red.100',
    color: isDark ? 'red.300' : 'red.700',
  } as const
  return (
    <div
      data-component="times-tables-try-card"
      data-correct={result.isCorrect}
      data-timed-out={timedOut}
      className={css({ display: 'flex', alignItems: 'center', fontFamily: 'monospace' })}
    >
      <span
        data-element="times-tables-try-answer"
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
        {timesTablesLine(item, timesTablesAnswerOf(item))}
      </span>
      {!result.isCorrect && timedOut && (
        <span data-element="times-tables-try-timeout" title={TIME_UP} className={css(missTag)}>
          ⏱
        </span>
      )}
      {!result.isCorrect && said !== null && (
        <s
          data-element="times-tables-try-said"
          className={css({ ...missTag, textDecorationThickness: '2px' })}
        >
          {said}
        </s>
      )}
    </div>
  )
}
