'use client'

/**
 * Multiply's feedback card for a wrong answer (§7.2, §9; concept 3): the
 * shared card's colours, `Not quite.` (or, in the last round, `The answer
 * was 92`), and under it the slip line when one is named, its part before
 * the colon said strongly. No button: the shell slides on.
 */

import { useTheme } from '@/contexts/ThemeContext'
import { css } from '../../../../../../styled-system/css'
import { splitSlipLine } from '../content'

export function MultiplyFeedback({
  answer,
  showAnswer,
  slipLine,
}: {
  answer: number
  showAnswer: boolean
  slipLine: string | null
}) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const [strong, rest] = slipLine ? splitSlipLine(slipLine) : ['', '']
  return (
    <div
      data-element="practice-feedback"
      data-correct={false}
      className={css({
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '0.25rem',
        maxWidth: '24rem',
        padding: '0.75rem 1.5rem',
        borderRadius: '8px',
        textAlign: 'center',
        backgroundColor: isDark ? 'red.900' : 'red.100',
        color: isDark ? 'red.200' : 'red.700',
      })}
    >
      <span className={css({ fontSize: '1.25rem', fontWeight: 'bold' })}>
        {showAnswer ? `The answer was ${answer}` : 'Not quite.'}
      </span>
      {slipLine && (
        <span
          data-element="multiply-slip"
          className={css({ display: 'flex', flexDirection: 'column', fontSize: '1rem' })}
        >
          <span className={css({ fontWeight: 'bold', color: isDark ? 'gray.100' : 'gray.800' })}>
            {strong}
          </span>
          {rest && <span>{rest}</span>}
        </span>
      )}
    </div>
  )
}
