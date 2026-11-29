'use client'

/**
 * The answer box of a paced presentation (Flash K8, Listening K10): the
 * digits typed, as Read the abacus's answer box shows them, with the
 * verdict's colour once judged.
 */

import type { TryResult } from '@/components/practice/session/useTryLifecycle'
import { css } from '../../../../../../../../styled-system/css'

export interface PacedAnswerBoxProps {
  text: string
  verdict: TryResult | undefined
  focused: boolean
  isDark: boolean
  /** Its `data-element`: the presentation's name for it */
  element: string
}

/** The digits typed, as Read the abacus's answer box shows them */
export function PacedAnswerBox({ text, verdict, focused, isDark, element }: PacedAnswerBoxProps) {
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
      data-element={element}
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
