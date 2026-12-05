'use client'

/**
 * Multiply's item view (multiply-divide §7.2, §8, §10; concepts 1, 3, 4, 5):
 * the problem, large and horizontal (`23 × 4`), the answer box, typed on
 * the answer pad (A40; its region yields to the step help while that is
 * open). The kid works on the real abacus. The screen checks at once for
 * display; the verdict stored is the server's (the shell's submit).
 *
 * Wrong with rounds left: `Not quite.` and the slip line when one is named
 * (§9), with no button on the card (the shell slides on). When the item
 * comes back (round ≥ 1): last time's slip over the problem (MU5, read from
 * the plan's results, so a reload shows it again) and `Show me` (MU4) under
 * the box, which opens the step help in the item's place.
 *
 * Its own idle pause (§10; the presentation's `autoPause` is false): no key,
 * box tap or help step for `max(90 s, 3 × secondsPerItem)` while the item
 * shows and the tab is visible pauses the session.
 */

import { animated, useSpring } from '@react-spring/web'
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { flushSync } from 'react-dom'
import { DebugOverlay } from '@/components/practice/DebugOverlay'
import {
  abacusColumnsOf,
  typedAbacus,
  useAnswerPad,
} from '@/components/practice/input/answerPadBinding'
import { SlideOffFeedback } from '@/components/practice/session/PracticeFeedback'
import type { ItemViewProps } from '@/components/practice/session/sessionKind'
import { StepHelp } from '@/components/practice/session/StepHelp'
import { SorobanProblemArea } from '../../soroban/browser/ProblemArea'
import type { TryResult } from '@/components/practice/session/useTryLifecycle'
import { useTheme } from '@/contexts/ThemeContext'
import type { GeneratedProblem, SessionPlan } from '@/db/schema/session-plans'
import { css } from '../../../../../../styled-system/css'
import {
  lastTimeLine,
  MULTIPLY_KIND,
  MULTIPLY_PRESENTATION,
  type MultiplyFact,
  multiplyAnswerOf,
  multiplyContentOf,
  multiplyLine,
  multiplyPayloadSlip,
  SHOW_ME,
  slipLineOfTry,
  workedOf,
} from '../content'
import { idlePauseMsOf } from '../levels'
import { MultiplyFeedback } from './Feedback'
import type { MultiplyAttempt, MultiplyOutgoing, MultiplyTryItem } from './types'
import { isTypingTarget } from '@/components/practice/input/isTypingTarget'
import { FocusLightLayers } from '@/components/practice/focus-light/FocusLightLayers'

/** The widest product any level asks for (two digits times two: four digits), and a slip's one more */
const MAX_DIGITS = 5

export type MultiplyItemViewProps = ItemViewProps<
  MultiplyTryItem,
  MultiplyAttempt,
  MultiplyOutgoing,
  never,
  number
>

/** The digits typed, as the answer box shows them; a tap counts as the kid being there */
function AnswerBox({
  text,
  verdict,
  focused,
  isDark,
  onTap,
}: {
  text: string
  verdict: TryResult | undefined
  focused: boolean
  isDark: boolean
  onTap?: () => void
}) {
  const border =
    verdict === 'correct'
      ? isDark
        ? 'green.400'
        : 'green.500'
      : verdict === 'incorrect'
        ? isDark
          ? 'red.400'
          : 'red.500'
        : focused
          ? 'blue.400'
          : isDark
            ? 'gray.600'
            : 'gray.300'
  return (
    <div
      data-element="multiply-answer"
      data-verdict={verdict ?? 'none'}
      onPointerDown={onTap}
      className={css({
        minWidth: '6ch',
        minHeight: '3.25rem',
        padding: '0.25rem 1rem',
        borderRadius: '12px',
        border: '3px solid',
        borderColor: border,
        backgroundColor:
          verdict === 'correct'
            ? isDark
              ? 'green.900'
              : 'green.50'
            : verdict === 'incorrect'
              ? isDark
                ? 'red.900'
                : 'red.50'
              : isDark
                ? 'gray.900'
                : 'gray.50',
        color: isDark ? 'gray.100' : 'gray.900',
        fontFamily: 'monospace',
        fontSize: { base: '2rem', md: '2.25rem' },
        fontWeight: 'bold',
        textAlign: 'center',
        lineHeight: '2.5rem',
      })}
    >
      {text || ' '}
    </div>
  )
}

