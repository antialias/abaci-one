'use client'

/**
 * A part's panel (practice-kinds A28.11 `PartPanel`, pictures 3 and 5): its
 * emoji, name and sentence; `TIME − n min +` (C25), one minute at a time
 * against the longest other part; its level when the kind has one
 * (`LevelPanel`); then the kind's own panel (`settingsPanelOf`). On the wide
 * dialog Time and Level sit side by side.
 */

import { useTheme } from '@/contexts/ThemeContext'
import type { PracticePlan } from '@/db/schema/player-session-preferences'
import { settingsPanelOf } from '@/lib/curriculum/parts/browser-registry'
import { canMoveMinute, settingsOf } from '@/lib/curriculum/plan/practice-plan'
import { css } from '../../../../styled-system/css'
import type { AbacusRods } from '@/lib/curriculum/parts/kind'
import { LevelPanel, type LevelPanelKid } from './LevelPanel'
import { PanelLabel } from './PanelCard'
import { type PartView, tileMinutes } from './plan-view'
import type { PlanDraft } from './usePlanDraft'

/** What a grown-up's Easier/Harder stores on the plan part (A28.8) */
export interface LevelSetting {
  level: number
  at: string
}

export interface PartPanelProps {
  view: PartView
  plan: PlanDraft
  /** The plan as `/offers` answered it: a level set before this visit is the server's to read */
  initialPlan: PracticePlan
  durationMinutes: number
  wide: boolean
  /** The kid, for the level's rods line; absent draws none */
  kid?: LevelPanelKid
  now?: () => Date
}

/** The level to show: one a grown-up set in this visit, else the kid's level from `/offers`. */
export function shownLevel(
  view: PartView,
  initialPlan: PracticePlan
): {
  level: number
  of: number
  label: string | null
  note?: string
  max?: number
  rods?: AbacusRods
} | null {
  const info = view.offer?.level
  if (!info) return null
  // The ladder's cap and its line, when the kind gives them (absent: as before)
  const max = info.max === undefined ? {} : { max: info.max }
  // The rods are the kid's, whatever level is shown
  const rods = info.rods === undefined ? {} : { rods: info.rods }
  const note = info.note === undefined ? {} : { note: info.note }
  const set = levelSettingOf(view.part.settings)
  const before = initialPlan.parts.find(
    (p) => p.kind === view.part.kind && p.presentation === view.part.presentation
  )
  const setBefore = levelSettingOf(before?.settings)
  // A level above the cap is one the server will not build (number size: Visualize
  // set to 2, then Abacus eased to 1): the server's own level, label and note stand
  if (set && set.at !== setBefore?.at && set.level <= (info.max ?? info.of)) {
    // A kind that lists its labels names the nudged level; else only the kid's own has one
    const label = info.labels?.[set.level - 1] ?? (set.level === info.level ? info.label : null)
    // The note is the server's line for the level it reported (number size N6:
    // "every fifth problem reaches into 3-digit numbers"), so a level chosen here
    // shows it only when they agree; the refetch after the save brings it back
    return {
      level: set.level,
      of: info.of,
      label,
      ...(set.level === info.level ? note : {}),
      ...max,
      ...rods,
    }
  }
  return { level: info.level, of: info.of, label: info.label, ...note, ...max, ...rods }
}

function levelSettingOf(settings: unknown): LevelSetting | null {
  if (!settings || typeof settings !== 'object') return null
  const level = (settings as { level?: unknown }).level
  if (!level || typeof level !== 'object') return null
  const { level: n, at } = level as { level?: unknown; at?: unknown }
  return typeof n === 'number' && typeof at === 'string' ? { level: n, at } : null
}

const currentTime = () => new Date()

