'use client'

/**
 * The list the `+ Add` tile opens (practice-kinds A28.11 `AddList`, picture
 * 4, C34–C38): every part not in the plan, its emoji, name and sentence with
 * `Add`; `Too short at {n} min` in place of the button when no part has
 * minutes to give; a part that is not ready yet is locked with why.
 */

import { useTheme } from '@/contexts/ThemeContext'
import type { PracticePlan } from '@/db/schema/player-session-preferences'
import type { KindOffer } from '@/lib/curriculum/plan/offers'
import { addPartMinutes, planKey } from '@/lib/curriculum/plan/practice-plan'
import { css } from '../../../../styled-system/css'

export interface AddListProps {
  kinds: readonly KindOffer[]
  draft: PracticePlan
  durationMinutes: number
  onAdd: (offer: KindOffer) => void
}

export function AddList({ kinds, draft, durationMinutes, onAdd }: AddListProps) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const inPlan = new Set(draft.parts.map(planKey))
  const rows = kinds.filter((k) => !inPlan.has(k.key))
  const text = isDark ? '#f3f4f6' : '#1f2937'
  const muted = isDark ? '#9ca3af' : '#6b7280'
  const divider = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)'

  return (
    <div data-element="add-list">
      <div
        data-element="add-list-title"
        className={css({ fontSize: '1.0625rem', fontWeight: '500', paddingBottom: '0.625rem' })}
        style={{ color: text, borderBottom: `1px solid ${divider}` }}
      >
        Add a part
      </div>
      {rows.length === 0 ? (
        <div
          data-element="add-list-empty"
          className={css({ paddingTop: '0.75rem', fontSize: '0.875rem' })}
          style={{ color: muted }}
        >
          Every part is in the plan.
        </div>
      ) : (
        rows.map((kind, i) => {
          const locked = kind.standing.state === 'not-yet'
          const minutes = addPartMinutes(draft, kind.startingMinutes, durationMinutes)
          return (
            <div
              key={kind.key}
              data-element="add-row"
              data-part={kind.key}
              data-locked={locked || undefined}
              className={css({
                display: 'flex',
                alignItems: 'center',
                gap: '0.75rem',
                padding: '0.625rem 0',
              })}
              style={{ borderTop: i === 0 ? undefined : `1px solid ${divider}` }}
            >
              <span
                aria-hidden="true"
                className={css({
                  fontSize: '1.75rem',
                  lineHeight: 1,
                  width: '2.25rem',
                  flexShrink: 0,
                  textAlign: 'center',
                })}
              >
                {locked ? '🔒' : kind.emoji}
              </span>
              <div className={css({ flex: 1, minWidth: 0 })}>
                <div
                  data-element="add-row-name"
                  className={css({ fontSize: '0.9375rem', fontWeight: '500' })}
                  style={{ color: locked ? muted : text }}
                >
                  {kind.name}
                </div>
                <div
                  data-element="add-row-sentence"
                  className={css({
                    fontSize: '0.8125rem',
                    lineHeight: 1.35,
                    marginTop: '0.125rem',
                  })}
                  style={{ color: muted }}
                >
                  {kind.standing.state === 'not-yet'
                    ? `Not yet: ${kind.standing.reason}`
                    : kind.sentence}
                </div>
              </div>
              {!locked &&
                (minutes > 0 ? (
                  <button
                    type="button"
                    data-action="add-kind"
                    onClick={() => onAdd(kind)}
                    className={css({
                      flexShrink: 0,
                      padding: '0.375rem 1.25rem',
                      borderRadius: '8px',
                      border: '2px solid',
                      background: 'none',
                      fontSize: '0.9375rem',
                      fontWeight: '600',
                      cursor: 'pointer',
                    })}
                    style={{
                      borderColor: isDark ? '#22c55e' : '#16a34a',
                      color: isDark ? '#22c55e' : '#16a34a',
                    }}
                  >
                    Add
                  </button>
                ) : (
                  <span
                    data-element="add-too-short"
                    className={css({ flexShrink: 0, fontSize: '0.8125rem' })}
                    style={{ color: muted }}
                  >
                    {`Too short at ${durationMinutes} min`}
                  </span>
                ))}
            </div>
          )
        })
      )}
    </div>
  )
}
