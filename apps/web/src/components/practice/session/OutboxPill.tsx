'use client'

/**
 * The save pill (image 4, A23.1 G3), 32 px tall as drawn: in the student row
 * by the time pill, or on its own row just under it when the row has no
 * room (A25 (22)); once an answer has waited 5 s to be saved (T2). Counts
 * the answers not saved yet; `Send now` aborts the attempt in flight and sends again at once
 * (A23.8(3)), reading `Sending…` until the reply. No Why: the action is the
 * pill. Kind-blind; the copy is `glitchCopy.ts`.
 */

import { css } from '../../../../styled-system/css'
import { CloudIcon } from './GlitchIcons'
import { PILL_SEND_NOW, PILL_SENDING, pillText } from './glitchCopy'

export interface OutboxPillProps {
  /** Answers not saved yet (tries in the outbox) */
  count: number
  /** A Send now attempt is in flight */
  sending: boolean
  onSendNow: () => void
  isDark?: boolean
}

export function OutboxPill({ count, sending, onSendNow, isDark = false }: OutboxPillProps) {
  if (count <= 0) return null
  return (
    <div
      data-component="outbox-pill"
      data-count={count}
      data-sending={sending || undefined}
      role="status"
      className={css({
        display: 'inline-flex',
        alignItems: 'center',
        gap: '8px',
        height: '32px',
        paddingX: '12px',
        borderRadius: '9999px',
        border: '1px solid',
        borderColor: isDark ? '#3730A3' : '#C7D2FE',
        backgroundColor: isDark ? '#1E1B4B' : '#EEF2FF',
        color: isDark ? '#E2E8F0' : '#334155',
        fontSize: '12px',
        whiteSpace: 'nowrap',
        flexShrink: 0,
        animation: 'fadeIn 0.2s ease-out',
        _motionReduce: { animation: 'none' },
      })}
    >
      <span
        className={css({ display: 'inline-flex' })}
        style={{ color: isDark ? '#A5B4FC' : '#4F46E5' }}
      >
        <CloudIcon />
      </span>
      <span data-element="outbox-pill-text">{pillText(count)}</span>
      <span
        aria-hidden
        className={css({
          width: '1px',
          height: '14px',
          backgroundColor: isDark ? '#4338CA' : '#C7D2FE',
        })}
      />
      <button
        type="button"
        data-action="send-now"
        disabled={sending}
        onClick={onSendNow}
        className={css({
          padding: 0,
          border: 'none',
          background: 'none',
          font: 'inherit',
          color: isDark ? '#A5B4FC' : '#4F46E5',
          textDecoration: sending ? 'none' : 'underline',
          textUnderlineOffset: '2px',
          cursor: sending ? 'default' : 'pointer',
          _focusVisible: { outline: '2px solid #6366F1', outlineOffset: '2px' },
        })}
      >
        {sending ? PILL_SENDING : PILL_SEND_NOW}
      </button>
    </div>
  )
}
