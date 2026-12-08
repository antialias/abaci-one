'use client'

import * as Dialog from '@radix-ui/react-dialog'
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useState } from 'react'
import { useTheme } from '@/contexts/ThemeContext'
import type {
  NextSessionFocus,
  PlayerSessionPreferencesConfig,
} from '@/db/schema/player-session-preferences'
import type { SessionPlan } from '@/db/schema/session-plans'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import type { PreferencesSave } from '@/hooks/usePlayerSessionPreferences'
import {
  usePlayerSessionPreferences,
  useSavePlayerSessionPreferences,
} from '@/hooks/usePlayerSessionPreferences'
import { sessionModeKeys } from '@/hooks/useSessionMode'
import {
  type SkillTutorialBroadcastState,
  useSkillTutorialBroadcast,
} from '@/hooks/useSkillTutorialBroadcast'
import type { SkillTutorialControlAction } from '@/lib/classroom/socket-events'
import type { OffersResponse } from '@/lib/curriculum/plan/offers'
import type { SessionMode } from '@/lib/curriculum/session-mode'
import type { ProblemResultWithContext } from '@/lib/curriculum/session-planner'
import type { PaceAssessment } from '@/lib/curriculum/timing/pace-estimation'
import { css } from '../../../styled-system/css'
import { SkillTutorialLauncher } from '../tutorial/SkillTutorialLauncher'
import { ManualSkillSelector } from './ManualSkillSelector'
import {
  type GameInfo,
  StartPracticeModalProvider,
  useStartPracticeModal,
} from './StartPracticeModalContext'
import {
  DurationSelector,
  ErrorDisplay,
  GameBreakSettings,
  PlanIndicator,
  SessionFocusInfo,
  StartButton,
  TimingDataNotice,
} from './start-practice-modal'
import { OfferCard } from './start-screen/OfferCard'
import { PlanStrip } from './start-screen/PlanStrip'
import { FocusRequestLine } from './start-screen/FocusRequestLine'
import { dialogWidthFor } from './start-screen/plan-view'
import { SummaryRow } from './start-screen/SummaryRow'
import { type SaveStatus, useDebouncedSave } from './start-screen/useDebouncedSave'
import { usePracticeOffers } from './start-screen/usePracticeOffers'

interface StartPracticeModalProps {
  studentId: string
  studentName: string
  focusDescription: string
  sessionMode: SessionMode
  /** Comfort level from the session mode API (0-1) */
  comfortLevel?: number
  /** Per-mode comfort levels from the session mode API */
  comfortByMode?: Record<string, number>
  secondsPerTerm?: number
  /** @deprecated Use secondsPerTerm instead */
  avgSecondsPerProblem?: number
  /**
   * Outlier-aware pace assessment (#157). When it carries unresolved flagged
   * timings, the modal surfaces a `TimingDataNotice` below the session summary.
   */
  paceAssessment?: PaceAssessment | null
  existingPlan?: SessionPlan | null
  /** When true, abandon the existing session and generate a new one */
  startFresh?: boolean
  problemHistory?: ProblemResultWithContext[]
  onClose: () => void
  onStarted?: () => void
  open?: boolean
  /** Initial expanded state for settings panel (for Storybook) */
  initialExpanded?: boolean
  /** The strip's card open at first: a part's key or `add` (for Storybook) */
  initialPlanOpen?: string
  /** Override practice-approved games list (for Storybook/testing) */
  practiceApprovedGamesOverride?: GameInfo[]
  /** `/offers` as given (for Storybook/testing); absent: read from the server */
  offersOverride?: OffersResponse
}

