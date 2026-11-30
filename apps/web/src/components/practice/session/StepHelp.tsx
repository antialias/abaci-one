'use client'

/**
 * Show me, one step at a time (multiply-divide §8.6, D14; concept
 * `docs/practice-kinds/design/multiply-divide/5-show-me-step.jpg`): the
 * problem, the abacus at the step's before with the bead arrows to its after
 * (the shared `HelpAbacus`, not interactive), what is said, and Back / Next
 * with `n of m`. The kid steps at their own pace; the last step reads the
 * answer. Close returns to the item. No clock, no auto-advance.
 *
 * Kind-neutral: it takes a worked problem (`parts/soroban`'s `Worked`), so
 * Multiply and Divide draw the same help and neither owns it.
 */

import { AbacusStatic, useAbacusDisplay } from '@soroban/abacus-react'
import { useState } from 'react'
import { useTheme } from '@/contexts/ThemeContext'
import type { Worked } from '@/lib/curriculum/parts/soroban/steps'
import { css } from '../../../../styled-system/css'
import { HelpAbacus } from '../HelpAbacus'

/** The most rods the picture draws (§8.4): a wider abacus shows its rightmost nine */
const MOST_RODS_DRAWN = 9

export interface StepHelpProps {
  worked: Worked
  /** The problem as the item shows it (`23 × 4`) */
  problem: string
  /**
   * The rods of the kid's abacus (the part's `rods`): the picture draws
   * `min(rods, 9)`, never fewer than the problem's working rods; absent draws
   * the working rods
   */
  abacusRods?: number
  onClose: () => void
  /** Each step shown, by index (a kind's idle timer restarts on it) */
  onStep?: (index: number) => void
}

/** The first sentence, said strongly, and the rest */
function splitSay(say: string): [string, string] {
  const match = /^(.+?[.!?])\s+(.+)$/s.exec(say)
  return match ? [match[1], match[2]] : [say, '']
}

export function StepHelp({ worked, problem, abacusRods, onClose, onStep }: StepHelpProps) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const { config } = useAbacusDisplay()
  const [index, setIndex] = useState(0)
  const steps = worked.steps
  const step = steps[index]
  const last = steps.length - 1
  const columns = Math.max(worked.rods, Math.min(abacusRods ?? worked.rods, MOST_RODS_DRAWN))
  const [lead, rest] = splitSay(step.say)

  const go = (next: number) => {
    const clamped = Math.max(0, Math.min(last, next))
    setIndex(clamped)
    onStep?.(clamped)
  }

  const button = css({
    flex: '1',
    maxWidth: '10rem',
    padding: '0.75rem 1rem',
    borderRadius: '12px',
    fontSize: '1.125rem',
    fontWeight: '600',
    cursor: 'pointer',
    _disabled: { opacity: 0.4, cursor: 'not-allowed' },
  })

  return (
    <div
      data-component="step-help"
      data-step-kind={step.kind}
      className={css({
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '1rem',
        width: '100%',
        maxWidth: '32rem',
        margin: '0 auto',
        padding: '1.5rem 1rem',
        borderRadius: '20px',
        boxShadow: 'md',
      })}
      style={{ backgroundColor: isDark ? '#1f2937' : '#ffffff' }}
    >
      <button
        type="button"
        data-action="step-help-close"
        aria-label="Close"
        onClick={onClose}
        className={css({
          position: 'absolute',
          top: '0.75rem',
          right: '0.75rem',
          width: '2.5rem',
          height: '2.5rem',
          borderRadius: '9999px',
          border: 'none',
          fontSize: '1.25rem',
          cursor: 'pointer',
        })}
        style={{
          backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#f3f4f6',
          color: isDark ? '#e5e7eb' : '#374151',
        }}
      >
        ✕
      </button>

      <div
        data-element="step-help-problem"
        className={css({ fontSize: '1.5rem', fontWeight: '600' })}
        style={{ color: isDark ? '#e5e7eb' : '#374151' }}
      >
        {problem}
      </div>

      <div data-element="step-help-picture" data-before={step.before} data-after={step.after}>
        {step.delta === 0 ? (
          <AbacusStatic
            value={step.after}
            columns={columns}
            // The still abacus has no custom shape (as the display dropdown draws it)
            beadShape={config.beadShape === 'custom' ? 'diamond' : config.beadShape}
            colorScheme={config.colorScheme}
            hideInactiveBeads={config.hideInactiveBeads}
            showNumbers={false}
            scaleFactor={columns > 5 ? 0.9 : 1.2}
          />
        ) : (
          <HelpAbacus
            // The help abacus is uncontrolled: each step starts its own
            key={index}
            currentValue={step.before}
            targetValue={step.after}
            columns={columns}
            scaleFactor={columns > 5 ? 0.9 : 1.2}
            interactive={false}
            showSummary={false}
            showValueLabels={false}
            showTargetReached={false}
          />
        )}
      </div>

      <div
        data-element="step-help-say"
        className={css({ textAlign: 'center', maxWidth: '26rem' })}
        aria-live="polite"
      >
        <div
          className={css({ fontSize: '1.5rem', fontWeight: '700' })}
          style={{ color: isDark ? '#f9fafb' : '#111827' }}
        >
          {lead}
        </div>
        {rest && (
          <div
            className={css({ marginTop: '0.5rem', fontSize: '1.125rem' })}
            style={{ color: isDark ? '#d1d5db' : '#4b5563' }}
          >
            {rest}
          </div>
        )}
      </div>

      <div
        className={css({
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '1rem',
          width: '100%',
          marginTop: '0.5rem',
        })}
      >
        <button
          type="button"
          data-action="step-help-back"
          disabled={index === 0}
          onClick={() => go(index - 1)}
          className={button}
          style={{
            backgroundColor: 'transparent',
            border: `2px solid ${isDark ? 'rgba(255,255,255,0.25)' : '#d1d5db'}`,
            color: isDark ? '#e5e7eb' : '#374151',
          }}
        >
          Back
        </button>
        <span
          data-element="step-help-count"
          className={css({ fontSize: '1.125rem' })}
          style={{ color: isDark ? '#9ca3af' : '#6b7280' }}
        >
          {`${index + 1} of ${steps.length}`}
        </span>
        <button
          type="button"
          data-action="step-help-next"
          disabled={index === last}
          onClick={() => go(index + 1)}
          className={button}
          style={{ backgroundColor: '#3b82f6', border: '2px solid #3b82f6', color: '#ffffff' }}
        >
          Next
        </button>
      </div>
    </div>
  )
}
