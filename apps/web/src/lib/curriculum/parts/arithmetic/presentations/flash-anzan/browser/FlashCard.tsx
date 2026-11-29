'use client'

/**
 * What Flash draws on arithmetic's card (K8): one term, large and centred
 * (a subtracted term with its minus sign), or the blank card between terms;
 * and the answer box, as Read the abacus's. The kid's screen and the
 * grown-up's live view draw the same.
 */

import type { TryResult } from '@/components/practice/session/useTryLifecycle'
import { css } from '../../../../../../../../styled-system/css'

/** A term as the card shows it: `−` before a subtracted one, as the vertical problem writes it */
export function formatFlashTerm(term: number): string {
  return term < 0 ? `−${Math.abs(term)}` : String(term)
}

export function FlashTerm({
  term,
  index,
  isDark,
}: {
  /** null = the blank card (the lead-in, or between terms) */
  term: number | null
  index: number | null
  isDark: boolean
}) {
  return (
    <div
      data-element={term === null ? 'flash-blank' : 'flash-term'}
      data-index={index ?? undefined}
      className={css({
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        minWidth: '5ch',
        minHeight: { base: '7rem', md: '9rem' },
        fontFamily: 'monospace',
        fontSize: { base: '5rem', md: '7rem' },
        fontWeight: 'bold',
        lineHeight: 1,
        color: term !== null && term < 0 ? (isDark ? 'red.400' : 'red.600') : undefined,
      })}
    >
      {term === null ? ' ' : formatFlashTerm(term)}
    </div>
  )
}

/** The digits typed, as Read the abacus's answer box shows them */
export function FlashAnswerBox({
  text,
  verdict,
  focused,
  isDark,
}: {
  text: string
  verdict: TryResult | undefined
  focused: boolean
  isDark: boolean
}) {
  const border =
    verdict === 'correct'
      ? isDark
        ? 'green.400'
        : 'green.500'
      : verdict === 'incorrect'
        ? isDark
          ? 'red.400'
          : 'red.500'
        : focused
          ? 'blue.400'
          : isDark
            ? 'gray.600'
            : 'gray.300'
  return (
    <div
      data-element="flash-answer"
      data-verdict={verdict ?? 'none'}
      className={css({
        minWidth: '6ch',
        minHeight: '3.25rem',
        padding: '0.25rem 1rem',
        borderRadius: '12px',
        border: '3px solid',
        borderColor: border,
        backgroundColor:
          verdict === 'correct'
            ? isDark
              ? 'green.900'
              : 'green.50'
            : verdict === 'incorrect'
              ? isDark
                ? 'red.900'
                : 'red.50'
              : isDark
                ? 'gray.900'
                : 'gray.50',
        color: isDark ? 'gray.100' : 'gray.900',
        fontFamily: 'monospace',
        fontSize: { base: '2rem', md: '2.25rem' },
        fontWeight: 'bold',
        textAlign: 'center',
        lineHeight: '2.5rem',
      })}
    >
      {text || ' '}
    </div>
  )
}
