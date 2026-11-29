'use client'

/**
 * Linear's Abacus choice (practice-kinds A28.7, A28.11 C26, C27; picture 3):
 * four buttons, the chosen one in blue, and a line on what it does.
 */

import { useTheme } from '@/contexts/ThemeContext'
import { css } from '../../../../../../../styled-system/css'
import type { LinearAbacusChoice } from '../../presentations'

const CHOICES: { id: LinearAbacusChoice; label: string; hint: string }[] = [
  {
    id: 'automatic',
    label: 'Automatic',
    hint: 'Automatic: the abacus for new skills, put away once they are solid.',
  },
  {
    id: 'with',
    label: 'With the abacus',
    hint: 'With the abacus: every number sentence on the abacus.',
  },
  { id: 'without', label: 'Without it', hint: 'Without it: every number sentence in your head.' },
  {
    id: 'half',
    label: 'Half-and-half',
    hint: 'Half-and-half: first with the abacus, then without, no game between.',
  },
]

export function AbacusChoice({
  value,
  onChange,
}: {
  value: LinearAbacusChoice
  onChange: (next: LinearAbacusChoice) => void
}) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const chosen = CHOICES.find((c) => c.id === value) ?? CHOICES[0]
  return (
    <div data-setting="linear-abacus">
      <div
        className={css({
          fontSize: '0.6875rem',
          fontWeight: '600',
          textTransform: 'uppercase',
          letterSpacing: '0.05em',
          color: isDark ? 'gray.500' : 'gray.400',
          marginBottom: '0.5rem',
        })}
      >
        Abacus
      </div>
      <div
        role="radiogroup"
        aria-label="Abacus"
        className={css({ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' })}
      >
        {CHOICES.map((choice, index) => {
          const selected = choice.id === chosen.id
          return (
            <button
              key={choice.id}
              type="button"
              role="radio"
              aria-checked={selected}
              // One tab stop; the arrow keys move the choice (a radio group)
              tabIndex={selected ? 0 : -1}
              data-option={`abacus-${choice.id}`}
              onClick={() => onChange(choice.id)}
              onKeyDown={(event) => {
                const step =
                  event.key === 'ArrowRight' || event.key === 'ArrowDown'
                    ? 1
                    : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
                      ? -1
                      : 0
                if (step === 0) return
                event.preventDefault()
                const next = CHOICES[(index + step + CHOICES.length) % CHOICES.length]
                onChange(next.id)
                const group = event.currentTarget.parentElement
                group?.querySelector<HTMLElement>(`[data-option="abacus-${next.id}"]`)?.focus()
              }}
              className={css({
                padding: '0.5rem 0.5rem',
                borderRadius: '8px',
                border: '1px solid',
                fontSize: '0.875rem',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                transition: 'all 0.15s ease',
              })}
              style={{
                backgroundColor: selected
                  ? isDark
                    ? 'rgba(59, 130, 246, 0.2)'
                    : 'rgba(59, 130, 246, 0.08)'
                  : isDark
                    ? 'rgba(255,255,255,0.03)'
                    : '#ffffff',
                borderColor: selected
                  ? isDark
                    ? '#60a5fa'
                    : '#3b82f6'
                  : isDark
                    ? 'rgba(255,255,255,0.15)'
                    : 'rgba(0,0,0,0.15)',
                color: selected ? (isDark ? '#93c5fd' : '#2563eb') : isDark ? '#d1d5db' : '#4b5563',
              }}
            >
              {choice.label}
            </button>
          )
        })}
      </div>
      <div
        data-element="linear-abacus-hint"
        className={css({ marginTop: '0.5rem', fontSize: '0.75rem', lineHeight: 1.4 })}
        style={{ color: isDark ? '#9ca3af' : '#6b7280' }}
      >
        {chosen.hint}
      </div>
    </div>
  )
}