export function StartPracticeModal({
  studentId,
  studentName,
  focusDescription,
  sessionMode,
  comfortLevel,
  comfortByMode,
  secondsPerTerm,
  avgSecondsPerProblem,
  paceAssessment,
  existingPlan,
  startFresh,
  onClose,
  onStarted,
  open = true,
  initialExpanded,
  initialPlanOpen,
  practiceApprovedGamesOverride,
  offersOverride,
}: StartPracticeModalProps) {
  // Load persisted preferences for this student.
  // We must wait for the query to settle before rendering the provider,
  // because useState initializers only run on first mount — if the provider
  // mounts before the query resolves, saved values are ignored.
  // Read again on every open, so the "Make it the focus" request is as it
  // stands now and a draft made with an older one is not reused (A58)
  const prefsQuery = usePlayerSessionPreferences(studentId, { fresh: true })
  const savedPreferences = prefsQuery.data
  const prefsLoading = !prefsQuery.isFetchedAfterMount
  const saveMutation = useSavePlayerSessionPreferences(studentId)
  // The plan, every part's standing and the offer (practice-kinds A28.5).
  // When it cannot be read the screen draws the plan from the preferences.
  // The draft is seeded only from an answer fetched since this dialog opened:
  // a cached one may be older than the plan the last visit saved
  const offersQuery = usePracticeOffers(studentId)
  const offersFresh = offersQuery.isFetchedAfterMount
  const offers = offersOverride ?? (offersFresh ? (offersQuery.data ?? null) : null)
  const offersLoading = !offersOverride && !offersFresh

  // Debounced save: 1000ms after last change, at once on close and on Start
  const debounced = useDebouncedSave<PreferencesSave>((prefs, callbacks) =>
    saveMutation.mutate(prefs, callbacks)
  )
  const handleSavePreferences = debounced.schedule
  const flushPendingPreferences = debounced.flush
  const saveStatus = debounced.status

  const handleClose = useCallback(() => {
    flushPendingPreferences()
    onClose()
  }, [flushPendingPreferences, onClose])

  // Don't render until preferences and the plan have loaded, so the
  // provider's useState initializers see them
  if (prefsLoading || offersLoading) return null

  return (
    <StartPracticeModalProvider
      studentId={studentId}
      studentName={studentName}
      focusDescription={focusDescription}
      sessionMode={sessionMode}
      comfortLevel={comfortLevel}
      comfortByMode={comfortByMode}
      secondsPerTerm={secondsPerTerm}
      avgSecondsPerProblem={avgSecondsPerProblem}
      paceAssessment={paceAssessment}
      existingPlan={startFresh ? null : existingPlan}
      startFresh={startFresh}
      onStarted={onStarted}
      initialExpanded={initialExpanded}
      initialPlanOpen={initialPlanOpen}
      practiceApprovedGamesOverride={practiceApprovedGamesOverride}
      savedPreferences={savedPreferences}
      onSavePreferences={handleSavePreferences}
      offers={offers}
      onClose={handleClose}
    >
      <StartPracticeModalContent
        studentId={studentId}
        studentName={studentName}
        focusDescription={focusDescription}
        onClose={handleClose}
        open={open}
        saveStatus={saveStatus}
        flushPendingPreferences={flushPendingPreferences}
        focusRequest={savedPreferences?.nextSessionFocus ?? null}
      />
    </StartPracticeModalProvider>
  )
}

interface StartPracticeModalContentProps {
  studentId: string
  studentName: string
  focusDescription: string
  onClose: () => void
  open: boolean
  saveStatus: SaveStatus
  flushPendingPreferences: () => void
  /** The stored "Make it the focus" request (A57), or null */
  focusRequest: NextSessionFocus | null
}

