'use client'

/**
 * The live session's one slim bar (plan of record A41): the site's header and
 * the session's sub-nav give way to it on every screen. In order: the kid's
 * picture (their context popover), the session controls (⏸ ▾), the progress
 * dots windowed around the kid's item, the finish time (a small flag and the
 * time of day the session should end, A45; still, nothing to tap), and ≡, the
 * site's menu. Icons, not words: kids can't be expected to read;
 * the menus are the grown-up's and use words.
 *
 * The save pill (A23.1 G3) sits after the dots when the row has room, else
 * on its own row just under the bar (A25 (22)). In a game break the dots and
 * the finish time give way to the break's HUD: the game, its time left and the way
 * back to practice. The focus banner (the math rule being worked on), when
 * there is one, is a row under the bar.
 *
 * Keeps `data-component="practice-sub-nav"`, which e2e helpers measure.
 */

import * as Popover from '@radix-ui/react-popover'
import { useEffect, useRef, useState } from 'react'
import { PlayerStuffModal } from '@/components/my-stuff/PlayerStuffModal'
import { useTheme } from '@/contexts/ThemeContext'
import { breaksEnabled } from '@/db/schema/session-plan-helpers'
import type { SessionPart, SessionPlan } from '@/db/schema/session-plans'
import { useStudentStakeholders } from '@/hooks/useStudentStakeholders'
import { css } from '../../../styled-system/css'
import { SessionFinishTime } from './focus-light/SessionFinishTime'
import { barButtonClass, SessionControlsMenu, SiteMenu } from './SessionBarMenus'
import {
  type RedoTarget,
  SessionProgressIndicator,
  type SessionProgressIndicatorProps,
} from './SessionProgressIndicator'
import { StudentContextPopoverContent } from './StudentContextPopover'
import { OutboxPill } from './session/OutboxPill'
import { usePillInRow } from './session/usePillInRow'

/**
 * Session HUD data for active practice sessions
 */
export interface SessionHudData {
  /** Is the session currently paused? */
  isPaused: boolean
  /** All session parts */
  parts: SessionPart[]
  /** Current part index */
  currentPartIndex: number
  /** Current part info */
  currentPart: {
    /** The part's presentation id (`SessionPart['type']`, a string since practice-kinds K3) */
    type: string
    partNumber: number
  }
  /**
   * The report's progress (`position.progress`): items done and planned
   * across the session. Undefined until the report has loaded; the counts
   * that read it are not shown before then.
   */
  progress?: { done: number; total: number }
  /** Items planned after the current part (the report's later parts) */
  laterPartItems?: number
  /**
   * The progress dots' props: the plan's parts and tries and the cursor (one
   * dot per item of each part's kind, practice-kinds K5b).
   */
  dots: Pick<
    SessionProgressIndicatorProps,
    'parts' | 'results' | 'currentPartIndex' | 'currentSlotIndex'
  >
  /**
   * When the session should finish (epoch ms, to the minute; A45): shown
   * once the report's progress has loaded
   */
  finishAt?: number | null
  /** Whether browse mode is active */
  isBrowseMode: boolean
  /** Callbacks for transport controls */
  onPause: () => void
  onResume: () => void
  onEndEarly: () => void
  onToggleBrowse: () => void
  /** Navigate to specific problem in browse mode */
  onBrowseNavigate?: (linearIndex: number) => void
  /** Redo a previously completed problem (tap on completed dot) */
  onRedoProblem?: (target: RedoTarget) => void
  /** Cancel redo and return to current session position */
  onCancelRedo?: () => void
  /** Linear index of the problem currently being redone (undefined = not in redo mode) */
  redoLinearIndex?: number
  /** Whether the end session request is in flight */
  isEndingSession?: boolean
  /** Full session plan (its break setting draws the game marks) */
  plan?: SessionPlan
  /**
   * The save pill (A23.1 G3, image 4): shown once an answer has waited 5 s
   * to be saved; absent while every answer is saved
   */
  outbox?: { count: number; sending: boolean }
  /** The pill's Send now */
  onSendNow?: () => void
}