export function PartPanel({
  view,
  plan,
  initialPlan,
  durationMinutes,
  wide,
  kid,
  now = currentTime,
}: PartPanelProps) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const offer = view.offer
  const KindPanel = settingsPanelOf(view.part.kind, view.part.presentation)
  const level = shownLevel(view, initialPlan)
  const canLess = canMoveMinute(plan.draft, view.key, -1, durationMinutes)
  const canMore = canMoveMinute(plan.draft, view.key, 1, durationMinutes)

  const nudgeLevel = (direction: 1 | -1) => {
    if (!level) return
    const next = Math.min(level.max ?? level.of, Math.max(1, level.level + direction))
    const settings = settingsOf<Record<string, unknown>>(view.part) ?? {}
    plan.setSettings(view.key, {
      ...settings,
      // A placeholder: the save stamps the server's time (stampLevelTimes)
      level: { level: next, at: now().toISOString() } satisfies LevelSetting,
    })
  }

  const circle = css({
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
  const circleStyle = {
    borderColor: isDark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.15)',
    color: isDark ? '#d1d5db' : '#4b5563',
  }

  const time = (
    <div
      data-element="part-time"
      className={css({
        display: 'flex',
        gap: '0.5rem',
      })}
      style={
        wide && level
          ? { flexDirection: 'column', alignItems: 'flex-start' }
          : { alignItems: 'center', justifyContent: 'space-between' }
      }
    >
      <PanelLabel>Time</PanelLabel>
      <div className={css({ display: 'flex', alignItems: 'center', gap: '0.75rem' })}>
        <button
          type="button"
          data-action="minute-less"
          aria-label={`Less time for ${view.name}`}
          disabled={!canLess}
          onClick={() => plan.moveMinute(view.key, -1)}
          className={circle}
          style={circleStyle}
        >
          −
        </button>
        <span
          data-element="part-time-minutes"
          className={css({
            minWidth: '3.5rem',
            textAlign: 'center',
            fontSize: '1.0625rem',
            fontWeight: '500',
          })}
          style={{ color: isDark ? '#f3f4f6' : '#1f2937' }}
        >
          {tileMinutes(view)} min
        </span>
        <button
          type="button"
          data-action="minute-more"
          aria-label={`More time for ${view.name}`}
          disabled={!canMore}
          onClick={() => plan.moveMinute(view.key, 1)}
          className={circle}
          style={circleStyle}
        >
          +
        </button>
      </div>
    </div>
  )

  const levelPanel = level && (
    <LevelPanel
      level={level.level}
      of={level.of}
      label={level.label ?? ''}
      note={level.note}
      max={level.max}
      rods={level.rods}
      kid={kid}
      onNudge={nudgeLevel}
    />
  )

  return (
    <div
      data-element="part-panel"
      data-part={view.key}
      className={css({ display: 'flex', flexDirection: 'column', gap: '0.875rem' })}
    >
      <div>
        <div
          className={css({
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            fontSize: '1.125rem',
            fontWeight: '600',
          })}
          style={{ color: isDark ? '#f3f4f6' : '#1f2937' }}
        >
          <span aria-hidden="true">{view.emoji}</span>
          <span data-element="part-panel-name">{view.name}</span>
        </div>
        {offer?.sentence && (
          <div
            data-element="part-panel-sentence"
            className={css({ marginTop: '0.375rem', fontSize: '0.9375rem', lineHeight: 1.4 })}
            style={{ color: isDark ? '#d1d5db' : '#374151' }}
          >
            {offer.sentence}
          </div>
        )}
      </div>
      {wide && levelPanel ? (
        <div
          data-element="part-panel-columns"
          className={css({
            display: 'grid',
            gridTemplateColumns: 'auto 1fr',
            columnGap: '4rem',
          })}
        >
          {time}
          {levelPanel}
        </div>
      ) : (
        <>
          {time}
          {levelPanel}
        </>
      )}
      {KindPanel && offer && (
        <KindPanel
          part={view.part as never}
          setSettings={(next: unknown) => plan.setSettings(view.key, next)}
          offer={offer}
          wide={wide}
        />
      )}
    </div>
  )
}