/** The problem as the item shows it: large, horizontal, multiplicand first */
export function MultiplyProblem({
  fact,
  isDark,
  size = 'item',
}: {
  fact: MultiplyFact
  isDark: boolean
  size?: 'item' | 'watch' | 'compact'
}) {
  return (
    <div
      data-element="multiply-problem"
      // The line's width in its own em, for an item's fit (input step 3)
      style={
        size === 'item'
          ? ({ '--line-em': multiplyLine(fact).length * 0.62 } as CSSProperties)
          : undefined
      }
      className={css({
        fontWeight: 'bold',
        fontVariantNumeric: 'tabular-nums',
        whiteSpace: 'nowrap',
        color: isDark ? 'gray.100' : 'gray.900',
        fontSize:
          size === 'compact'
            ? '0.875rem'
            : size === 'watch'
              ? { base: '2rem', md: '2.5rem' }
              : // An item's line as large as the area allows (input step 3:
                // cqw/cqh are the soroban area's), by its height and by this
                // line's width
                'clamp(2rem, min(18cqh, calc(100cqw / var(--line-em, 5))), 4.5rem)',
        lineHeight: 1.1,
      })}
    >
      {multiplyLine(fact)}
    </div>
  )
}

/**
 * Last time's slip line for an item that has come back: the newest earlier
 * try of the same item in the plan's results that named one (the server's
 * `payload.slip`), with its numbers worked out again from its typed answer
 */
export function lastSlipLineOf(
  plan: Pick<SessionPlan, 'results' | 'parts'>,
  partIndex: number,
  itemId: string,
  fact: MultiplyFact
): string | null {
  const partNumber = plan.parts[partIndex]?.partNumber
  for (let i = plan.results.length - 1; i >= 0; i--) {
    const r = plan.results[i]
    if (r.partNumber !== partNumber || r.slotId !== itemId) continue
    const slip = multiplyPayloadSlip(r.payload)
    if (!slip || typeof r.studentAnswer !== 'number') return null
    const line = slipLineOfTry(fact, r.studentAnswer, slip)
    return line ? lastTimeLine(line) : null
  }
  return null
}

/** Whether the tab is visible now, kept as it changes */
function useTabVisible(): boolean {
  const [visible, setVisible] = useState(
    () => typeof document === 'undefined' || document.visibilityState !== 'hidden'
  )
  useEffect(() => {
    const onChange = () => setVisible(document.visibilityState !== 'hidden')
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])
  return visible
}

