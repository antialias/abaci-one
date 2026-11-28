'use client'

/**
 * Ending early with answers not saved yet (A23.4, copy E1): `Wait` keeps the
 * session (the outbox keeps draining, the pill shows), `End anyway` ends it
 * and the pending answers are lost, said plainly. When the outbox drains with
 * this open, the page ends as the tap asked. Kind-blind.
 */

import { css } from '../../../../styled-system/css'
import { END_EARLY_END_ANYWAY, END_EARLY_WAIT, endEarlyText } from './glitchCopy'

export interface EndEarlyConfirmProps {
  /** Answers not saved yet */
  count: number
  onWait: () => void
  onEndAnyway: () => void
  isDark?: boolean
}

export function EndEarlyConfirm({
  count,
  onWait,
  onEndAnyway,
  isDark = false,
}: EndEarlyConfirmProps) {
  return (
    <div
      data-component="end-early-confirm"
      className={css({
        position: 'fixed',
        inset: 0,
        zIndex: 10000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
        backgroundColor: 'rgba(15, 23, 42, 0.35)',
      })}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="end-early-confirm-text"
        className={css({
          width: 'min(360px, 100%)',
          padding: '20px',
          borderRadius: '12px',
          backgroundColor: isDark ? '#0F172A' : 'white',
          border: '1px solid',
          borderColor: isDark ? '#334155' : '#E2E8F0',
          boxShadow: '0 10px 30px rgba(15, 23, 42, 0.18)',
        })}
      >
        <p
          id="end-early-confirm-text"
          data-element="end-early-confirm-text"
          className={css({
            margin: 0,
            fontSize: '16px',
            color: isDark ? '#E2E8F0' : '#334155',
          })}
        >
          {endEarlyText(count)}
        </p>
        <div
          className={css({
            display: 'flex',
            justifyContent: 'flex-end',
            gap: '10px',
            marginTop: '18px',
          })}
        >
          <button
            type="button"
            data-action="end-early-wait"
            onClick={onWait}
            className={css({
              padding: '8px 16px',
              borderRadius: '8px',
              border: '1px solid',
              borderColor: isDark ? '#4338CA' : '#A5B4FC',
              backgroundColor: isDark ? '#1E1B4B' : '#EEF2FF',
              color: isDark ? '#C7D2FE' : '#4338CA',
              fontWeight: '600',
              cursor: 'pointer',
            })}
          >
            {END_EARLY_WAIT}
          </button>
          <button
            type="button"
            data-action="end-early-anyway"
            onClick={onEndAnyway}
            className={css({
              padding: '8px 16px',
              borderRadius: '8px',
              border: '1px solid',
              borderColor: isDark ? '#475569' : '#CBD5E1',
              backgroundColor: 'transparent',
              color: isDark ? '#E2E8F0' : '#334155',
              cursor: 'pointer',
            })}
          >
            {END_EARLY_END_ANYWAY}
          </button>
        </div>
      </div>
    </div>
  )
}
