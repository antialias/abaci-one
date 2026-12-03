'use client'

/**
 * Counting by's try card (counting by CB7, CB8): one recorded stretch as the
 * summary's problems to review show it. The stretch as a line
 * (`12 → +3 +3 +3 → 21`, green right, red wrong); on a miss, the value the
 * kid typed and the slip's word; a mark with the count of check-ins on the
 * way when any (C82), red when one was off the way (a row stored before A39).
 * The `data-timed` attribute keeps its name from when a timer asked for them.
 */

import type { SlotResult } from '@/db/schema/session-plans'
import { css } from '../../../../../../styled-system/css'
import { type CountingPayload, countingPayloadItem, countingPayloadOnTheWay } from '../content'
import { slipTagWords, stretchLineWords, onTheWayMarkWords } from './words'

export function CountingTryCard({
  result,
  isDark,
}: {
  result: SlotResult
  presentation: string
  isDark: boolean
}) {
  const item = countingPayloadItem(result.payload)
  if (!item) return null
  const answered = (result.outcome ?? 'answered') === 'answered'
  const said = answered && typeof result.studentAnswer === 'number' ? result.studentAnswer : null
  const slip = (result.payload as Partial<CountingPayload> | undefined)?.slip
  const onTheWay = countingPayloadOnTheWay(result.payload)
  const off = onTheWay.filter((t) => !t.placement.on).length
  const tag = {
    marginLeft: '0.25rem',
    padding: '0 0.25rem',
    borderRadius: '2px',
    fontSize: '0.625rem',
  } as const
  const red = {
    backgroundColor: isDark ? 'red.900/60' : 'red.100',
    color: isDark ? 'red.300' : 'red.700',
  } as const
  return (
    <div
      data-component="counting-try-card"
      data-correct={result.isCorrect}
      data-timed={onTheWay.length}
      data-off-the-way={off}
      className={css({
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        fontFamily: 'monospace',
      })}
    >
      <span
        data-element="counting-try-line"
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
        {stretchLineWords(item.startValue, item.terms, item.expected)}
      </span>
      {!result.isCorrect && said !== null && (
        <span data-element="counting-try-said" className={css({ ...tag, ...red })}>
          said {said}
          {slip && slip.slip !== 'right' ? `, ${slipTagWords(slip)}` : ''}
        </span>
      )}
      {onTheWay.length > 0 && (
        <span
          data-element="counting-try-timed"
          title={onTheWayMarkWords(onTheWay.length, off)}
          className={css({
            ...tag,
            ...(off > 0
              ? red
              : {
                  backgroundColor: isDark ? 'gray.700' : 'gray.100',
                  color: isDark ? 'gray.300' : 'gray.600',
                }),
          })}
        >
          {onTheWayMarkWords(onTheWay.length, off)}
        </span>
      )}
    </div>
  )
}
