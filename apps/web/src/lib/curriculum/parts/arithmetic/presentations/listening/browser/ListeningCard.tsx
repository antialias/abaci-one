'use client'

/**
 * What Listening draws on arithmetic's card (A36): while the numbers are
 * said, the ear and one dot per number, filled as each is said; never a
 * number. And the card that comes first: while the part's sounds load
 * (C61), then Start (C60); and when sound cannot work (C62).
 */

import { css } from '../../../../../../../../styled-system/css'
import type { GateStatus } from './useListeningGate'

export function ListeningEar({
  count,
  said,
  speaking,
  isDark,
}: {
  /** Numbers in the problem */
  count: number
  /** Numbers said so far */
  said: number
  /** Whether a word is being said now */
  speaking: boolean
  isDark: boolean
}) {
  return (
    <div
      data-element="listening-ear"
      data-said={said}
      data-speaking={speaking ? 'true' : 'false'}
      className={css({
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 'min(1rem, 4cqh)',
        // Its room from the card's (input step 3: cqh is the card's)
        minHeight: 'clamp(4.5rem, 36cqh, 9rem)',
        justifyContent: 'center',
      })}
    >
      <div
        aria-hidden
        className={css({
          fontSize: 'clamp(2.5rem, 24cqh, 5rem)',
          lineHeight: 1,
          transition: 'transform 150ms',
        })}
        style={{ transform: speaking ? 'scale(1.12)' : 'scale(1)' }}
      >
        👂
      </div>
      <div data-element="listening-dots" className={css({ display: 'flex', gap: '0.6rem' })}>
        {Array.from({ length: count }, (_, i) => (
          <span
            key={`dot-${i}`}
            data-element="listening-dot"
            data-filled={i < said ? 'true' : 'false'}
            className={css({
              width: '0.9rem',
              height: '0.9rem',
              borderRadius: '50%',
              border: '2px solid',
              borderColor: isDark ? 'blue.300' : 'blue.500',
            })}
            style={{
              backgroundColor: i < said ? (isDark ? '#90cdf4' : '#3182ce') : 'transparent',
            }}
          />
        ))}
      </div>
    </div>
  )
}

export function ListeningGateCard({
  status,
  onTap,
  isDark,
}: {
  status: GateStatus
  onTap: () => void
  isDark: boolean
}) {
  const broken = status === 'broken'
  return (
    <div
      data-element="listening-card"
      data-status={status}
      className={css({
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '0.75rem',
        padding: '1rem',
        textAlign: 'center',
        maxWidth: '22rem',
      })}
    >
      <div aria-hidden className={css({ fontSize: '3.5rem', lineHeight: 1 })}>
        👂
      </div>
      {status === 'card' && (
        <>
          <div className={css({ fontSize: '1.5rem', fontWeight: 'bold' })}>Ready to listen?</div>
          <div className={css({ color: isDark ? 'gray.300' : 'gray.600' })}>
            Turn the sound up, then tap.
          </div>
        </>
      )}
      {status === 'loading' && (
        <div
          data-element="listening-loading"
          className={css({ fontSize: '1.25rem', color: isDark ? 'gray.300' : 'gray.600' })}
        >
          Getting the sounds…
        </div>
      )}
      {broken && (
        <div className={css({ fontSize: '1.25rem', fontWeight: 'bold' })}>
          Sound isn't working on this device.
        </div>
      )}
      {status !== 'loading' && (
        <button
          type="button"
          data-action={broken ? 'listening-try-again' : 'listening-start'}
          onClick={onTap}
          className={css({
            marginTop: '0.5rem',
            padding: '0.75rem 2.5rem',
            fontSize: '1.25rem',
            fontWeight: 'bold',
            borderRadius: '12px',
            border: 'none',
            cursor: 'pointer',
            backgroundColor: 'blue.500',
            color: 'white',
            _hover: { backgroundColor: 'blue.600' },
          })}
        >
          {broken ? 'Try again' : 'Start'}
        </button>
      )}
    </div>
  )
}
