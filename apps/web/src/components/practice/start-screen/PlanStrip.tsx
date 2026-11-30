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
import { ADD_TILE_PX, AddTile } from './AddTile'
import { GAME_MARK_PX, GameMark } from './GameMark'
import { PanelCard } from './PanelCard'
import { PartPanel } from './PartPanel'
import { PartTile, TILE_MIN_PX, tileMaxPx } from './PartTile'
import { WIDE_DIALOG_PX } from './plan-view'

/**
 * Space before + Add, and between two parts when no game marks show (A30:
 * the pictures' proportions replace A28.11's 56/24/44/8).
 */
export const STRIP_GAP_PX = 8

type Open = { type: 'part'; key: string } | { type: 'add' } | null

export function PlanStrip({ dialogWidth }: { dialogWidth: number | null }) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const {
    plan,
    planView,
    offers,
    offersRead,
    durationMinutes,
    gameBreakEnabled,
    showGameBreakSettings,
    initialPlanOpen,
    studentId,
    studentName,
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
        className={css({ display: 'flex', flexWrap: 'wrap', alignItems: 'stretch', rowGap: '8px' })}
      >
        {parts.map((view, i) => {
          const last = i === parts.length - 1
          const mark = marksShown && !last
          // A tile and the mark after it are one unit, so the strip wraps only
          // after a mark and a mark never starts a line
          const after = last ? 0 : mark ? GAME_MARK_PX : STRIP_GAP_PX
          const minutes = Math.max(view.minutes, 0.5)
          return (
            <div
              key={view.key}
              data-element="plan-unit"
              data-part={view.key}
              className={css({ display: 'flex', flexWrap: 'nowrap', alignItems: 'stretch' })}
              style={{
                flex: `${minutes} 1 ${after}px`,
                minWidth: TILE_MIN_PX + after,
                maxWidth: tileMaxPx(view.minutes) + after,
              }}
            >
              <div
                ref={anchor(view.key)}
                className={css({ display: 'flex', flex: '1 1 0', minWidth: 0 })}
              >
                <PartTile
                  view={view}
                  selected={shown?.type === 'part' && shown.key === view.key}
                  onSelect={() => toggle({ type: 'part', key: view.key })}
                  onRemove={sole ? undefined : () => plan.removePart(view.key)}
                />
              </div>
              {mark ? (
                <GameMark
                  name={view.name}
                  on={view.part.gameAfter}
                  onToggle={() => plan.setGameAfter(view.key, !view.part.gameAfter)}
                />
              ) : (
                !last && <div aria-hidden="true" style={{ flex: `0 0 ${STRIP_GAP_PX}px` }} />
              )}
            </div>
          )
        })}
        {offersRead && (
          <div
            ref={anchor('+add')}
            className={css({ display: 'flex' })}
            style={{ flex: `0 0 ${ADD_TILE_PX}px`, marginLeft: STRIP_GAP_PX }}
          >
            <AddTile open={shown?.type === 'add'} onToggle={() => toggle({ type: 'add' })} />
          </div>
        )}
      </div>
      {shown && (
        <div ref={panelRef}>
          <PanelCard caretX={caretX} element={shown.type === 'add' ? 'add-card' : 'part-card'}>
            {shown.type === 'add' ? (
              <AddList
                kinds={offers.kinds}
                draft={plan.draft}
                kid={{ id: studentId, name: studentName }}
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
                  kid={{ id: studentId, name: studentName }}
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
