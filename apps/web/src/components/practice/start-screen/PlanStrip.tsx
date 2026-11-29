'use client'

/**
 * The plan in the open settings (practice-kinds A28.11 `PlanStrip`, pictures
 * 2–5): `PRACTICE PLAN` (C3), a tile per part with a game mark in each gap
 * and `+ Add` last, then `Tap a part to change it.` (C30). A tile opens its
 * part's panel, `+ Add` the list of parts to add, each under a caret.
 *
 * One line while it fits; when it cannot (a phone), it wraps only at a game:
 * each run of parts with no game between them stays on one line.
 */

import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { useTheme } from '@/contexts/ThemeContext'
import { css } from '../../../../styled-system/css'
import { useStartPracticeModal } from '../StartPracticeModalContext'
import { AddList } from './AddList'
import { AddTile } from './AddTile'
import { GameMark } from './GameMark'
import { PanelCard } from './PanelCard'
import { PartPanel } from './PartPanel'
import { PartTile, TILE_MIN_PX } from './PartTile'
import { runsOf, WIDE_DIALOG_PX } from './plan-view'

/** The gap between strip items (A28.11 sizing) */
export const STRIP_GAP_PX = 8

type Open = { type: 'part'; key: string } | { type: 'add' } | null

export function PlanStrip({ dialogWidth }: { dialogWidth: number | null }) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const {
    plan,
    planView,
    offers,
    durationMinutes,
    gameBreakEnabled,
    showGameBreakSettings,
    initialPlanOpen,
  } = useStartPracticeModal()
  const [open, setOpen] = useState<Open>(() =>
    initialPlanOpen === 'add'
      ? { type: 'add' }
      : initialPlanOpen
        ? { type: 'part', key: initialPlanOpen }
        : null
  )
  const panelRef = useRef<HTMLDivElement>(null)
  const anchors = useRef(new Map<string, HTMLElement>())
  const [caretX, setCaretX] = useState<number | null>(null)

  const parts = planView.parts
  const openKey = open?.type === 'part' ? open.key : open?.type === 'add' ? '+add' : null
  const openView = open?.type === 'part' ? parts.find((p) => p.key === open.key) : undefined
  // A part taken out closes its panel
  const shown: Open = open?.type === 'part' && !openView ? null : open
  const marksShown = showGameBreakSettings && gameBreakEnabled
  const wide = dialogWidth !== null && dialogWidth >= WIDE_DIALOG_PX

  const anchor = useCallback(
    (key: string) => (el: HTMLElement | null) => {
      if (el) anchors.current.set(key, el)
      else anchors.current.delete(key)
    },
    []
  )

  // The caret points at the middle of the tile that opened the card
  useLayoutEffect(() => {
    if (!openKey || !panelRef.current) {
      setCaretX(null)
      return
    }
    const place = () => {
      const tile = anchors.current.get(openKey)
      const card = panelRef.current
      if (!tile || !card) return setCaretX(null)
      const t = tile.getBoundingClientRect()
      const c = card.getBoundingClientRect()
      setCaretX(t.left + t.width / 2 - c.left)
    }
    place()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(place)
    observer.observe(panelRef.current)
    return () => observer.disconnect()
  }, [openKey, parts])

  const toggle = (next: Exclude<Open, null>) =>
    setOpen((prev) =>
      prev?.type === next.type &&
      (next.type === 'add' || (prev.type === 'part' && prev.key === next.key))
        ? null
        : next
    )

  const runs = runsOf(parts)
  const sole = parts.length <= 1

  return (
    <div data-setting="practice-plan">
      <div
        data-element="plan-label"
        className={css({
          fontSize: '0.6875rem',
          fontWeight: '600',
          color: isDark ? 'gray.500' : 'gray.400',
          textTransform: 'uppercase',
          letterSpacing: '0.05em',
          marginBottom: '0.5rem',
          '@media (max-width: 480px), (max-height: 700px)': {
            marginBottom: '0.25rem',
            fontSize: '0.625rem',
          },
        })}
      >
        Practice plan
      </div>
      <div
        data-element="plan-strip"
        className={css({ display: 'flex', flexWrap: 'wrap', alignItems: 'stretch' })}
        style={{ gap: STRIP_GAP_PX }}
      >
        {runs.map((run, r) => {
          const runMinutes = run.reduce((sum, v) => sum + Math.max(v.minutes, 1), 0)
          return (
            <div
              key={run[0].key}
              data-element="plan-run"
              className={css({ display: 'flex', flexWrap: 'nowrap', alignItems: 'stretch' })}
              style={{ gap: STRIP_GAP_PX, flex: `${runMinutes} 1 0` }}
            >
              {run.map((view, i) => (
                <div key={view.key} className={css({ display: 'contents' })}>
                  <div
                    ref={anchor(view.key)}
                    className={css({ display: 'flex' })}
                    style={{ flex: `${Math.max(view.minutes, 1)} 1 0`, minWidth: TILE_MIN_PX }}
                  >
                    <PartTile
                      view={view}
                      selected={shown?.type === 'part' && shown.key === view.key}
                      onSelect={() => toggle({ type: 'part', key: view.key })}
                      onRemove={sole ? undefined : () => plan.removePart(view.key)}
                    />
                  </div>
                  {marksShown && (i < run.length - 1 || r < runs.length - 1) && (
                    <GameMark
                      name={view.name}
                      on={view.part.gameAfter}
                      onToggle={() => plan.setGameAfter(view.key, !view.part.gameAfter)}
                    />
                  )}
                </div>
              ))}
            </div>
          )
        })}
        <div ref={anchor('+add')} className={css({ display: 'flex' })}>
          <AddTile open={shown?.type === 'add'} onToggle={() => toggle({ type: 'add' })} />
        </div>
      </div>
      {shown && (
        <div ref={panelRef}>
          <PanelCard caretX={caretX} element={shown.type === 'add' ? 'add-card' : 'part-card'}>
            {shown.type === 'add' ? (
              <AddList
                kinds={offers.kinds}
                draft={plan.draft}
                durationMinutes={durationMinutes}
                onAdd={(kind) => {
                  plan.addPart(kind)
                  setOpen(null)
                }}
              />
            ) : (
              openView && (
                <PartPanel
                  view={openView}
                  plan={plan}
                  initialPlan={offers.plan}
                  durationMinutes={durationMinutes}
                  wide={wide}
                />
              )
            )}
          </PanelCard>
        </div>
      )}
      {!shown && (
        <div
          data-element="plan-hint"
          className={css({ marginTop: '0.5rem', fontSize: '0.75rem' })}
          style={{ color: isDark ? '#9ca3af' : '#6b7280' }}
        >
          Tap a part to change it.
        </div>
      )}
    </div>
  )
}