function StartPracticeModalContent({
  studentId,
  studentName,
  focusDescription,
  onClose,
  open,
  saveStatus,
  flushPendingPreferences,
  focusRequest,
}: StartPracticeModalContentProps) {
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const queryClient = useQueryClient()

  const {
    plan,
    offer,
    nextSkill,
    isExpanded,
    setIsExpanded,
    handleStart,
    showSkillSelector,
    setShowSkillSelector,
    canSkipTutorial,
    includeTutorial,
    setIncludeTutorial,
  } = useStartPracticeModal()

  // The width rule applies on a dialog that is not full screen, with the settings open
  const notPhone = useMediaQuery('(min-width: 481px) and (min-height: 701px)')
  const dialogWidth = isExpanded ? dialogWidthFor(plan.draft.parts.length) : dialogWidthFor(0)
  const wideDialog = notPhone && dialogWidth > dialogWidthFor(0)

  // Tutorial state (stays in this component for WebSocket broadcast coordination)
  const [showTutorial, setShowTutorial] = useState(false)
  const [tutorialBroadcastState, setTutorialBroadcastState] =
    useState<SkillTutorialBroadcastState | null>(null)
  const [pendingControlAction, setPendingControlAction] =
    useState<SkillTutorialControlAction | null>(null)

  const handleControlActionProcessed = useCallback(() => {
    setPendingControlAction(null)
  }, [])

  const handleControlReceived = useCallback((action: SkillTutorialControlAction) => {
    console.log('[StartPracticeModal] Received control action from teacher:', action)
    setPendingControlAction(action)
  }, [])

  useSkillTutorialBroadcast(
    studentId,
    studentName,
    showTutorial ? tutorialBroadcastState : null,
    handleControlReceived
  )

  // After tutorial completes, invalidate session mode (skill now enabled) and start practice
  const handleTutorialComplete = useCallback(() => {
    setShowTutorial(false)
    queryClient.invalidateQueries({
      queryKey: sessionModeKeys.forPlayer(studentId),
    })
    // Start practice - session plan will be generated with newly-enabled skill
    flushPendingPreferences()
    handleStart()
  }, [queryClient, studentId, handleStart, flushPendingPreferences])

  // Skip tutorial and start practice with existing skills
  const handleTutorialSkip = useCallback(() => {
    setShowTutorial(false)
    setIncludeTutorial(false)
    flushPendingPreferences()
    handleStart()
  }, [handleStart, setIncludeTutorial, flushPendingPreferences])

  const handleTutorialCancel = useCallback(() => {
    setShowTutorial(false)
    onClose()
  }, [onClose])

  // "Let's Go!" button handler - show tutorial first if needed, otherwise start practice
  const handleStartOrTutorial = useCallback(() => {
    flushPendingPreferences()
    if (includeTutorial && nextSkill) {
      setShowTutorial(true)
      return
    }
    handleStart()
  }, [includeTutorial, nextSkill, handleStart, flushPendingPreferences])

  // Render tutorial modal if tutorial is active
  if (showTutorial && nextSkill) {
    return (
      <Dialog.Root open={open} onOpenChange={(o) => !o && handleTutorialCancel()}>
        <Dialog.Portal>
          <Dialog.Overlay
            className={css({
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(0, 0, 0, 0.5)',
              backdropFilter: 'blur(8px)',
              zIndex: 1000,
            })}
          />
          <Dialog.Content
            data-component="skill-tutorial-modal"
            className={css({
              position: 'fixed',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              width: 'calc(100% - 2rem)',
              maxWidth: '800px',
              maxHeight: 'calc(100vh - 2rem)',
              overflowY: 'auto',
              borderRadius: '20px',
              boxShadow: '0 20px 50px -12px rgba(0, 0, 0, 0.4)',
              zIndex: 1001,
              outline: 'none',
            })}
            style={{
              background: isDark
                ? 'linear-gradient(150deg, #1a1a2e 0%, #16213e 60%, #0f3460 100%)'
                : 'linear-gradient(150deg, #ffffff 0%, #f8fafc 60%, #f0f9ff 100%)',
            }}
          >
            <SkillTutorialLauncher
              skillId={nextSkill.skillId}
              playerId={studentId}
              theme={isDark ? 'dark' : 'light'}
              onComplete={handleTutorialComplete}
              // Only allow skip if user has other skills to practice
              onSkip={canSkipTutorial ? handleTutorialSkip : undefined}
              onCancel={handleTutorialCancel}
              onBroadcastStateChange={setTutorialBroadcastState}
              controlAction={pendingControlAction}
              onControlActionProcessed={handleControlActionProcessed}
            />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    )
  }

  // Config view - always shown (unified for all session modes)
  return (
    <>
      <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
        <Dialog.Portal>
          <Dialog.Overlay
            className={css({
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(0, 0, 0, 0.5)',
              backdropFilter: 'blur(8px)',
              zIndex: 1000,
            })}
          />
          <Dialog.Content
            data-component="start-practice-modal"
            className={css({
              position: 'fixed',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              width: 'calc(100% - 2rem)',
              maxWidth: 'calc(100% - 2rem)',
              borderRadius: '20px',
              boxShadow: '0 20px 50px -12px rgba(0, 0, 0, 0.4)',
              zIndex: 1001,
              outline: 'none',
              // Bound the modal to the viewport and lay it out as a column so the
              // content can scroll internally — otherwise tall content (e.g. the
              // timing notice) pushes the Start button off the bottom of the page.
              display: 'flex',
              flexDirection: 'column',
              maxHeight: 'calc(100vh - 2rem)',
              // The width rule (practice-kinds A28.11): 400 px up to three
              // parts, 100 more per part with the settings open, at most 720
              '@media (min-width: 481px) and (min-height: 701px)': {
                width: 'var(--start-dialog-width)',
              },
              '@media (max-width: 480px), (max-height: 700px)': {
                top: 0,
                left: 0,
                transform: 'none',
                width: '100%',
                maxWidth: 'none',
                height: '100%',
                maxHeight: 'none',
                borderRadius: 0,
                boxShadow: 'none',
                display: 'flex',
                flexDirection: 'column',
              },
            })}
            style={
              {
                background: isDark
                  ? 'linear-gradient(150deg, #1a1a2e 0%, #16213e 60%, #0f3460 100%)'
                  : 'linear-gradient(150deg, #ffffff 0%, #f8fafc 60%, #f0f9ff 100%)',
                '--start-dialog-width': `${dialogWidth}px`,
              } as React.CSSProperties
            }
          >
            {/* Close button */}
            <Dialog.Close asChild>
              <button
                type="button"
                data-action="close-modal"
                className={css({
                  position: 'absolute',
                  top: '0.75rem',
                  right: '0.75rem',
                  width: '32px',
                  height: '32px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '1rem',
                  color: isDark ? 'gray.500' : 'gray.400',
                  backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.04)',
                  border: 'none',
                  borderRadius: '50%',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                  _hover: {
                    backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)',
                    color: isDark ? 'gray.300' : 'gray.600',
                  },
                  '@media (max-width: 480px), (max-height: 700px)': {
                    top: '0.375rem',
                    right: '0.375rem',
                    width: '24px',
                    height: '24px',
                    fontSize: '0.75rem',
                  },
                })}
                aria-label="Close"
              >
                ✕
              </button>
            </Dialog.Close>

            <div
              data-section="modal-content"
              data-expanded={isExpanded}
              className={css({
                padding: '1.5rem',
                display: 'flex',
                flexDirection: 'column',
                // flex-start, NOT center: vertical centering is handled by
                // config-and-action's marginBlock:auto, which degrades safely on
                // overflow (margins collapse to 0 → content top-aligns and scrolls).
                // justify-content:center would instead re-center overflowing content
                // and push its TOP above the scroll origin, clipping it unreachably.
                justifyContent: 'flex-start',
                flex: 1,
                // Scroll internally when content exceeds the bounded modal height;
                // minHeight:0 lets this flex child shrink below its content so the
                // scroll actually engages.
                minHeight: 0,
                overflowY: 'auto',
                '@media (max-height: 500px) and (orientation: landscape)': {
                  padding: '0.75rem 1.5rem',
                  paddingTop: '2rem',
                  justifyContent: 'flex-start',
                },
              })}
            >
              {/* Screen reader only title/description */}
              <Dialog.Title className={css({ srOnly: true })}>Start Practice Session</Dialog.Title>
              <Dialog.Description className={css({ srOnly: true })}>
                {focusDescription}
              </Dialog.Description>

              {/* Config and action wrapper */}
              <div
                data-section="config-and-action"
                className={css({
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '1rem',
                  // Auto block-margins keep short content vertically centered, but
                  // collapse to 0 when content overflows so it scrolls from the top
                  // (rather than clipping the top the way justify-content:center does).
                  marginBlock: 'auto',
                  '@media (max-height: 500px) and (orientation: landscape)': {
                    flex: 1,
                    minHeight: 0,
                    overflow: 'hidden',
                    gap: '0.5rem',
                  },
                })}
              >
                {/* Session focus info (replaces TutorialCTA and RemediationCTA) */}
                <SessionFocusInfo />

                {/* Plan indicator — shows tier and inherited plan info */}
                <PlanIndicator />

                {/* Session config card */}
                <div
                  data-section="session-config"
                  className={css({
                    borderRadius: '12px',
                    overflow: 'hidden',
                    transition: 'all 0.3s ease',
                  })}
                  style={{
                    background: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)',
                    border: `1px solid ${isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)'}`,
                  }}
                >
                  {/* Summary view (collapsed) */}
                  <SummaryRow />

                  {/* Expanded config panel */}
                  <div
                    data-section="config-expanded"
                    className={css({
                      overflow: 'auto',
                      transition: 'all 0.3s ease',
                      '@media (max-height: 500px) and (min-width: 500px)': {
                        overflow: 'auto',
                        maxHeight: '100%',
                      },
                    })}
                    style={{
                      // No cap while open, so a part's panel never scrolls inside it (A28.11; A30)
                      maxHeight: isExpanded ? 'none' : '0px',
                      opacity: isExpanded ? 1 : 0,
                    }}
                  >
                    <div
                      className={css({
                        padding: '1rem',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.875rem',
                      })}
                    >
                      {/* Expanded header with collapse button */}
                      <div
                        className={css({
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          marginBottom: '-0.25rem',
                          '@media (max-width: 480px), (max-height: 700px)': {
                            marginBottom: '-0.125rem',
                          },
                        })}
                      >
                        <div
                          data-element="settings-header-left"
                          className={css({
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.5rem',
                          })}
                        >
                          <span
                            className={css({
                              fontSize: '0.75rem',
                              fontWeight: '600',
                              color: isDark ? 'gray.400' : 'gray.500',
                              textTransform: 'uppercase',
                              letterSpacing: '0.05em',
                              '@media (max-width: 480px), (max-height: 700px)': {
                                fontSize: '0.625rem',
                              },
                            })}
                          >
                            Session Settings
                          </span>
                          {saveStatus !== 'idle' && (
                            <span
                              data-element="save-status"
                              className={css({
                                fontSize: '0.625rem',
                                fontWeight: '500',
                                transition: 'opacity 0.3s ease',
                              })}
                              style={{
                                color:
                                  saveStatus === 'error'
                                    ? '#ef4444'
                                    : saveStatus === 'saving'
                                      ? isDark
                                        ? '#94a3b8'
                                        : '#64748b'
                                      : isDark
                                        ? '#4ade80'
                                        : '#16a34a',
                              }}
                            >
                              {saveStatus === 'saving'
                                ? 'Saving...'
                                : saveStatus === 'saved'
                                  ? 'Saved'
                                  : 'Save failed'}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          data-action="collapse-settings"
                          onClick={() => setIsExpanded(false)}
                          className={css({
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.25rem',
                            padding: '0.25rem 0.5rem',
                            fontSize: '0.6875rem',
                            fontWeight: '500',
                            color: isDark ? 'gray.400' : 'gray.500',
                            backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)',
                            border: 'none',
                            borderRadius: '4px',
                            cursor: 'pointer',
                            transition: 'all 0.15s ease',
                            _hover: {
                              backgroundColor: isDark
                                ? 'rgba(255,255,255,0.1)'
                                : 'rgba(0,0,0,0.06)',
                              color: isDark ? 'gray.300' : 'gray.600',
                            },
                            '@media (max-width: 480px), (max-height: 700px)': {
                              padding: '0.125rem 0.375rem',
                              fontSize: '0.5625rem',
                            },
                          })}
                        >
                          <span>▲</span>
                          <span>Collapse</span>
                        </button>
                      </div>

                      {/* Settings grid */}
                      <div
                        data-element="settings-grid"
                        className={css({
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.875rem',
                          '@media (max-width: 480px), (max-height: 700px)': {
                            gap: '0.375rem',
                          },
                          '@media (max-height: 500px) and (min-width: 500px)': {
                            display: 'grid',
                            gridTemplateColumns: '1fr 1fr',
                            gap: '0.5rem',
                          },
                        })}
                      >
                        <DurationSelector />
                        <PlanStrip dialogWidth={wideDialog ? dialogWidth : null} />
                        <GameBreakSettings />
                      </div>
                    </div>
                  </div>
                </div>

                {/* The one offer (practice-kinds A28.6), on the collapsed dialog */}
                {!isExpanded && offer && (
                  <OfferCard
                    offer={offer.offer}
                    kind={offer.kind}
                    onAccept={() =>
                      offer.offer.type === 'ready'
                        ? plan.addPart(offer.kind)
                        : plan.removePart(offer.offer.key)
                    }
                    onPutAway={() => plan.putAway(offer.offer)}
                  />
                )}

                {/* Timing-data notice (#157): flags when the pace estimate above
                    may be distorted by unusual/broken timings; taps through to
                    the review page. Renders nothing when there is nothing to review. */}
                <TimingDataNotice />

                {/* The grown-up's "Make it the focus" request, with Take it off (A58) */}
                {focusRequest && (
                  <FocusRequestLine studentId={studentId} request={focusRequest} />
                )}

                {/* Error display */}
                <ErrorDisplay />

                {/* Primary action button - always visible */}
                <StartButton onStart={handleStartOrTutorial} />

                {/* Manual skill selector link (for users who want to skip tutorial) */}
                {!canSkipTutorial && (
                  <button
                    type="button"
                    data-action="open-manual-skill-selector"
                    onClick={() => setShowSkillSelector(true)}
                    className={css({
                      padding: '0.5rem 1rem',
                      fontSize: '0.75rem',
                      fontWeight: '500',
                      background: 'transparent',
                      border: 'none',
                      borderRadius: '8px',
                      cursor: 'pointer',
                      textDecoration: 'underline',
                      textUnderlineOffset: '2px',
                      transition: 'all 0.15s ease',
                      alignSelf: 'center',
                      _hover: {
                        textDecoration: 'none',
                      },
                    })}
                    style={{ color: isDark ? '#71717a' : '#9ca3af' }}
                  >
                    Skip tutorial — choose skills manually
                  </button>
                )}
              </div>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Skill Selector Modal (for manual skill selection) */}
      <ManualSkillSelector
        open={showSkillSelector}
        onClose={() => setShowSkillSelector(false)}
        studentName={studentName}
        playerId={studentId}
        onSave={async () => {
          setShowSkillSelector(false)
          queryClient.invalidateQueries({
            queryKey: sessionModeKeys.forPlayer(studentId),
          })
        }}
      />
    </>
  )
}

export default StartPracticeModal
