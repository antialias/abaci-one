'use client'

/**
 * A level made of several dials, in its part's panel (A47; drawn by
 * `PartPanel` in place of `LevelPanel` when the offer's level has `dials`):
 * `FIND THE LEVEL` with a switch; under it a tinted box (on) or one grey line
 * (off); then `LEVEL` and one stepper row per dial in the TIME row's style,
 * and, while a stepper is stopped by a step not offered, a grey line saying
 * why. Kind-blind: every word comes from the server's `LevelInfo`; `<Name>`
 * is filled from the kid and `<Day:ISO>` in the viewer's own time zone.
 */

import * as Switch from '@radix-ui/react-switch'
import { useId } from 'react'
import { useTheme } from '@/contexts/ThemeContext'
import type { AbacusRods, LevelDial, LevelFindingText } from '@/lib/curriculum/parts/kind'
import { css } from '../../../../styled-system/css'
import { PanelLabel } from './PanelCard'
import { RodsLine, type RodsLineKid } from './RodsLine'

/** The round − and + buttons of a stepper row (TIME, and each dial) */
export const stepperCircle = css({
  width: '2.5rem',
  height: '2.5rem',
  flexShrink: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 0,
  borderRadius: '50%',
  border: '1px solid',
  background: 'none',
  fontSize: '1.25rem',
  fontWeight: '300',
  lineHeight: 1,
  cursor: 'pointer',
  _disabled: { opacity: 0.35, cursor: 'not-allowed' },
})

export const stepperCircleStyle = (isDark: boolean) => ({
  borderColor: isDark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.15)',
  color: isDark ? '#d1d5db' : '#4b5563',
})

/** A stepper row's value, wide enough for a dial's "23 + 50" */
export const DIAL_VALUE_WIDTH = '4.5rem'

/**
 * A server text's tokens filled (A47): `<Name>`, the kid's name ("your
 * child" without one, "Your child" at a sentence's start, review F8), and
 * `<Day:ISO>`, the moment's day and month ("5 December") in the viewer's own
 * time zone (review F5; `timeZone` only for tests)
 */
export function fillName(text: string, name: string | undefined, timeZone?: string): string {
  const days = text.replace(/<Day:([^>]+)>/g, (token, iso: string) => {
    const at = new Date(iso)
    if (Number.isNaN(at.getTime())) return token
    return at.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone })
  })
  return days.replace(/<Name>/g, (_, offset: number) => {
    if (name) return name
    const startsSentence = /^\s*$|[.!?]\s+$/.test(days.slice(0, offset))
    return startsSentence ? 'Your child' : 'your child'
  })
}

/**
 * The grey lines under the dials (review F6): for each stepper stopped by a
 * step not offered, that step's `why`, one line each, no repeats; none while
 * no stepper is stopped that way (the first or last step stops none)
 */
export function whyLinesOf(dials: readonly LevelDial[]): string[] {
  const lines: string[] = []
  for (const dial of dials) {
    const at = dial.options.findIndex((o) => o.value === dial.value)
    if (at < 0) continue
    for (const direction of [-1, 1] as const) {
      if (stepOf(dial, direction) !== null) continue
      const why = dial.options[at + direction]?.why
      if (why && !lines.includes(why)) lines.push(why)
    }
  }
  return lines
}

/** The option a step lands on: the nearest offered one that way, or none */
export function stepOf(dial: LevelDial, direction: 1 | -1): number | null {
  const at = dial.options.findIndex((o) => o.value === dial.value)
  if (at < 0) return null
  for (let i = at + direction; i >= 0 && i < dial.options.length; i += direction) {
    if (dial.options[i].offered) return dial.options[i].value
  }
  return null
}

export interface DialsPanelProps {
  dials: readonly LevelDial[]
  /** The switch's state and words to show; absent draws no switch */
  finding?: LevelFindingText
  /** The rods line, as `LevelPanel` draws it; absent (or no `kid`) draws none */
  rods?: AbacusRods
  /** The kid, for `<Name>` and the rods line */
  kid?: RodsLineKid
  /** A stepper tap: the dial's id and the option value it lands on */
  onDial: (id: string, value: number) => void
  /** The switch, turned on or off by a grown-up */
  onFinding: (on: boolean) => void
}

