'use client'

import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import * as Popover from '@radix-ui/react-popover'
import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'
import { EnrollChildModal } from '@/components/classroom/EnrollChildModal'
import { FamilyCodeDisplay } from '@/components/family'
import { PlayerStuffModal } from '@/components/my-stuff/PlayerStuffModal'
import { Z_INDEX } from '@/constants/zIndex'
import { useTheme } from '@/contexts/ThemeContext'
import { breaksEnabled, countedTries, nextBreakAfter } from '@/db/schema/session-plan-helpers'
import type {
  GameBreakSettings,
  SessionPart,
  SessionPlan,
  SlotResult,
} from '@/db/schema/session-plans'
import { useActiveSessionPlan } from '@/hooks/useSessionPlan'
import { type StudentActionData, useStudentActions } from '@/hooks/useStudentActions'
import { useStudentStakeholders } from '@/hooks/useStudentStakeholders'
import { getGame } from '@/lib/arcade/game-registry'
import { partPresentationLabelOf } from '@/lib/curriculum/parts/presentations'
import { css } from '../../../styled-system/css'
import { NavBannerSlot } from './BannerSlots'
import { RelationshipSummary } from './RelationshipBadge'
import { RelationshipCard } from './RelationshipCard'
import { SessionMoodIndicator } from './SessionMoodIndicator'
import {
  type RedoTarget,
  SessionProgressIndicator,
  type SessionProgressIndicatorProps,
} from './SessionProgressIndicator'
import { OutboxPill } from './session/OutboxPill'
import { usePillInRow } from './session/usePillInRow'
import { ACTION_DEFINITIONS } from './studentActions'

/**
 * Timing data for the current problem attempt
 */
export interface TimingData {
  /** When the current attempt started */
  startTime: number
  /** Accumulated pause time in ms */
  accumulatedPauseMs: number
  /** Session results so far (for calculating averages) */
  results: SlotResult[]
  /** Session parts (to map result partNumber to part type) */
  parts: SessionPart[]
}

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
  /** All results so far */
  results: SlotResult[]
  /**
   * The report's progress (`position.progress`): items done and planned
   * across the session. Undefined until the report has loaded; the counts
   * that read it are not shown before then.
   */
  progress?: { done: number; total: number }
  /**
   * Items planned after the current part (the report's later parts), so the
   * items left before the next break are `total - done - laterPartItems`.
   */
  laterPartItems?: number
  /**
   * The progress dots' props: the plan's parts and tries and the cursor (one
   * dot per item of each part's kind, practice-kinds K5b).
   */
  dots: Pick<
    SessionProgressIndicatorProps,
    'parts' | 'results' | 'currentPartIndex' | 'currentSlotIndex'
  >
  /** Session health info */
  sessionHealth?: {
    overall: 'good' | 'warning' | 'struggling'
    accuracy: number
  }
  /** Timing data for current problem (optional) */
  timing?: TimingData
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
  /** Full session plan for retry status display */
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

interface PracticeSubNavProps {
  /** Student info for the nav */
  student: {
    id: string
    name: string
    emoji: string
    color: string
    /** Optional: needed for action menu (archive/unarchive) */
    isArchived?: boolean
  }
  /** Current page context (shown as subtle label) */
  pageContext?: 'dashboard' | 'configure' | 'session' | 'summary' | 'resume'
  /** Session HUD data (shown when in active session) */
  sessionHud?: SessionHudData
  /** Game break HUD data (shown when on game break - takes priority over sessionHud) */
  gameBreakHud?: GameBreakHudData
  /** Math-sentence skills to display in the focus banner during active sessions */
  focusSkills?: string[]
  /** Optional callback when observe session is clicked */
  onObserveSession?: (sessionId: string) => void
  /**
   * `sticky` (the default): in the page's flow, stuck under the app nav as
   * the page scrolls. `column`: the first row of a fixed column the page
   * places under the app nav (the session page, Gitea #51), so it neither
   * sticks nor shrinks; the row below it starts where it ends
   */
  placement?: 'sticky' | 'column'
}

// Minimum samples needed for statistical display
const MIN_SAMPLES_FOR_STATS = 3

/**
 * Calculate mean and standard deviation of response times
 */
function calculateStats(times: number[]): {
  mean: number
  stdDev: number
  count: number
} {
  if (times.length === 0) {
    return { mean: 0, stdDev: 0, count: 0 }
  }

  const count = times.length
  const mean = times.reduce((sum, t) => sum + t, 0) / count

  if (count < 2) {
    return { mean, stdDev: 0, count }
  }

  const squaredDiffs = times.map((t) => (t - mean) ** 2)
  const variance = squaredDiffs.reduce((sum, d) => sum + d, 0) / (count - 1)
  const stdDev = Math.sqrt(variance)

  return { mean, stdDev, count }
}

/**
 * Game Break Countdown Badge
 * Shows remaining problems until game break with color-coded excitement levels
 */
interface GameBreakCountdownBadgeProps {
  /** Number of problems remaining before the game break */
  problemsRemaining: number
  /** Dark mode */
  isDark: boolean
  /** Optional: specific game icon to show instead of generic 🎮 */
  gameIcon?: string
}