export function MultiplyItemView({
  plan,
  state,
  lifecycle,
  channel,
  feedback,
  redo,
  slidePending,
  handle,
  hidden,
  showing,
  banner,
  overlays,
  note,
  debug,
}: MultiplyItemViewProps) {
  const [phase, setPhase] = state
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const {
    attempt,
    outgoingAttempt,
    canAcceptInput,
    showFeedback,
    isPaused,
    isSubmitting,
    completeTransition,
  } = lifecycle

  // The part on screen: a do-over's own part, else the plan's
  const partIndex = attempt?.partIndex ?? plan.currentPartIndex
  const part = plan.parts[partIndex]
  const content = part ? multiplyContentOf(part) : null
  const level = content?.level ?? 1
  const idleMs = idlePauseMsOf(level)

  // Show me: open over the item it was opened on, for that try only
  const tryId = attempt?.tryId
  const [helpFor, setHelpFor] = useState<string | null>(null)
  const helpOpen = helpFor !== null && helpFor === tryId

  // Digit entry, over the phase the shell's lifecycle holds
  const setAnswer = useCallback(
    (next: (current: string) => string) => {
      setPhase((prev) =>
        prev.phase === 'inputting'
          ? {
              phase: 'inputting',
              attempt: { ...prev.attempt, userAnswer: next(prev.attempt.userAnswer) },
            }
          : prev
      )
    },
    [setPhase]
  )
  const handleDigit = useCallback(
    (digit: string) => setAnswer((a) => (a.length >= MAX_DIGITS ? a : a + digit)),
    [setAnswer]
  )
  const handleBackspace = useCallback(() => setAnswer((a) => a.slice(0, -1)), [setAnswer])

  const submitAttempt = useCallback(
    async (at: MultiplyAttempt) => {
      if (at.userAnswer.length === 0) return
      const answer = Number(at.userAnswer)
      await channel.submit(at, {
        answer,
        capMs: idleMs,
        onVerdict: () => {},
        resultOf: ({ isCorrect, timing, hiddenTimeExcludedMs }) => ({
          tryId: at.tryId,
          partIndex: at.partIndex,
          slotId: at.itemId,
          slotIndex: at.itemIndex,
          // The round tells the server a resubmit from the next try of the same item
          epochNumber: at.round,
          // No arithmetic problem: the server builds this try's snapshot (`snapshotOf`)
          problem: undefined as unknown as GeneratedProblem,
          studentAnswer: answer,
          // The screen's own check, for display; never sent (K4, A15)
          isCorrect,
          ...timing,
          hiddenTimeExcludedMs,
          skillsExercised: [],
          usedOnScreenAbacus: false,
          incorrectAttempts: 0,
          hadHelp: at.helped === true,
          ...(at.helped ? { helpTrigger: 'manual' as const } : {}),
          // Only Show me is the client's to say; the server builds the rest
          payload: {
            kind: MULTIPLY_KIND,
            presentation: MULTIPLY_PRESENTATION,
            ...(at.helped ? { help: true } : {}),
          },
        }),
      })
    },
    [channel, idleMs]
  )

  const handleSubmit = useCallback(() => {
    if (phase.phase !== 'inputting' || helpOpen) return
    void submitAttempt(phase.attempt)
  }, [phase, helpOpen, submitAttempt])

  // Debug: type a value and submit it, for automated tests (`?debug=1`)
  const debugSubmit = useCallback(
    (value: number) => {
      if (phase.phase !== 'inputting') return
      const at = { ...phase.attempt, userAnswer: String(value) }
      flushSync(() => setPhase({ phase: 'inputting', attempt: at }))
      void submitAttempt(at)
    },
    [phase, setPhase, submitAttempt]
  )

  // The idle clock's restarts: a key, a box tap, a help step, a resume
  const [idleEpoch, setIdleEpoch] = useState(0)
  const touch = useCallback(() => setIdleEpoch((n) => n + 1), [])
  handle.current = { onResumed: touch }

  const openHelp = useCallback(() => {
    if (phase.phase !== 'inputting') return
    // Opening the help marks the try helped (§7.2), as arithmetic's help does
    setPhase({ phase: 'inputting', attempt: { ...phase.attempt, helped: true } })
    setHelpFor(phase.attempt.tryId)
    touch()
  }, [phase, setPhase, touch])
  const closeHelp = useCallback(() => {
    setHelpFor(null)
    touch()
  }, [touch])

  // The answer pad (A40): a key restarts the idle clock; while StepHelp is
  // open the pad's region yields to it
  useAnswerPad(
    hidden
      ? null
      : {
          keys: helpOpen ? 'none' : 'full',
          enabled: showing && canAcceptInput && !helpOpen && !isSubmitting,
          onDigit: (d) => {
            touch()
            handleDigit(d)
          },
          onBackspace: () => {
            touch()
            handleBackspace()
          },
          onSubmit: handleSubmit,
          // The abacus face (A44): the beads are the answer's digits
          ...(attempt
            ? {
                abacus: typedAbacus(
                  attempt.userAnswer,
                  (typed) => {
                    touch()
                    setAnswer(() => typed)
                  },
                  abacusColumnsOf(multiplyAnswerOf(attempt.item))
                ),
              }
            : {}),
        }
  )

  // A physical keyboard: digits, Backspace, Enter; the help owns the keys while open
  useEffect(() => {
    if (!canAcceptInput || helpOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      // A text field keeps its own keys (the shared rule, A40)
      if (isTypingTarget(e.target)) return
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault()
        handleBackspace()
      } else if (e.key === 'Enter') {
        e.preventDefault()
        handleSubmit()
      } else if (/^[0-9]$/.test(e.key)) {
        handleDigit(e.key)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [canAcceptInput, helpOpen, handleBackspace, handleSubmit, handleDigit])

  // The idle pause (§10): only while the item shows and the tab is visible
  const tabVisible = useTabVisible()
  const typed = attempt?.userAnswer
  useEffect(() => {
    if (!tryId || !canAcceptInput || isPaused || !showing || !tabVisible) return
    const timer = setTimeout(() => {
      channel.pause({ pausedAt: new Date(), reason: 'auto-timeout' })
    }, idleMs)
    return () => clearTimeout(timer)
  }, [tryId, typed, canAcceptInput, isPaused, showing, tabVisible, idleEpoch, idleMs, channel])

  // The slide to the next item, as arithmetic's: the shell sets
  // `slidePending` when it starts a transition
  const outgoingRef = useRef<HTMLDivElement>(null)
  const [track, trackApi] = useSpring(() => ({
    x: 0,
    outgoingOpacity: 1,
    activeOpacity: 1,
    config: { tension: 200, friction: 26 },
  }))
  useLayoutEffect(() => {
    if (!slidePending.current) return
    slidePending.current = false
    const width = outgoingRef.current?.offsetWidth ?? 0
    if (width === 0) {
      completeTransition()
      return
    }
    const offset = (width + 32) / 2
    trackApi.set({ x: offset, outgoingOpacity: 1, activeOpacity: 0 })
    trackApi.start({ activeOpacity: 1 })
    const timer = setTimeout(() => {
      trackApi.start({
        x: -offset,
        outgoingOpacity: 0,
        config: { tension: 170, friction: 22 },
        onRest: () => {
          flushSync(() => completeTransition())
          trackApi.set({ x: 0, outgoingOpacity: 1, activeOpacity: 1 })
        },
      })
    }, 150)
    return () => clearTimeout(timer)
  }, [outgoingAttempt, trackApi, completeTransition, slidePending])

  const inRetry = attempt !== null && attempt !== undefined && attempt.round > 0 && !redo?.isActive
  const fact = attempt?.item
  const itemId = attempt?.itemId
  const lastTime = useMemo(
    () => (inRetry && fact && itemId ? lastSlipLineOf(plan, partIndex, itemId, fact) : null),
    [inRetry, fact, itemId, plan, partIndex]
  )
  const worked = useMemo(
    () => (helpOpen && fact ? workedOf(fact, content?.rods) : null),
    [helpOpen, fact, content?.rods]
  )

  if (hidden || !part || !attempt) return null

  const settled = phase.phase === 'showingFeedback' ? phase.result : undefined
  const showAnswer = feedback?.showAnswer ?? true
  const answer = multiplyAnswerOf(attempt.item)
  // The slip line, for display (the server names and stores its own)
  const slipLine =
    settled === 'incorrect' && !showAnswer
      ? slipLineOfTry(attempt.item, Number(attempt.userAnswer))
      : null
  const canShowMe = inRetry && canAcceptInput && !helpOpen

  return (
    <div
      data-component="active-session"
      data-kind={MULTIPLY_KIND}
      data-status={isPaused ? 'paused' : 'active'}
      data-phase={phase.phase}
      data-level={level}
      data-help={helpOpen ? 'open' : 'closed'}
      className={css({
        display: 'flex',
        flexDirection: 'column',
        gap: { base: '0.75rem', md: '1rem' },
        padding: { base: '0.5rem', md: '1rem' },
        // The whole box the answer pad leaves (input step 3)
        height: '100%',
        overflow: 'hidden',
      })}
    >
      <SorobanProblemArea
        helpOpen={helpOpen}
        isDark={isDark}
        className={css({ gap: { base: '0.75rem', md: '1rem' } })}
      >
        {/* The shell's do-over banner */}
        {banner}

        {helpOpen && worked ? (
          <StepHelp
            worked={worked}
            heading={multiplyLine(attempt.item)}
            onClose={closeHelp}
            onStep={touch}
          />
        ) : (
          <>
            {inRetry && (
              <div
                data-element="retry-indicator"
                data-round={attempt.round}
                className={css({
                  // In the area's top-left corner (input step 3), beside the item
                  position: 'absolute',
                  top: '0.375rem',
                  left: '0.375rem',
                  padding: '0.125rem 0.5rem',
                  borderRadius: '20px',
                  fontSize: { base: '0.625rem', md: '0.75rem' },
                  fontWeight: 'bold',
                  textTransform: 'uppercase',
                  backgroundColor: isDark ? 'red.900' : 'red.100',
                  color: isDark ? 'red.200' : 'red.700',
                  border: '1px solid',
                  borderColor: isDark ? 'red.700' : 'red.300',
                })}
              >
                Retry {attempt.round}/2
              </div>
            )}

            {lastTime && (
              <div
                data-element="multiply-last-time"
                className={css({
                  fontSize: '0.875rem',
                  color: isDark ? 'gray.400' : 'gray.500',
                  textAlign: 'center',
                  maxWidth: '22rem',
                })}
              >
                {lastTime}
              </div>
            )}

            <div
              data-element="problem-with-help"
              className={css({
                display: 'flex',
                justifyContent: 'center',
                width: '100%',
                minHeight: 0,
              })}
            >
              <animated.div
                data-element="problem-track"
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  transform: track.x.to((x) => `translateX(${x}px)`),
                }}
              >
                {outgoingAttempt && (
                  <animated.div
                    ref={outgoingRef}
                    data-element="outgoing-problem"
                    style={{
                      opacity: track.outgoingOpacity,
                      marginRight: '2rem',
                      position: 'relative' as const,
                    }}
                    className={css({
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '0.75rem',
                    })}
                  >
                    <MultiplyProblem fact={outgoingAttempt.attempt.item} isDark={isDark} />
                    <AnswerBox
                      text={outgoingAttempt.attempt.userAnswer}
                      verdict={outgoingAttempt.result}
                      focused={false}
                      isDark={isDark}
                    />
                    {/* The feedback stays with the outgoing item: its settled verdict (G12) */}
                    <SlideOffFeedback
                      result={outgoingAttempt.result}
                      correctAnswer={multiplyAnswerOf(outgoingAttempt.attempt.item)}
                      showAnswer={showAnswer}
                      className={css({
                        position: 'absolute',
                        top: '100%',
                        left: '50%',
                        transform: 'translateX(-50%)',
                        marginTop: '0.5rem',
                        whiteSpace: 'nowrap',
                      })}
                    />
                  </animated.div>
                )}

                <animated.div
                  data-element="problem-container"
                  data-correct-answer={answer}
                  data-item-id={attempt.itemId}
                  style={{ opacity: track.activeOpacity }}
                  className={css({
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '0.75rem',
                  })}
                >
                  <FocusLightLayers />
                  <MultiplyProblem fact={attempt.item} isDark={isDark} />
                  <AnswerBox
                    text={attempt.userAnswer}
                    verdict={settled}
                    focused={canAcceptInput}
                    isDark={isDark}
                    onTap={touch}
                  />
                  {canShowMe && (
                    <button
                      type="button"
                      data-action="show-me"
                      onClick={openHelp}
                      className={css({
                        padding: '0.5rem 1.5rem',
                        borderRadius: '9999px',
                        border: '2px solid',
                        borderColor: isDark ? 'blue.400' : 'blue.500',
                        backgroundColor: 'transparent',
                        color: isDark ? 'blue.300' : 'blue.600',
                        fontSize: '1rem',
                        fontWeight: 'bold',
                        cursor: 'pointer',
                        _hover: { backgroundColor: isDark ? 'blue.900' : 'blue.50' },
                      })}
                    >
                      {SHOW_ME}
                    </button>
                  )}
                </animated.div>
              </animated.div>
            </div>

            {/* The feedback: only for a wrong answer, with the slip line when named; no button */}
            {showFeedback && settled === 'incorrect' && (
              <MultiplyFeedback answer={answer} showAnswer={showAnswer} slipLine={slipLine} />
            )}
          </>
        )}
        {note && (
          <div
            data-element="session-note-slot"
            className={css({
              display: 'flex',
              justifyContent: 'center',
              maxWidth: '100%',
              marginTop: '8px',
            })}
          >
            {note}
          </div>
        )}
      </SorobanProblemArea>

      {debug && (
        <DebugOverlay
          correctAnswer={answer}
          partIndex={attempt.partIndex}
          slotIndex={attempt.itemIndex}
          partType={MULTIPLY_KIND}
          purpose="focus"
          onSubmitCorrect={() => debugSubmit(answer)}
          onSubmitWrong={() => debugSubmit(answer * 10)}
        />
      )}

      {/* The shell's overlays: the pause modal, the round interlude */}
      {overlays}
    </div>
  )
}