/**
 * Game break HUD data - shown when student is on a game break
 */
export interface GameBreakHudData {
  /** When the game break started (timestamp) */
  startTime: number
  /** Maximum duration in milliseconds */
  maxDurationMs: number
  /** Callback to end the game break early */
  onSkip: () => void
  /** Optional: The specific game being played (icon emoji) */
  gameIcon?: string
  /** Optional: The specific game name being played */
  gameName?: string
}

export interface SessionBarProps {
  student: { id: string; name: string; emoji: string; color: string }
  /** The session's HUD (absent before the plan has a current part) */
  sessionHud?: SessionHudData
  /** In a game break: the break's HUD takes the dots' and the finish time's place */
  gameBreakHud?: GameBreakHudData
  /** Math-sentence skills shown in the focus banner under the bar */
  focusSkills?: string[]
}

/** Milliseconds since `since` (less `less`), ticking while `running`, held while not */
function useElapsedMs(since: number | undefined, less: number, running: boolean) {
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    if (since === undefined) {
      setElapsed(0)
      return
    }
    if (!running) return
    const update = () => setElapsed(Math.max(0, Date.now() - since - less))
    update()
    const interval = setInterval(update, 100)
    return () => clearInterval(interval)
  }, [since, less, running])
  return elapsed
}