function GameBreakCountdownBadge({
  problemsRemaining,
  isDark,
  gameIcon,
}: GameBreakCountdownBadgeProps) {
  // Determine color/style based on how close we are
  // 1 = celebration, 2-3 = excited, 4+ = informational
  const isAlmostThere = problemsRemaining === 1
  const isExcited = problemsRemaining >= 2 && problemsRemaining <= 3
  const isInformational = problemsRemaining >= 4

  // Use specific game icon if provided, otherwise default to 🎮
  const displayIcon = gameIcon || '🎮'

  // Colors based on excitement level
  const backgroundColor = isAlmostThere
    ? isDark
      ? 'rgba(34, 197, 94, 0.25)'
      : 'rgba(34, 197, 94, 0.15)'
    : isExcited
      ? isDark
        ? 'rgba(234, 179, 8, 0.25)'
        : 'rgba(234, 179, 8, 0.15)'
      : isDark
        ? 'rgba(156, 163, 175, 0.2)'
        : 'rgba(156, 163, 175, 0.15)'

  const textColor = isAlmostThere
    ? isDark
      ? '#86efac'
      : '#16a34a'
    : isExcited
      ? isDark
        ? '#fde047'
        : '#ca8a04'
      : isDark
        ? '#9ca3af'
        : '#6b7280'

  const borderColor = isAlmostThere
    ? isDark
      ? 'rgba(34, 197, 94, 0.4)'
      : 'rgba(34, 197, 94, 0.3)'
    : isExcited
      ? isDark
        ? 'rgba(234, 179, 8, 0.4)'
        : 'rgba(234, 179, 8, 0.3)'
      : isDark
        ? 'rgba(156, 163, 175, 0.3)'
        : 'rgba(156, 163, 175, 0.25)'

  // Text content
  const text = isAlmostThere ? 'Next one!' : `${problemsRemaining} until`

  return (
    <div
      data-element="game-break-countdown"
      data-remaining={problemsRemaining}
      className={css({
        display: 'flex',
        alignItems: 'center',
        gap: '0.25rem',
        padding: '0.25rem 0.5rem',
        borderRadius: '6px',
        border: '1px solid',
        flexShrink: 0,
        fontSize: '0.75rem',
        fontWeight: '500',
        transition: 'all 0.3s ease',
        // Pulse animation for "almost there" state
        animation: isAlmostThere ? 'badgePulse 1.5s ease-in-out infinite' : undefined,
      })}
      style={{
        backgroundColor,
        color: textColor,
        borderColor,
      }}
      title={`${problemsRemaining} problem${problemsRemaining === 1 ? '' : 's'} until game break`}
    >
      <span>{text}</span>
      <span className={css({ fontSize: '0.875rem' })}>{displayIcon}</span>
      {/* Add keyframe animation via style tag */}
      {isAlmostThere && (
        <style
          dangerouslySetInnerHTML={{
            __html: `
              @keyframes badgePulse {
                0%, 100% { transform: scale(1); }
                50% { transform: scale(1.05); }
              }
            `,
          }}
        />
      )}
    </div>
  )
}

/**
 * Practice Sub-Navigation Bar
 *
 * A sticky sub-navigation bar that appears below the main nav on all
 * student-scoped practice pages. Features:
 * - Student avatar link + name popover with context links
 * - Session HUD controls when in an active session
 * - Consistent visual identity across all practice pages
 */