export function DialsPanel({ dials, finding, rods, kid, onDial, onFinding }: DialsPanelProps) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const switchLabelId = useId()
  const grey = isDark ? '#9ca3af' : '#6b7280'
  const row = css({ display: 'flex', alignItems: 'center', justifyContent: 'space-between' })

  return (
    <div
      data-element="dials-panel"
      className={css({ display: 'flex', flexDirection: 'column', gap: '0.875rem' })}
    >
      {finding && (
        <>
          <div data-element="finding-row" className={row}>
            <span id={switchLabelId}>
              <PanelLabel>Find the level</PanelLabel>
            </span>
            <Switch.Root
              data-action="finding-switch"
              aria-labelledby={switchLabelId}
              checked={finding.on}
              onCheckedChange={onFinding}
              className={css({
                position: 'relative',
                width: '3rem',
                height: '1.75rem',
                flexShrink: 0,
                padding: 0,
                border: 'none',
                borderRadius: '9999px',
                cursor: 'pointer',
                transition: 'background-color 0.15s',
                _focusVisible: { outline: '2px solid', outlineOffset: '2px' },
              })}
              style={{
                backgroundColor: finding.on
                  ? '#3b82f6'
                  : isDark
                    ? 'rgba(255,255,255,0.2)'
                    : '#d1d5db',
                outlineColor: '#3b82f6',
              }}
            >
              <Switch.Thumb
                className={css({
                  display: 'block',
                  width: '1.5rem',
                  height: '1.5rem',
                  borderRadius: '9999px',
                  backgroundColor: 'white',
                  boxShadow: '0 1px 3px rgba(0,0,0,0.25)',
                  transition: 'transform 0.15s',
                  transform: 'translateX(0.125rem)',
                  '&[data-state="checked"]': { transform: 'translateX(1.375rem)' },
                })}
              />
            </Switch.Root>
          </div>
          {finding.on ? (
            <div
              data-element="finding-box"
              className={css({
                padding: '0.75rem 0.875rem',
                borderRadius: '10px',
                border: '1px solid',
              })}
              style={{
                backgroundColor: isDark ? 'rgba(59,130,246,0.12)' : '#eff6ff',
                borderColor: isDark ? 'rgba(96,165,250,0.35)' : '#bfdbfe',
              }}
            >
              {finding.heading && (
                <div
                  data-element="finding-heading"
                  className={css({ fontSize: '1rem', fontWeight: '600', marginBottom: '0.25rem' })}
                  style={{ color: isDark ? '#93c5fd' : '#1d4ed8' }}
                >
                  {fillName(finding.heading, kid?.name)}
                </div>
              )}
              <div
                data-element="finding-text"
                className={css({ fontSize: '0.9375rem', lineHeight: 1.4 })}
                style={{ color: isDark ? '#e5e7eb' : '#374151' }}
              >
                {fillName(finding.text, kid?.name)}
              </div>
            </div>
          ) : (
            <div
              data-element="finding-line"
              className={css({ fontSize: '0.8125rem', lineHeight: 1.4 })}
              style={{ color: grey }}
            >
              {fillName(finding.text, kid?.name)}
            </div>
          )}
        </>
      )}
      <PanelLabel>Level</PanelLabel>
      {dials.map((dial) => {
        const less = stepOf(dial, -1)
        const more = stepOf(dial, 1)
        const shown = dial.options.find((o) => o.value === dial.value)?.label ?? String(dial.value)
        return (
          <div key={dial.id} data-element="dial-row" data-dial={dial.id} className={row}>
            <PanelLabel>{dial.label}</PanelLabel>
            <div className={css({ display: 'flex', alignItems: 'center', gap: '0.75rem' })}>
              <button
                type="button"
                data-action="dial-minus"
                data-dial={dial.id}
                aria-label={`${dial.label} minus`}
                disabled={less === null}
                onClick={() => less !== null && onDial(dial.id, less)}
                className={stepperCircle}
                style={stepperCircleStyle(isDark)}
              >
                −
              </button>
              <span
                data-element="dial-value"
                className={css({
                  textAlign: 'center',
                  whiteSpace: 'nowrap',
                  fontSize: '1.0625rem',
                  fontWeight: '500',
                })}
                style={{ minWidth: DIAL_VALUE_WIDTH, color: isDark ? '#f3f4f6' : '#1f2937' }}
              >
                {shown}
              </span>
              <button
                type="button"
                data-action="dial-plus"
                data-dial={dial.id}
                aria-label={`${dial.label} plus`}
                disabled={more === null}
                onClick={() => more !== null && onDial(dial.id, more)}
                className={stepperCircle}
                style={stepperCircleStyle(isDark)}
              >
                +
              </button>
            </div>
          </div>
        )
      })}
      {whyLinesOf(dials).map((why) => (
        <div
          key={why}
          data-element="dials-why"
          className={css({ fontSize: '0.8125rem', lineHeight: 1.4 })}
          style={{ color: grey }}
        >
          {why}
        </div>
      ))}
      {rods && kid && <RodsLine rods={rods} kid={kid} />}
    </div>
  )
}
