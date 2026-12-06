'use client'

/**
 * A part's panel (practice-kinds A28.11 `PartPanel`, pictures 3 and 5): its
 * emoji, name and sentence; `TIME − n min +` (C25), one minute at a time
 * against the longest other part; its level when the kind has one
 * (`LevelPanel`); then the kind's own panel (`settingsPanelOf`). On the wide
 * dialog Time and Level sit side by side.
 */

import { useEffect, useState } from 'react'
import { useTheme } from '@/contexts/ThemeContext'
import type { PracticePlan } from '@/db/schema/player-session-preferences'
import { settingsPanelOf } from '@/lib/curriculum/parts/browser-registry'
import { canMoveMinute, settingsOf } from '@/lib/curriculum/plan/practice-plan'
import { css } from '../../../../styled-system/css'
import type { AbacusRods, LevelDial, LevelFindingText } from '@/lib/curriculum/parts/kind'
import { DIAL_VALUE_WIDTH, DialsPanel, stepperCircle, stepperCircleStyle } from './DialsPanel'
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

/** What a grown-up's stepper tap stores on the plan part (A47): every dial's value */
export interface DialsSetting {
  values: Record<string, number>
  at: string
}

/** What a grown-up's switch stores on the plan part (A47) */
export interface FindingSetting {
  on: boolean
  at: string
}

function dialsSettingOf(settings: unknown): DialsSetting | null {
  if (!settings || typeof settings !== 'object') return null
  const dials = (settings as { dials?: unknown }).dials
  if (!dials || typeof dials !== 'object') return null
  const { at, ...rest } = dials as Record<string, unknown>
  if (typeof at !== 'string') return null
  const values: Record<string, number> = {}
  for (const [id, v] of Object.entries(rest)) if (typeof v === 'number') values[id] = v
  return { values, at }
}

function findingSettingOf(settings: unknown): FindingSetting | null {
  if (!settings || typeof settings !== 'object') return null
  const finding = (settings as { finding?: unknown }).finding
  if (!finding || typeof finding !== 'object') return null
  const { on, at } = finding as { on?: unknown; at?: unknown }
  return typeof on === 'boolean' && typeof at === 'string' ? { on, at } : null
}

/** The words two switch states show, as one string to compare */
const wordsOf = (f: LevelFindingText | undefined) =>
  f ? JSON.stringify([f.on, f.heading ?? null, f.text]) : ''

/** What `shownDials` returns: what to draw, and the echo it draws, if any */
export interface ShownDials {
  dials: readonly LevelDial[]
  finding?: LevelFindingText
  rods?: AbacusRods
  /**
   * A tap in this visit being echoed: `key` names its taps (their `at`s), and
   * `answered` says the server's `LevelInfo` now shows what the echo shows
   */
  echo: { key: string; answered: boolean } | null
}

/**
 * The dials to show (A47), for a level that has them. A grown-up's tap in
 * this visit (a dials or switch setting whose `at` is not the one the visit
 * opened with) is echoed at once, whatever is stored (review F1): the tapped
 * values and `finding.after.change`; the switch with `after.switchOn` /
 * `after.switchOff`, the later tap's words winning. The echo ends when the
 * save's refetch answers: once the server's `LevelInfo` shows the same
 * values and words (`echo.answered`), the panel keeps the echo's `key` in
 * `answered` and draws the server's own `LevelInfo` from then on.
 */
export function shownDials(
  view: PartView,
  initialPlan: PracticePlan,
  answered: ReadonlySet<string> = new Set()
): ShownDials | null {
  const info = view.offer?.level
  if (!info?.dials) return null
  const before = initialPlan.parts.find(
    (p) => p.kind === view.part.kind && p.presentation === view.part.presentation
  )?.settings
  const dialsSet = dialsSettingOf(view.part.settings)
  const dialsTapped = dialsSet && dialsSet.at !== dialsSettingOf(before)?.at ? dialsSet : null
  const findingSet = findingSettingOf(view.part.settings)
  const findingTapped =
    findingSet && findingSet.at !== findingSettingOf(before)?.at ? findingSet : null
  const rods = info.rods === undefined ? {} : { rods: info.rods }
  const server = info.finding ? (({ after: _, ...words }) => words)(info.finding) : undefined
  const serverShown = {
    dials: info.dials,
    ...(server === undefined ? {} : { finding: server }),
    ...rods,
  }

  if (!dialsTapped && !findingTapped) return { ...serverShown, echo: null }
  const key = `${dialsTapped?.at ?? ''}|${findingTapped?.at ?? ''}`
  if (answered.has(key)) return { ...serverShown, echo: { key, answered: true } }

  const dials = dialsTapped
    ? info.dials.map((dial) => {
        const value = dialsTapped.values[dial.id]
        return dial.options.some((o) => o.value === value) ? { ...dial, value } : dial
      })
    : info.dials

  let finding: LevelFindingText | undefined
  if (info.finding) {
    const { after } = info.finding
    const latest =
      dialsTapped && findingTapped
        ? findingTapped.at > dialsTapped.at
          ? 'finding'
          : 'dials'
        : dialsTapped
          ? 'dials'
          : 'finding'
    finding =
      latest === 'dials' ? after.change : findingTapped!.on ? after.switchOn : after.switchOff
  }

  const same =
    dials.every((d, i) => d.value === info.dials![i].value) && wordsOf(finding) === wordsOf(server)
  return {
    dials,
    ...(finding === undefined ? {} : { finding }),
    ...rods,
    echo: { key, answered: same },
  }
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
  // The taps whose echo the server's level has answered (review F1)
  const [answered, setAnswered] = useState<ReadonlySet<string>>(() => new Set())
  const dialed = shownDials(view, initialPlan, answered)
  const answeredKey = dialed?.echo?.answered ? dialed.echo.key : null
  useEffect(() => {
    if (answeredKey === null) return
    setAnswered((keys) => (keys.has(answeredKey) ? keys : new Set(keys).add(answeredKey)))
  }, [answeredKey])
  // A level of dials draws its own panel; `level` stays for the older ladder
  const level = dialed ? null : shownLevel(view, initialPlan)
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

  // A47: a stepper tap stores every dial's value; the switch its state.
  // The `at`s are placeholders the save stamps, as a level nudge's is.
  const setDial = (id: string, value: number) => {
    if (!dialed) return
    const settings = settingsOf<Record<string, unknown>>(view.part) ?? {}
    plan.setSettings(view.key, {
      ...settings,
      dials: {
        ...Object.fromEntries(dialed.dials.map((d) => [d.id, d.value])),
        [id]: value,
        at: now().toISOString(),
      },
    })
  }
  const setFinding = (on: boolean) => {
    const settings = settingsOf<Record<string, unknown>>(view.part) ?? {}
    plan.setSettings(view.key, {
      ...settings,
      finding: { on, at: now().toISOString() } satisfies FindingSetting,
    })
  }

  const circle = stepperCircle
  const circleStyle = stepperCircleStyle(isDark)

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
          // Beside the dials, as wide as their values so the buttons line up
          style={{
            color: isDark ? '#f3f4f6' : '#1f2937',
            ...(dialed ? { minWidth: DIAL_VALUE_WIDTH } : {}),
          }}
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

  const levelPanel = dialed ? (
    <DialsPanel
      dials={dialed.dials}
      finding={dialed.finding}
      rods={dialed.rods}
      kid={kid}
      onDial={setDial}
      onFinding={setFinding}
    />
  ) : (
    level && (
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
      {wide && level && levelPanel ? (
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