export function PracticeSubNav({
  student,
  pageContext,
  sessionHud,
  gameBreakHud,
  focusSkills,
  onObserveSession,
  placement = 'sticky',
}: PracticeSubNavProps) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'

  const isOnDashboard = pageContext === 'dashboard'
  const isInActiveSession = !!sessionHud
  const isOnGameBreak = !!gameBreakHud
  const showFocusBanner = !!focusSkills && focusSkills.length > 0 && !!sessionHud && !isOnGameBreak

  // Mini "My Stuff" modal — summoned from the student-context popover. State
  // lives here (outside the popover) so the modal survives the popover closing.
  const [showStuffModal, setShowStuffModal] = useState(false)
  // The save pill sits by the time pill when the row has room, else on its
  // own row just under it (A25 (22))
  const hudRef = useRef<HTMLDivElement | null>(null)
  const pillRef = useRef<HTMLDivElement | null>(null)
  const outbox = sessionHud?.outbox && sessionHud.onSendNow ? sessionHud.outbox : null
  const pillInRow = usePillInRow(hudRef, pillRef, (outbox?.count ?? 0) > 0)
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

  // Stakeholder data for relationship popover
  const { data: stakeholdersData } = useStudentStakeholders(student.id)
  const viewerRelationship = stakeholdersData?.viewerRelationship ?? null
  const stakeholders = stakeholdersData?.stakeholders ?? null
  const hasOtherStakeholders =
    (stakeholders?.parents.filter((p) => !p.isMe).length ?? 0) > 0 ||
    (stakeholders?.enrolledClassrooms.length ?? 0) > 0

  // Check for active session (for "Watch Session" action when not our own session)
  const { data: activeSession } = useActiveSessionPlan(student.id)
  const hasActiveSession = !!activeSession && !isInActiveSession

  // Build StudentActionData for the action menu
  const studentActionData: StudentActionData = useMemo(() => {
    const relationship = viewerRelationship
      ? {
          isMyChild: viewerRelationship.type === 'parent',
          isEnrolled: viewerRelationship.type === 'teacher',
          isPresent: viewerRelationship.type === 'observer',
          enrollmentStatus: null,
        }
      : undefined

    return {
      id: student.id,
      name: student.name,
      isArchived: student.isArchived,
      relationship,
      activity: hasActiveSession
        ? {
            status: 'practicing',
            sessionId: activeSession?.id,
          }
        : undefined,
    }
  }, [
    student.id,
    student.name,
    student.isArchived,
    viewerRelationship,
    hasActiveSession,
    activeSession?.id,
  ])

  // Use student actions hook for menu logic
  const { actions, handlers, modals, classrooms } = useStudentActions(studentActionData, {
    onObserveSession,
  })

  // Check if we have any actions to show
  const hasAnyAction =
    actions.startPractice ||
    actions.watchSession ||
    actions.enterClassroom ||
    actions.leaveClassroom ||
    actions.enrollInClassroom ||
    actions.shareAccess ||
    actions.archive ||
    actions.unarchive

  // Live-updating current problem timer
  const [currentElapsedMs, setCurrentElapsedMs] = useState(0)

  // Update current timer every 100ms when timing data is available
  useEffect(() => {
    if (!sessionHud?.timing || sessionHud.isPaused) {
      return
    }

    const { startTime, accumulatedPauseMs } = sessionHud.timing
    const updateTimer = () => {
      const elapsed = Date.now() - startTime - accumulatedPauseMs
      setCurrentElapsedMs(Math.max(0, elapsed))
    }

    updateTimer()
    const interval = setInterval(updateTimer, 100)
    return () => clearInterval(interval)
  }, [sessionHud?.timing?.startTime, sessionHud?.timing?.accumulatedPauseMs, sessionHud?.isPaused])

  // Live-updating game break timer
  const [gameBreakElapsedMs, setGameBreakElapsedMs] = useState(0)

  useEffect(() => {
    if (!gameBreakHud) {
      setGameBreakElapsedMs(0)
      return
    }

    const updateTimer = () => {
      const elapsed = Date.now() - gameBreakHud.startTime
      setGameBreakElapsedMs(elapsed)
    }

    updateTimer()
    const interval = setInterval(updateTimer, 100)
    return () => clearInterval(interval)
  }, [gameBreakHud?.startTime, gameBreakHud])

  // Calculate game break display values
  const gameBreakRemainingMs = gameBreakHud
    ? Math.max(0, gameBreakHud.maxDurationMs - gameBreakElapsedMs)
    : 0
  const gameBreakPercentRemaining = gameBreakHud
    ? (gameBreakRemainingMs / gameBreakHud.maxDurationMs) * 100
    : 0
  const gameBreakMinutes = Math.floor(gameBreakRemainingMs / 60000)
  const gameBreakSeconds = Math.floor((gameBreakRemainingMs % 60000) / 1000)

  // Calculate timing stats from results - filtered by current part type
  const timingStats = sessionHud?.timing
    ? (() => {
        const { results, parts } = sessionHud.timing
        // The current part's presentation, through its kind (the HUD's own
        // `type` when the part is not in the timing parts)
        const presentationOfPart = (partNumber: number): string | undefined => {
          const part = parts.find((p) => p.partNumber === partNumber)
          return part ? partPresentationLabelOf(part).id : undefined
        }
        const currentPartType =
          presentationOfPart(sessionHud.currentPart.partNumber) ?? sessionHud.currentPart.type

        // Map each result to its part's presentation and keep the current one's only
        const timesForCurrentType = results
          .filter((r) => presentationOfPart(r.partNumber) === currentPartType)
          .map((r) => r.responseTimeMs)

        const stats = calculateStats(timesForCurrentType)
        const hasEnoughData = stats.count >= MIN_SAMPLES_FOR_STATS
        const threshold = hasEnoughData
          ? Math.max(30_000, Math.min(stats.mean + 2 * stats.stdDev, 5 * 60 * 1000))
          : 60_000
        return {
          ...stats,
          hasEnoughData,
          threshold,
          partType: currentPartType,
        }
      })()
    : null

  // Extract recent correctness results for mood indicator (last N)
  const recentResults = useMemo(() => {
    if (!sessionHud?.results) return []
    return countedTries(sessionHud.results)
      .slice(-10)
      .map((r) => r.isCorrect)
  }, [sessionHud?.results])

  // Game break indicator calculations
  const gameBreakInfo = useMemo(() => {
    if (!sessionHud?.plan) return null

    const gameBreakSettings = sessionHud.plan.gameBreakSettings as GameBreakSettings | null
    // No game left: breaks off, the last part, or no later part marked for
    // one (practice-kinds A28.4)
    const next = nextBreakAfter(
      { gameBreakSettings, parts: sessionHud.parts },
      sessionHud.currentPartIndex
    )
    if (next === null) return null

    // Problems left until the game break: the report's items left less those
    // of the parts after the game (no badge until it loads)
    const { progress, laterPartItems } = sessionHud
    const problemsUntilBreak =
      progress && laterPartItems !== undefined ? progress.total - progress.done - laterPartItems : 0

    // Get the specific game icon if a game is selected (not random, not null)
    let gameIcon: string | undefined
    const selectedGame = gameBreakSettings?.selectedGame
    if (selectedGame && selectedGame !== 'random') {
      const game = getGame(selectedGame)
      gameIcon = game?.manifest.icon
    }

    return {
      enabled: true,
      problemsUntilBreak,
      gameIcon,
    }
  }, [
    sessionHud?.plan,
    sessionHud?.currentPartIndex,
    sessionHud?.progress,
    sessionHud?.laterPartItems,
    sessionHud?.parts,
  ])

  return (
    <nav
      data-component="practice-sub-nav"
      data-context={pageContext}
      data-placement={placement}
      className={css({
        // Sticky: stick below the main nav when scrolling. Column: a row of
        // the session page's fixed column, positioned only for its z-index
        position: placement === 'column' ? 'relative' : 'sticky',
        top: placement === 'column' ? undefined : 'var(--app-nav-height)',
        flexShrink: placement === 'column' ? 0 : undefined,
        zIndex: 90,
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: isDark ? 'gray.900' : 'gray.100',
        borderBottom: '1px solid',
        borderColor: isDark ? 'gray.800' : 'gray.200',
        boxShadow: 'sm',
        maxWidth: '100vw',
      })}
    >
      {/* Main row */}
      <div
        data-element="sub-nav-main-row"
        className={css({
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: { base: '0.5rem', md: '1rem' },
          padding: { base: '0.5rem 0.75rem', md: '0.75rem 1.5rem' },
          overflow: 'hidden',
        })}
      >
        {/* Left: Student identity with clear visual zones */}
        <div
          data-element="student-nav-link"
          className={css({
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            borderRadius: '8px',
            padding: '0.375rem',
            marginLeft: '-0.375rem',
            transition: 'all 0.15s ease',
            backgroundColor: isOnDashboard ? (isDark ? 'gray.800' : 'white') : 'transparent',
            _hover: {
              backgroundColor: isDark ? 'gray.800' : 'white',
            },
          })}
        >
          {/* Zone 1: Avatar - links to dashboard */}
          <Link
            href={`/practice/${student.id}/dashboard`}
            className={css({
              display: 'flex',
              textDecoration: 'none',
              flexShrink: 0,
              borderRadius: '50%',
              transition: 'transform 0.15s ease, box-shadow 0.15s ease',
              _hover: {
                transform: 'scale(1.05)',
                boxShadow: '0 2px 8px rgba(0, 0, 0, 0.15)',
              },
            })}
            aria-label={`${student.name}'s dashboard`}
          >
            <div
              data-element="student-avatar"
              className={css({
                width: '36px',
                height: '36px',
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '1.25rem',
              })}
              style={{ backgroundColor: student.color }}
            >
              {student.emoji}
            </div>
          </Link>

          {/* Zone 2: Name + relationship info - hidden on mobile during session */}
          <div
            className={css({
              display: sessionHud ? { base: 'none', sm: 'flex' } : 'flex',
              flexDirection: 'column',
              gap: '0',
              minWidth: 0,
              flex: 1,
            })}
          >
            <Popover.Root>
              <Popover.Trigger asChild>
                <button
                  type="button"
                  className={css({
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: '2px',
                    textAlign: 'left',
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    cursor: 'pointer',
                    minWidth: 0,
                    // A phone held sideways (Gitea #54): a long name ends in
                    // an ellipsis at the width of "Back to dashboard", so the
                    // progress marks keep their room
                    '@media (orientation: landscape) and (max-height: 500px)': {
                      maxWidth: '8.5rem',
                    },
                  })}
                  aria-label={`Open ${student.name} menu`}
                >
                  <span
                    className={css({
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      fontSize: '0.9375rem',
                      fontWeight: '600',
                      color: isDark ? 'gray.100' : 'gray.800',
                      lineHeight: '1.2',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      '@media (orientation: landscape) and (max-height: 500px)': {
                        display: 'block',
                        maxWidth: '100%',
                      },
                    })}
                  >
                    {student.name}
                    <span
                      className={css({
                        fontSize: '0.75rem',
                        opacity: 0.6,
                      })}
                      aria-hidden="true"
                    >
                      ▾
                    </span>
                  </span>

                  {!sessionHud && viewerRelationship && viewerRelationship.type !== 'none' ? (
                    <RelationshipSummary
                      type={viewerRelationship.type}
                      classroomName={viewerRelationship.classroomName}
                      otherStakeholders={
                        hasOtherStakeholders
                          ? {
                              parents: stakeholders?.parents.filter((p) => !p.isMe).length ?? 0,
                              teachers: stakeholders?.enrolledClassrooms.length ?? 0,
                            }
                          : undefined
                      }
                      className={css({
                        fontSize: '0.6875rem !important',
                        opacity: 0.75,
                      })}
                    />
                  ) : (
                    <span
                      className={css({
                        fontSize: '0.6875rem',
                        color: isDark ? 'gray.500' : 'gray.500',
                        textTransform: 'uppercase',
                        letterSpacing: '0.05em',
                      })}
                    >
                      {isOnDashboard ? 'Dashboard' : 'Back to dashboard'}
                    </span>
                  )}
                </button>
              </Popover.Trigger>

              <Popover.Portal>
                <Popover.Content
                  data-component="student-context-popover"
                  side="bottom"
                  align="start"
                  sideOffset={8}
                  className={css({
                    width: '260px',
                    maxWidth: 'calc(100vw - 24px)',
                    padding: '12px',
                    borderRadius: '12px',
                    backgroundColor: isDark ? 'gray.800' : 'white',
                    border: '1px solid',
                    borderColor: isDark ? 'gray.700' : 'gray.200',
                    boxShadow: 'lg',
                    zIndex: Z_INDEX.POPOVER,
                    animation: 'fadeIn 0.15s ease',
                    // A phone held sideways (Gitea #54): taller than the
                    // screen under the bar, so it scrolls in the room it has
                    '@media (orientation: landscape) and (max-height: 500px)': {
                      maxHeight: 'var(--radix-popover-content-available-height)',
                      overflowY: 'auto',
                    },
                  })}
                >
                  <div
                    className={css({
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.75rem',
                      marginBottom: '0.75rem',
                    })}
                  >
                    <div
                      className={css({
                        width: '34px',
                        height: '34px',
                        borderRadius: '50%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '1.1rem',
                        flexShrink: 0,
                      })}
                      style={{ backgroundColor: student.color }}
                    >
                      {student.emoji}
                    </div>
                    <div className={css({ minWidth: 0 })}>
                      <div
                        className={css({
                          fontSize: '0.95rem',
                          fontWeight: '600',
                          color: isDark ? 'gray.100' : 'gray.800',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        })}
                      >
                        {student.name}
                      </div>
                      <div
                        className={css({
                          fontSize: '0.75rem',
                          color: isDark ? 'gray.400' : 'gray.500',
                        })}
                      >
                        Player context
                      </div>
                    </div>
                  </div>

                  <div
                    className={css({ display: 'flex', flexDirection: 'column', gap: '0.35rem' })}
                  >
                    <Link
                      href={`/practice/${student.id}/dashboard`}
                      className={css({
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem',
                        padding: '0.45rem 0.6rem',
                        borderRadius: '8px',
                        textDecoration: 'none',
                        fontSize: '0.85rem',
                        color: isDark ? 'gray.200' : 'gray.700',
                        _hover: {
                          backgroundColor: isDark ? 'gray.700' : 'gray.100',
                        },
                      })}
                    >
                      <span>📊</span>
                      <span>Practice dashboard</span>
                    </Link>
                    <Link
                      href={`/practice/${student.id}/dashboard?tab=skills`}
                      className={css({
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem',
                        padding: '0.45rem 0.6rem',
                        borderRadius: '8px',
                        textDecoration: 'none',
                        fontSize: '0.85rem',
                        color: isDark ? 'gray.200' : 'gray.700',
                        _hover: {
                          backgroundColor: isDark ? 'gray.700' : 'gray.100',
                        },
                      })}
                    >
                      <span>🧭</span>
                      <span>Skills overview</span>
                    </Link>
                    <Link
                      href={`/practice/${student.id}/dashboard?tab=notes`}
                      className={css({
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem',
                        padding: '0.45rem 0.6rem',
                        borderRadius: '8px',
                        textDecoration: 'none',
                        fontSize: '0.85rem',
                        color: isDark ? 'gray.200' : 'gray.700',
                        _hover: {
                          backgroundColor: isDark ? 'gray.700' : 'gray.100',
                        },
                      })}
                    >
                      <span>📝</span>
                      <span>Notes</span>
                    </Link>
                    <Link
                      href={`/players/${student.id}/settings`}
                      className={css({
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem',
                        padding: '0.45rem 0.6rem',
                        borderRadius: '8px',
                        textDecoration: 'none',
                        fontSize: '0.85rem',
                        color: isDark ? 'gray.200' : 'gray.700',
                        _hover: {
                          backgroundColor: isDark ? 'gray.700' : 'gray.100',
                        },
                      })}
                    >
                      <span>⚙️</span>
                      <span>Player settings</span>
                    </Link>
                    <Popover.Close asChild>
                      <button
                        type="button"
                        data-action="open-player-stuff"
                        onClick={() => setShowStuffModal(true)}
                        className={css({
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.5rem',
                          width: '100%',
                          padding: '0.45rem 0.6rem',
                          borderRadius: '8px',
                          border: 'none',
                          background: 'none',
                          textAlign: 'left',
                          cursor: 'pointer',
                          fontSize: '0.85rem',
                          fontFamily: 'inherit',
                          color: isDark ? 'gray.200' : 'gray.700',
                          _hover: {
                            backgroundColor: isDark ? 'gray.700' : 'gray.100',
                          },
                        })}
                      >
                        <span>⭐</span>
                        <span>My Stuff</span>
                      </button>
                    </Popover.Close>
                  </div>

                  {viewerRelationship && viewerRelationship.type !== 'none' && (
                    <div className={css({ marginTop: '0.75rem' })}>
                      <RelationshipCard playerId={student.id} compact />
                    </div>
                  )}

                  <Popover.Arrow
                    className={css({
                      fill: isDark ? 'gray.800' : 'white',
                    })}
                  />
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          </div>

          {/* Zone 3: Actions menu button - separate, clearly clickable */}
          {!isInActiveSession && hasAnyAction && (
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  data-element="student-actions-trigger"
                  className={css({
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: '28px',
                    height: '28px',
                    borderRadius: '6px',
                    border: '1px solid',
                    borderColor: isDark ? 'gray.700' : 'gray.300',
                    backgroundColor: isDark ? 'gray.800' : 'white',
                    color: isDark ? 'gray.400' : 'gray.500',
                    fontSize: '1rem',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                    flexShrink: 0,
                    _hover: {
                      backgroundColor: isDark ? 'gray.700' : 'gray.100',
                      borderColor: isDark ? 'gray.600' : 'gray.400',
                      color: isDark ? 'gray.200' : 'gray.700',
                    },
                    _focus: {
                      outline: '2px solid',
                      outlineColor: isDark ? 'blue.500' : 'blue.400',
                      outlineOffset: '2px',
                    },
                  })}
                  aria-label="Student actions"
                >
                  ⋮
                </button>
              </DropdownMenu.Trigger>

              {/* Action menu dropdown */}
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  data-component="student-action-menu"
                  className={css({
                    minWidth: '200px',
                    backgroundColor: isDark ? 'gray.800' : 'white',
                    borderRadius: '8px',
                    border: '1px solid',
                    borderColor: isDark ? 'gray.700' : 'gray.200',
                    padding: '4px',
                    boxShadow: 'lg',
                    zIndex: Z_INDEX.DROPDOWN,
                    animation: 'fadeIn 0.15s ease',
                  })}
                  sideOffset={8}
                  align="end"
                >
                  {/* Go to Dashboard - when not on dashboard */}
                  {!isOnDashboard && (
                    <DropdownMenu.Item
                      className={menuItemStyles(isDark)}
                      onSelect={() => {
                        window.location.href = `/practice/${student.id}/dashboard`
                      }}
                    >
                      <span>📊</span>
                      <span>Go to Dashboard</span>
                    </DropdownMenu.Item>
                  )}

                  {/* Practice actions */}
                  {actions.startPractice && (
                    <DropdownMenu.Item
                      className={menuItemStyles(isDark)}
                      onSelect={handlers.startPractice}
                    >
                      <span>{ACTION_DEFINITIONS.startPractice.icon}</span>
                      <span>{ACTION_DEFINITIONS.startPractice.label}</span>
                    </DropdownMenu.Item>
                  )}

                  {actions.watchSession && (
                    <DropdownMenu.Item
                      className={menuItemStyles(isDark)}
                      onSelect={handlers.watchSession}
                    >
                      <span>{ACTION_DEFINITIONS.watchSession.icon}</span>
                      <span>{ACTION_DEFINITIONS.watchSession.label}</span>
                    </DropdownMenu.Item>
                  )}

                  {/* Classroom section */}
                  {(classrooms.enrolled.length > 0 || classrooms.current) && (
                    <>
                      <DropdownMenu.Separator className={separatorStyles(isDark)} />

                      {/* If in a classroom, show presence + leave */}
                      {classrooms.current && (
                        <DropdownMenu.Item
                          className={menuItemStyles(isDark)}
                          onSelect={handlers.leaveClassroom}
                          data-action="leave-classroom"
                        >
                          <span
                            className={css({
                              width: '8px',
                              height: '8px',
                              borderRadius: '50%',
                              backgroundColor: 'green.500',
                            })}
                          />
                          <span>In {classrooms.current.classroom.name} — Leave</span>
                        </DropdownMenu.Item>
                      )}

                      {/* If not in classroom and has exactly 1 enrollment: direct action */}
                      {!classrooms.current && classrooms.enrolled.length === 1 && (
                        <DropdownMenu.Item
                          className={menuItemStyles(isDark)}
                          onSelect={handlers.enterClassroom}
                          data-action="enter-classroom"
                        >
                          <span>🏫</span>
                          <span>Enter {classrooms.enrolled[0].name}</span>
                        </DropdownMenu.Item>
                      )}

                      {/* If not in classroom and has multiple enrollments: use submenu */}
                      {!classrooms.current && classrooms.enrolled.length > 1 && (
                        <DropdownMenu.Sub>
                          <DropdownMenu.SubTrigger className={subTriggerStyles(isDark)}>
                            <span>🏫</span>
                            <span>Enter Classroom</span>
                            <span className={css({ marginLeft: 'auto' })}>→</span>
                          </DropdownMenu.SubTrigger>
                          <DropdownMenu.Portal>
                            <DropdownMenu.SubContent
                              className={css({
                                minWidth: '160px',
                                backgroundColor: isDark ? 'gray.800' : 'white',
                                borderRadius: '8px',
                                border: '1px solid',
                                borderColor: isDark ? 'gray.700' : 'gray.200',
                                padding: '4px',
                                boxShadow: 'lg',
                                zIndex: Z_INDEX.DROPDOWN + 1,
                              })}
                              sideOffset={4}
                            >
                              {classrooms.enrolled.map((c) => (
                                <DropdownMenu.Item
                                  key={c.id}
                                  className={menuItemStyles(isDark)}
                                  onSelect={() => handlers.enterSpecificClassroom(c.id)}
                                  data-action="enter-specific-classroom"
                                >
                                  {c.name}
                                </DropdownMenu.Item>
                              ))}
                            </DropdownMenu.SubContent>
                          </DropdownMenu.Portal>
                        </DropdownMenu.Sub>
                      )}

                      {/* Enroll option */}
                      <DropdownMenu.Item
                        className={menuItemStyles(isDark)}
                        onSelect={handlers.openEnrollModal}
                        data-action="enroll-in-classroom"
                      >
                        <span>➕</span>
                        <span>Enroll in Classroom</span>
                      </DropdownMenu.Item>
                    </>
                  )}

                  {/* Show enroll option even if no enrollments yet */}
                  {classrooms.enrolled.length === 0 &&
                    !classrooms.current &&
                    actions.enrollInClassroom && (
                      <DropdownMenu.Item
                        className={menuItemStyles(isDark)}
                        onSelect={handlers.openEnrollModal}
                        data-action="enroll-in-classroom"
                      >
                        <span>{ACTION_DEFINITIONS.enrollInClassroom.icon}</span>
                        <span>{ACTION_DEFINITIONS.enrollInClassroom.label}</span>
                      </DropdownMenu.Item>
                    )}

                  <DropdownMenu.Separator className={separatorStyles(isDark)} />

                  {/* Management actions */}
                  {actions.archive && (
                    <DropdownMenu.Item
                      className={menuItemStyles(isDark)}
                      onSelect={handlers.toggleArchive}
                    >
                      <span>{ACTION_DEFINITIONS.archive.icon}</span>
                      <span>{ACTION_DEFINITIONS.archive.label}</span>
                    </DropdownMenu.Item>
                  )}

                  {actions.unarchive && (
                    <DropdownMenu.Item
                      className={menuItemStyles(isDark)}
                      onSelect={handlers.toggleArchive}
                    >
                      <span>{ACTION_DEFINITIONS.unarchive.icon}</span>
                      <span>{ACTION_DEFINITIONS.unarchive.label}</span>
                    </DropdownMenu.Item>
                  )}

                  {actions.shareAccess && (
                    <DropdownMenu.Item
                      className={menuItemStyles(isDark)}
                      onSelect={handlers.openShareAccess}
                    >
                      <span>{ACTION_DEFINITIONS.shareAccess.icon}</span>
                      <span>{ACTION_DEFINITIONS.shareAccess.label}</span>
                    </DropdownMenu.Item>
                  )}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          )}
        </div>

        {/* Game Break HUD - shown when student is on a game break */}
        {isOnGameBreak && gameBreakHud && (
          <div
            data-section="game-break-hud"
            className={css({
              position: 'relative',
              flex: 1,
              minWidth: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: { base: '0.5rem', md: '1rem' },
              overflow: 'hidden',
            })}
          >
            {/* Progress bar that shrinks as time runs out */}
            <div
              data-element="game-break-progress-bar"
              className={css({
                position: 'absolute',
                bottom: '-0.5rem',
                left: 0,
                right: 0,
                height: '3px',
                backgroundColor: isDark ? 'gray.800' : 'gray.300',
                borderRadius: '2px',
                overflow: 'hidden',
              })}
            >
              <div
                className={css({
                  height: '100%',
                  transition: 'width 0.5s linear, background-color 0.3s ease',
                  borderRadius: '2px',
                })}
                style={{
                  width: `${gameBreakPercentRemaining}%`,
                  backgroundColor:
                    gameBreakPercentRemaining > 50
                      ? '#22c55e' // green
                      : gameBreakPercentRemaining > 20
                        ? '#eab308' // yellow
                        : '#ef4444', // red
                }}
              />
            </div>

            {/* Game break label with emoji */}
            <div
              className={css({
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                flexShrink: 0,
              })}
            >
              <span className={css({ fontSize: '1.25rem' })}>{gameBreakHud.gameIcon || '🎮'}</span>
              <span
                className={css({
                  fontWeight: '600',
                  fontSize: { base: '0.75rem', sm: '0.875rem' },
                  color: isDark ? 'gray.200' : 'gray.700',
                  display: { base: 'none', sm: 'inline' },
                })}
              >
                {gameBreakHud.gameName || 'Game Break'}
              </span>
            </div>

            {/* Timer display */}
            <div
              data-element="game-break-timer"
              className={css({
                display: 'flex',
                alignItems: 'center',
                gap: '0.375rem',
                padding: '0.25rem 0.5rem',
                borderRadius: '6px',
              })}
              style={{
                backgroundColor:
                  gameBreakPercentRemaining > 30
                    ? isDark
                      ? 'rgba(34, 197, 94, 0.2)'
                      : 'rgba(34, 197, 94, 0.1)'
                    : isDark
                      ? 'rgba(234, 179, 8, 0.2)'
                      : 'rgba(234, 179, 8, 0.1)',
              }}
            >
              <span className={css({ fontSize: '0.875rem' })}>⏱️</span>
              <span
                className={css({
                  fontFamily: 'var(--font-mono, monospace)',
                  fontWeight: '600',
                  fontSize: '0.875rem',
                })}
                style={{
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
                {gameBreakMinutes}:{gameBreakSeconds.toString().padStart(2, '0')}
              </span>
            </div>

            {/* Back to Practice button */}
            <button
              type="button"
              data-action="skip-game-break"
              onClick={gameBreakHud.onSkip}
              className={css({
                padding: '0.375rem 0.75rem',
                fontSize: '0.75rem',
                fontWeight: '600',
                color: isDark ? 'gray.300' : 'gray.600',
                backgroundColor: isDark ? 'gray.700' : 'gray.200',
                border: 'none',
                borderRadius: '6px',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
                flexShrink: 0,
                _hover: {
                  backgroundColor: isDark ? 'gray.600' : 'gray.300',
                },
              })}
            >
              Back to Practice →
            </button>
          </div>
        )}

        {/* Session HUD - takes full remaining width when in active session */}
        {sessionHud && !isOnGameBreak && (
          <div
            ref={hudRef}
            data-section="session-hud"
            className={css({
              flex: 1,
              minWidth: 0, // Allow shrinking below content size
              display: 'flex',
              alignItems: 'center',
              gap: { base: '0.375rem', md: '0.75rem' },
              overflow: 'hidden',
            })}
          >
            {/* Browse mode toggle - prominent standalone button */}
            <button
              type="button"
              data-action="toggle-browse"
              data-active={sessionHud.isBrowseMode || undefined}
              onClick={sessionHud.onToggleBrowse}
              className={css({
                display: 'flex',
                alignItems: 'center',
                gap: '0.375rem',
                padding: '0.375rem 0.625rem',
                fontSize: '0.75rem',
                fontWeight: '500',
                borderRadius: '6px',
                border: '1px solid',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
                flexShrink: 0,
                // Active (browse mode on) styling
                ...(sessionHud.isBrowseMode
                  ? {
                      color: isDark ? 'blue.200' : 'blue.700',
                      backgroundColor: isDark ? 'blue.900/60' : 'blue.100',
                      borderColor: isDark ? 'blue.700' : 'blue.300',
                    }
                  : {
                      color: isDark ? 'gray.300' : 'gray.600',
                      backgroundColor: isDark ? 'gray.800' : 'gray.50',
                      borderColor: isDark ? 'gray.700' : 'gray.300',
                    }),
                _hover: sessionHud.isBrowseMode
                  ? {
                      backgroundColor: isDark ? 'blue.800/60' : 'blue.200',
                    }
                  : {
                      backgroundColor: isDark ? 'gray.700' : 'white',
                      borderColor: isDark ? 'gray.600' : 'gray.400',
                    },
              })}
              aria-pressed={sessionHud.isBrowseMode}
              aria-label={sessionHud.isBrowseMode ? 'Exit browse mode' : 'Enter browse mode'}
            >
              <span>🔍</span>
              <span className={css({ display: { base: 'none', sm: 'inline' } })}>
                {sessionHud.isBrowseMode ? 'Exit' : 'Browse'}
              </span>
            </button>

            {/* Session controls dropdown (pause/end) */}
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  data-element="session-controls"
                  className={css({
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.375rem',
                    padding: '0.375rem 0.5rem',
                    fontSize: '0.75rem',
                    fontWeight: '500',
                    color: isDark ? 'gray.300' : 'gray.600',
                    backgroundColor: isDark ? 'gray.800' : 'gray.50',
                    borderRadius: '6px',
                    border: '1px solid',
                    borderColor: isDark ? 'gray.700' : 'gray.300',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                    flexShrink: 0,
                    _hover: {
                      backgroundColor: isDark ? 'gray.700' : 'white',
                      borderColor: isDark ? 'gray.600' : 'gray.400',
                    },
                  })}
                  aria-label="Session controls"
                >
                  {/* Status indicator */}
                  <span>{sessionHud.isPaused ? '⏸' : '▶'}</span>
                  <span
                    className={css({
                      fontSize: '0.5rem',
                      color: isDark ? 'gray.500' : 'gray.400',
                    })}
                  >
                    ▼
                  </span>
                </button>
              </DropdownMenu.Trigger>

              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  className={css({
                    minWidth: '140px',
                    backgroundColor: isDark ? 'gray.800' : 'white',
                    borderRadius: '8px',
                    padding: '0.375rem',
                    boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                    border: '1px solid',
                    borderColor: isDark ? 'gray.700' : 'gray.200',
                    zIndex: 1000,
                  })}
                  sideOffset={5}
                >
                  {/* Play/Pause item */}
                  <DropdownMenu.Item
                    className={css({
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      padding: '0.5rem 0.75rem',
                      borderRadius: '4px',
                      fontSize: '0.875rem',
                      cursor: 'pointer',
                      outline: 'none',
                      color: isDark ? 'gray.100' : 'gray.900',
                      _hover: {
                        backgroundColor: isDark ? 'gray.700' : 'gray.100',
                      },
                      _focus: {
                        backgroundColor: isDark ? 'gray.700' : 'gray.100',
                      },
                    })}
                    onSelect={sessionHud.isPaused ? sessionHud.onResume : sessionHud.onPause}
                  >
                    <span>{sessionHud.isPaused ? '▶' : '⏸'}</span>
                    <span>{sessionHud.isPaused ? 'Resume' : 'Pause'}</span>
                  </DropdownMenu.Item>

                  <DropdownMenu.Separator
                    className={css({
                      height: '1px',
                      backgroundColor: isDark ? 'gray.700' : 'gray.200',
                      margin: '0.375rem 0',
                    })}
                  />

                  {/* End session item */}
                  <DropdownMenu.Item
                    className={css({
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      padding: '0.5rem 0.75rem',
                      borderRadius: '4px',
                      fontSize: '0.875rem',
                      cursor: sessionHud.isEndingSession ? 'wait' : 'pointer',
                      outline: 'none',
                      color: isDark ? 'red.400' : 'red.600',
                      opacity: sessionHud.isEndingSession ? 0.6 : 1,
                      _hover: {
                        backgroundColor: sessionHud.isEndingSession
                          ? 'transparent'
                          : isDark
                            ? 'red.900/50'
                            : 'red.50',
                      },
                      _focus: {
                        backgroundColor: sessionHud.isEndingSession
                          ? 'transparent'
                          : isDark
                            ? 'red.900/50'
                            : 'red.50',
                      },
                    })}
                    onSelect={(e) => {
                      if (sessionHud.isEndingSession) {
                        e.preventDefault() // Keep menu open while loading
                        return
                      }
                      // Prevent menu from closing - we want to show the loading state
                      e.preventDefault()
                      sessionHud.onEndEarly()
                    }}
                    disabled={sessionHud.isEndingSession}
                  >
                    <span>{sessionHud.isEndingSession ? '⏳' : '⏹'}</span>
                    <span>{sessionHud.isEndingSession ? 'Ending...' : 'End Session'}</span>
                  </DropdownMenu.Item>

                  {/* Observe session - for parents/teachers to open observation page */}
                  {(viewerRelationship?.type === 'parent' ||
                    viewerRelationship?.type === 'teacher') && (
                    <>
                      <DropdownMenu.Separator
                        className={css({
                          height: '1px',
                          backgroundColor: isDark ? 'gray.700' : 'gray.200',
                          margin: '0.375rem 0',
                        })}
                      />
                      <DropdownMenu.Item
                        className={css({
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.5rem',
                          padding: '0.5rem 0.75rem',
                          borderRadius: '4px',
                          fontSize: '0.875rem',
                          cursor: 'pointer',
                          outline: 'none',
                          color: isDark ? 'blue.400' : 'blue.600',
                          _hover: {
                            backgroundColor: isDark ? 'blue.900/50' : 'blue.50',
                          },
                          _focus: {
                            backgroundColor: isDark ? 'blue.900/50' : 'blue.50',
                          },
                        })}
                        onSelect={() => {
                          window.open(`/practice/${student.id}/observe`, '_blank')
                        }}
                      >
                        <span>👁️</span>
                        <span>Observe Session</span>
                      </DropdownMenu.Item>
                    </>
                  )}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>

            {/* Session Progress Indicator - discrete problem slots */}
            <div
              data-element="progress-indicator"
              className={css({
                flex: 1,
                minWidth: 0, // Allow shrinking
              })}
            >
              <SessionProgressIndicator
                {...sessionHud.dots}
                isBrowseMode={sessionHud.isBrowseMode}
                onNavigate={sessionHud.onBrowseNavigate}
                onRedoProblem={sessionHud.onRedoProblem}
                onCancelRedo={sessionHud.onCancelRedo}
                redoLinearIndex={sessionHud.redoLinearIndex}
                isDark={isDark}
                compact={true}
                // The plan's break setting, not "a game is still ahead": the
                // dots mark every game, the ones already played too
                gameBreakEnabled={sessionHud.plan ? breaksEnabled(sessionHud.plan) : false}
              />
            </div>

            {/* The save pill, by the time pill (image 4) */}
            {pillInRow && pill}

            {/* Session Mood Indicator - unified timing + health display (its
                "N left" is the report's progress, so it waits for the report) */}
            {timingStats && sessionHud.progress && (
              <SessionMoodIndicator
                currentElapsedMs={currentElapsedMs}
                meanMs={timingStats.mean}
                stdDevMs={timingStats.stdDev}
                thresholdMs={timingStats.threshold}
                hasEnoughData={timingStats.hasEnoughData}
                problemsRemaining={sessionHud.progress.total - sessionHud.progress.done}
                totalProblems={sessionHud.progress.total}
                recentResults={recentResults}
                accuracy={sessionHud.sessionHealth?.accuracy ?? 1}
                healthStatus={sessionHud.sessionHealth?.overall ?? 'good'}
                isPaused={sessionHud.isPaused}
                isDark={isDark}
              />
            )}

            {/* Game Break Countdown Badge - shows problems until next game break */}
            {gameBreakInfo && gameBreakInfo.problemsUntilBreak > 0 && (
              <GameBreakCountdownBadge
                problemsRemaining={gameBreakInfo.problemsUntilBreak}
                isDark={isDark}
                gameIcon={gameBreakInfo.gameIcon}
              />
            )}
          </div>
        )}

        {/* Nav Banner Slot - shown when not in session
          On dashboard/summary: receives projected banner when content banner scrolls out of view
          On other pages: shows compact banner directly */}
        {!sessionHud && (
          <NavBannerSlot
            className={css({
              flex: 1,
              display: 'flex',
              justifyContent: 'center',
            })}
          />
        )}
      </div>

      {/* The save pill's own row, when the student row has no room for it */}
      {!pillInRow && pill && !isOnGameBreak && (
        <div
          data-element="outbox-pill-row"
          className={css({
            display: 'flex',
            justifyContent: 'center',
            padding: '0 0.75rem 0.5rem',
          })}
        >
          {pill}
        </div>
      )}

      {/* Focus skill banner - shown during active sessions (not game breaks) */}
      {showFocusBanner && (
        <div
          data-element="focus-skill-banner"
          className={css({
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '1rem',
            padding: '0.375rem 0.75rem',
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

      {/* Sub-modals for actions */}
      <FamilyCodeDisplay
        playerId={student.id}
        playerName={student.name}
        isOpen={modals.shareAccess.isOpen}
        onClose={modals.shareAccess.close}
      />

      <EnrollChildModal
        isOpen={modals.enroll.isOpen}
        onClose={modals.enroll.close}
        playerId={student.id}
        playerName={student.name}
      />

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

// =============================================================================
// Helper style functions (shared with StudentActionMenu)
// =============================================================================

function menuItemStyles(isDark: boolean) {
  return css({
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '8px 12px',
    borderRadius: '4px',
    fontSize: '13px',
    cursor: 'pointer',
    outline: 'none',
    color: isDark ? 'gray.200' : 'gray.700',
    _hover: {
      backgroundColor: isDark ? 'gray.700' : 'gray.100',
    },
    _focus: {
      backgroundColor: isDark ? 'gray.700' : 'gray.100',
    },
  })
}

function separatorStyles(isDark: boolean) {
  return css({
    height: '1px',
    backgroundColor: isDark ? 'gray.700' : 'gray.200',
    margin: '4px 0',
  })
}

function subTriggerStyles(isDark: boolean) {
  return css({
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '8px 12px',
    borderRadius: '4px',
    fontSize: '13px',
    cursor: 'pointer',
    outline: 'none',
    color: isDark ? 'gray.200' : 'gray.700',
    _hover: {
      backgroundColor: isDark ? 'gray.700' : 'gray.100',
    },
    _focus: {
      backgroundColor: isDark ? 'gray.700' : 'gray.100',
    },
    // SubTrigger specific: highlight when open
    '&[data-state="open"]': {
      backgroundColor: isDark ? 'gray.700' : 'gray.100',
    },
  })
}

export default PracticeSubNav
