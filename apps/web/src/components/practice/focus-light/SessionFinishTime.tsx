'use client'

/**
 * The bar's finish time (A45): a small finish flag and the time of day the
 * session should end, in the mood box's old place. Still: not a button, not
 * focusable, nothing to tap.
 */

import { css } from '../../../../styled-system/css'
import { formatFinishTime } from './finishTime'

export function SessionFinishTime({ at, isDark }: { at: number; isDark: boolean }) {
  const time = formatFinishTime(at)
  return (
    <div
      data-element="session-eta"
      role="img"
      aria-label={`Finishes around ${time}`}
      className={css({
        display: 'flex',
        alignItems: 'center',
        gap: '5px',
        flexShrink: 0,
        height: 'var(--session-bar-control)',
        paddingX: '2px',
        fontWeight: '700',
        fontSize: 'calc(var(--session-bar-control) * 0.5)',
        fontVariantNumeric: 'tabular-nums',
        lineHeight: 1,
        whiteSpace: 'nowrap',
        userSelect: 'none',
        color: isDark ? 'gray.200' : 'gray.700',
      })}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        width="1.1em"
        height="1.1em"
        className={css({ flexShrink: 0 })}
      >
        {/* The pole */}
        <path d="M4 2.5 V18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        {/* The flag, checked */}
        <path d="M5 3 H17 V11 H5 Z" fill={isDark ? '#f3f4f6' : '#ffffff'} stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
        <path
          d="M5 3 H8 V5.67 H5 Z M11 3 H14 V5.67 H11 Z M8 5.67 H11 V8.33 H8 Z M14 5.67 H17 V8.33 H14 Z M5 8.33 H8 V11 H5 Z M11 8.33 H14 V11 H11 Z"
          fill="currentColor"
        />
      </svg>
      <span>{time}</span>
    </div>
  )
}