export function SessionBar({ student, sessionHud, gameBreakHud, focusSkills }: SessionBarProps) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const isOnGameBreak = !!gameBreakHud
  const showFocusBanner = !!focusSkills && focusSkills.length > 0 && !!sessionHud && !isOnGameBreak

  // The kid's My Stuff, from their picture's popover (outlives the popover)
  const [showStuffModal, setShowStuffModal] = useState(false)
  const { data: stakeholdersData } = useStudentStakeholders(student.id)
  const viewerRelationship = stakeholdersData?.viewerRelationship ?? null

  // The save pill sits after the dots when the row has room, else on its own
  // row just under the bar (A25 (22))
  const rowRef = useRef<HTMLDivElement | null>(null)
  const pillRef = useRef<HTMLDivElement | null>(null)
  const outbox = sessionHud?.outbox && sessionHud.onSendNow ? sessionHud.outbox : null
  const pillInRow = usePillInRow(rowRef, pillRef, (outbox?.count ?? 0) > 0)
  const pill = outbox && sessionHud?.onSendNow && (
    <div ref={pillRef} data-element="outbox-pill-slot" className={css({ flexShrink: 0 })}>
      <OutboxPill
        count={outbox.count}
        sending={outbox.sending}
        onSendNow={sessionHud.onSendNow}
        isDark={isDark}
      />
    </div>
  )

  const gameBreakElapsedMs = useElapsedMs(gameBreakHud?.startTime, 0, isOnGameBreak)
  const gameBreakRemainingMs = gameBreakHud
    ? Math.max(0, gameBreakHud.maxDurationMs - gameBreakElapsedMs)
    : 0
  const gameBreakPercentRemaining = gameBreakHud
    ? (gameBreakRemainingMs / gameBreakHud.maxDurationMs) * 100
    : 0
  const gameBreakMinutes = Math.floor(gameBreakRemainingMs / 60000)
  const gameBreakSeconds = Math.floor((gameBreakRemainingMs % 60000) / 1000)

  return (
    <nav
      data-component="practice-sub-nav"
      data-context="session"
      data-variant="slim"
      aria-label="Practice session"
      className={css({
        position: 'relative',
        flexShrink: 0,
        zIndex: 90,
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: isDark ? 'gray.900' : 'gray.100',
        borderBottom: '1px solid',
        borderColor: isDark ? 'gray.700' : 'gray.300',
        maxWidth: '100vw',
        // The controls' size: 34 px on a phone, 44 on a tablet (the sheet)
        '--session-bar-control': '34px',
        '@media (min-width: 768px) and (min-height: 600px)': {
          '--session-bar-control': '44px',
        },
      })}
    >
      <div
        ref={rowRef}
        data-element="sub-nav-main-row"
        className={css({
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          height: '52px',
          paddingLeft: 'calc(env(safe-area-inset-left, 0px) + 10px)',
          paddingRight: 'calc(env(safe-area-inset-right, 0px) + 10px)',
          overflow: 'hidden',
          '@media (orientation: landscape) and (max-height: 500px)': { height: '46px' },
          '@media (min-width: 768px) and (min-height: 600px)': {
            height: '64px',
            gap: '12px',
            paddingLeft: 'calc(env(safe-area-inset-left, 0px) + 16px)',
            paddingRight: 'calc(env(safe-area-inset-right, 0px) + 16px)',
          },
        })}
      >
        {/* 1. The kid's picture: their context popover */}
        <Popover.Root>
          <Popover.Trigger asChild>
            <button
              type="button"
              data-element="student-avatar"
              aria-label={`${student.name}: dashboard, skills and stuff`}
              className={css({
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                width: 'var(--session-bar-control)',
                height: 'var(--session-bar-control)',
                padding: 0,
                border: 'none',
                borderRadius: '50%',
                fontSize: 'calc(var(--session-bar-control) * 0.55)',
                lineHeight: 1,
                cursor: 'pointer',
                _focusVisible: {
                  outline: '2px solid',
                  outlineColor: 'blue.400',
                  outlineOffset: '2px',
                },
              })}
              style={{ backgroundColor: student.color }}
            >
              {student.emoji}
            </button>
          </Popover.Trigger>
          <StudentContextPopoverContent
            student={student}
            isDark={isDark}
            showRelationship={!!viewerRelationship && viewerRelationship.type !== 'none'}
            onOpenStuff={() => setShowStuffModal(true)}
          />
        </Popover.Root>

        {/* In a game break: the game, its time left, the way back */}
        {isOnGameBreak && gameBreakHud && (
          <div
            data-section="game-break-hud"
            className={css({
              flex: 1,
              minWidth: 0,
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            })}
          >
            <span
              role="img"
              aria-label={gameBreakHud.gameName || 'Game break'}
              className={css({
                fontSize: 'calc(var(--session-bar-control) * 0.62)',
                flexShrink: 0,
              })}
            >
              {gameBreakHud.gameIcon || '🎮'}
            </span>
            <div
              data-element="game-break-timer"
              className={css({
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                flexShrink: 0,
                height: 'var(--session-bar-control)',
                padding: '0 8px',
                borderRadius: '10px',
                fontFamily: 'var(--font-mono, monospace)',
                fontWeight: '700',
                fontSize: '14px',
              })}
              style={{
                backgroundColor:
                  gameBreakPercentRemaining > 30
                    ? isDark
                      ? 'rgba(34, 197, 94, 0.2)'
                      : 'rgba(34, 197, 94, 0.12)'
                    : isDark
                      ? 'rgba(234, 179, 8, 0.2)'
                      : 'rgba(234, 179, 8, 0.12)',
                color:
                  gameBreakPercentRemaining > 30
                    ? isDark
                      ? '#86efac'
                      : '#16a34a'
                    : isDark
                      ? '#fde047'
                      : '#ca8a04',
              }}
            >
              <span aria-hidden="true">⏱️</span>
              <span>
                {gameBreakMinutes}:{gameBreakSeconds.toString().padStart(2, '0')}
              </span>
            </div>
            {/* The time left, as a bar that shrinks */}
            <div
              data-element="game-break-progress-bar"
              className={css({
                flex: 1,
                minWidth: '24px',
                height: '6px',
                borderRadius: '3px',
                overflow: 'hidden',
                backgroundColor: isDark ? 'gray.800' : 'gray.300',
              })}
            >
              <div
                className={css({ height: '100%', transition: 'width 0.5s linear' })}
                style={{
                  width: `${gameBreakPercentRemaining}%`,
                  backgroundColor:
                    gameBreakPercentRemaining > 50
                      ? '#22c55e'
                      : gameBreakPercentRemaining > 20
                        ? '#eab308'
                        : '#ef4444',
                }}
              />
            </div>
            <button
              type="button"
              data-action="skip-game-break"
              aria-label="Back to practice"
              onClick={gameBreakHud.onSkip}
              className={barButtonClass(isDark)}
              style={{
                width: 'calc(var(--session-bar-control) * 1.45)',
                fontSize: 'calc(var(--session-bar-control) * 0.45)',
              }}
            >
              <span aria-hidden="true">🧮</span>
              <span aria-hidden="true">▶</span>
            </button>
          </div>
        )}

        {sessionHud && !isOnGameBreak && (
          <>
            {/* 2. The session controls (⏸ ▾) */}
            <SessionControlsMenu
              studentId={student.id}
              isPaused={sessionHud.isPaused}
              isBrowseMode={sessionHud.isBrowseMode}
              isEndingSession={sessionHud.isEndingSession}
              canObserve={
                viewerRelationship?.type === 'parent' || viewerRelationship?.type === 'teacher'
              }
              onPause={sessionHud.onPause}
              onResume={sessionHud.onResume}
              onToggleBrowse={sessionHud.onToggleBrowse}
              onEndEarly={sessionHud.onEndEarly}
              isDark={isDark}
            />

            {/* 3. The progress dots, windowed around the kid's item */}
            <div
              data-element="progress-indicator"
              className={css({ flex: 1, minWidth: 0, display: 'flex' })}
            >
              <SessionProgressIndicator
                {...sessionHud.dots}
                isBrowseMode={sessionHud.isBrowseMode}
                onNavigate={sessionHud.onBrowseNavigate}
                onRedoProblem={sessionHud.onRedoProblem}
                onCancelRedo={sessionHud.onCancelRedo}
                redoLinearIndex={sessionHud.redoLinearIndex}
                isDark={isDark}
                compact
                windowed
                // The plan's break setting, not "a game is still ahead": the
                // dots mark every game, the ones already played too
                gameBreakEnabled={sessionHud.plan ? breaksEnabled(sessionHud.plan) : false}
              />
            </div>

            {/* The save pill, after the dots when it fits (image 4) */}
            {pillInRow && pill}

            {/* 4. When the session should finish, as a time of day (the
                report's progress, so it waits for the report) */}
            {sessionHud.progress && sessionHud.finishAt != null && (
              <SessionFinishTime at={sessionHud.finishAt} isDark={isDark} />
            )}
          </>
        )}

        {/* Before the plan has a part: the room the HUD would take */}
        {!sessionHud && !isOnGameBreak && <div className={css({ flex: 1 })} />}

        {/* 5. ≡: the site's menu */}
        <SiteMenu isDark={isDark} />
      </div>

      {/* The save pill's own row, when the bar has no room for it */}
      {!pillInRow && pill && !isOnGameBreak && (
        <div
          data-element="outbox-pill-row"
          className={css({ display: 'flex', justifyContent: 'center', padding: '0 10px 6px' })}
        >
          {pill}
        </div>
      )}

      {/* The focus banner: the math rule being worked on */}
      {showFocusBanner && (
        <div
          data-element="focus-skill-banner"
          className={css({
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '1rem',
            padding: '2px 0.75rem',
            borderTop: '1px solid',
            borderColor: isDark ? 'gray.800' : 'gray.200',
            backgroundColor: isDark ? 'gray.800/60' : 'gray.50',
            fontSize: '1.0625rem',
            fontWeight: '700',
            fontFamily: 'var(--font-mono, monospace)',
            color: isDark ? 'white' : 'gray.900',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          })}
        >
          {focusSkills.join('   ')}
        </div>
      )}

      <PlayerStuffModal
        open={showStuffModal}
        onClose={() => setShowStuffModal(false)}
        playerId={student.id}
        playerName={student.name}
        playerEmoji={student.emoji}
      />
    </nav>
  )
}
