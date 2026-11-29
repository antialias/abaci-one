'use client'

/**
 * The item view of a paced presentation (Flash K8, Listening K10):
 * arithmetic's card, on which the presentation runs its own sequence (the
 * flash, the spoken numbers), then the answer box and, on a touch device,
 * the keypad; the feedback as arithmetic's. Digits wait for the sequence
 * to end, and the answer's clock starts where it ended. The screen checks
 * at once for display; the verdict stored is the server's (the shell's
 * submit). No help, no auto-pause (`autoPause` false).
 *
 * The frame is arithmetic's: the problem card, the slide to the next item,
 * the retry badge, the feedback line, the note slot, the keypad. The
 * presentation hands it what runs on the card (`run`, `card`) and, for a
 * card that must come first (Listening's tap), `cover`.
 */

import { animated, useSpring } from '@react-spring/web'
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import { calculateAutoPauseInfo } from '@/components/practice/autoPauseCalculator'
import { DebugOverlay } from '@/components/practice/DebugOverlay'
import { NumericKeypad } from '@/components/practice/input/NumericKeypad'
import { useHasPhysicalKeyboard } from '@/components/practice/input/useDeviceDetection'
import { PracticeFeedback, SlideOffFeedback } from '@/components/practice/session/PracticeFeedback'
import { useTheme } from '@/contexts/ThemeContext'
import { css } from '../../../../../../../../styled-system/css'
import { type ArithmeticItemViewProps, answeredProblemIdentity } from '../../../browser/ItemView'
import type { AttemptInput, FlashShown } from '../../../browser/useDigitEntry'
import { PacedAnswerBox } from './AnswerBox'

/** The widest total any level makes (7 two-digit terms) */
const MAX_DIGITS = 4

/** What the presentation's sequence reports to the frame, render by render */
export interface PacedRun {
  /** The card state now: kept on the attempt for the grown-up's live view */
  shown: FlashShown
  /** When the sequence ended (epoch ms): the answer's clock starts there */
  endedAt: number | null
  /** The screen's own observations for the payload, beside `replays` */
  observed: Record<string, unknown>
}

export interface PacedItemViewProps extends ArithmeticItemViewProps {
  presentation: string
  level: number
  pacing: object
  run: PacedRun
  /** What the card shows while the sequence runs */
  card: ReactNode
  /** Shown in place of the item, when set (nothing runs and no key is taken meanwhile) */
  cover?: ReactNode
  /** The answer box's `data-element` */
  answerElement: string
  /** The root's own data attributes (the sequence's step) */
  dataAttributes?: Record<string, string | number | undefined>
}

function sameShown(a: FlashShown | undefined, b: FlashShown): boolean {
  return a !== undefined && a.term === b.term && a.done === b.done && a.replays === b.replays
}

export function PacedItemView({
  plan,
  historicalResults,
  state,
  lifecycle,
  channel,
  feedback,
  redo,
  slidePending,
  handle,
  hidden,
  banner,
  overlays,
  note,
  debug,
  presentation,
  level,
  pacing,
  run,
  card,
  cover,
  answerElement,
  dataAttributes,
}: PacedItemViewProps) {
  const [phase, setPhase] = state
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === 'dark'
  const {
    attempt,
    outgoingAttempt,
    canAcceptInput,
    showInputArea,
    showFeedback,
    isPaused,
    isSubmitting,
    completeTransition,
  } = lifecycle

  // The part on screen: a do-over's own part, else the plan's
  const partIndex = attempt?.partIndex ?? plan.currentPartIndex
  const part = plan.parts[partIndex]

  // The shell's timing guard caps by the kid's auto-pause threshold, as for
  // every arithmetic try (this presentation's own tries are not in it)
  const capMs = calculateAutoPauseInfo(historicalResults ?? []).threshold

  const tryId = attempt?.tryId
  const done = run.shown.done
  // The answer listens once the sequence is done and nothing covers the item
  const answering = done && cover === undefined

  // What the card shows, on the attempt for the grown-up's live view; at the
  // end of the sequence the answer's clock starts where it ended
  const { term, replays } = run.shown
  const { endedAt } = run
  useEffect(() => {
    if (!tryId) return
    const shown: FlashShown = { term, done, replays }
    setPhase((prev) => {
      if (prev.phase !== 'inputting' || prev.attempt.tryId !== tryId) return prev
      if (sameShown(prev.attempt.flash, shown)) return prev
      const restart =
        shown.done && !prev.attempt.flash?.done
          ? {
              startTime: endedAt ?? Date.now(),
              accumulatedPauseMs: 0,
              accumulatedHiddenMs: 0,
            }
          : {}
      return { phase: 'inputting', attempt: { ...prev.attempt, flash: shown, ...restart } }
    })
  }, [tryId, term, done, replays, endedAt, setPhase])

  // Digit entry, over the phase the shell's lifecycle holds, once the sequence is done
  const setAnswer = useCallback(
    (next: (current: string) => string) => {
      setPhase((prev) =>
        prev.phase === 'inputting' && prev.attempt.flash?.done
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

  const { observed } = run
  const submitAttempt = useCallback(
    async (at: AttemptInput) => {
      if (at.userAnswer.length === 0 || !at.flash?.done) return
      const answer = Number(at.userAnswer)
      if (!Number.isFinite(answer)) return
      const { replays: replayCount } = at.flash
      await channel.submit(at, {
        answer,
        capMs,
        onVerdict: () => {},
        resultOf: ({ isCorrect, timing, hiddenTimeExcludedMs }) => ({
          ...answeredProblemIdentity(plan.parts, at),
          problem: at.problem,
          studentAnswer: answer,
          // The screen's own check, for display; never sent (K4, A15)
          isCorrect,
          ...timing,
          hiddenTimeExcludedMs,
          skillsExercised: at.problem.skillsRequired,
          usedOnScreenAbacus: false,
          incorrectAttempts: 0,
          hadHelp: false,
          // What the screen saw; the server keeps the level and pacing of the part
          payload: {
            kind: 'arithmetic',
            presentation,
            level,
            pacing,
            ...observed,
            replays: replayCount,
          },
        }),
      })
    },
    [channel, capMs, plan.parts, presentation, level, pacing, observed]
  )

  const handleSubmit = useCallback(() => {
    if (phase.phase !== 'inputting') return
    void submitAttempt(phase.attempt)
  }, [phase, submitAttempt])

  // Debug: type a value and submit it, for automated tests (`?debug=1`)
  const debugSubmit = useCallback(
    (value: number) => {
      if (phase.phase !== 'inputting' || !phase.attempt.flash?.done) return
      const at = { ...phase.attempt, userAnswer: String(value) }
      flushSync(() => setPhase({ phase: 'inputting', attempt: at }))
      void submitAttempt(at)
    },
    [phase, setPhase, submitAttempt]
  )

  const hasPhysicalKeyboard = useHasPhysicalKeyboard()
  // Once the keypad was shown it stays (as arithmetic's)
  const keypadWasShownRef = useRef(false)
  if (hasPhysicalKeyboard === false) keypadWasShownRef.current = true
  const showOnScreenKeypad = hasPhysicalKeyboard === false || keypadWasShownRef.current

  // A physical keyboard: digits, Backspace, Enter, once the sequence is done.
  // Listened for until the device is known to have none (as Read the abacus's)
  useEffect(() => {
    if (hasPhysicalKeyboard === false || !canAcceptInput || !answering) return
    const onKeyDown = (e: KeyboardEvent) => {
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
  }, [hasPhysicalKeyboard, canAcceptInput, answering, handleBackspace, handleSubmit, handleDigit])

  // No auto-pause: the sequence is paced, and a pause would replay it
  handle.current = { onResumed: () => {} }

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

  if (hidden || !part || !attempt) return null

  const settled = phase.phase === 'showingFeedback' ? phase.result : undefined
  const showAnswer = feedback?.showAnswer ?? true
  const round = attempt.epochNumber ?? 0
  const inRetry = round > 0 && !redo?.isActive

  return (
    <div
      data-component="active-session"
      data-kind="arithmetic"
      data-presentation={presentation}
      data-status={isPaused ? 'paused' : 'active'}
      data-phase={phase.phase}
      data-level={level}
      {...Object.fromEntries(
        Object.entries(dataAttributes ?? {}).map(([name, value]) => [`data-${name}`, value])
      )}
      className={css({
        display: 'flex',
        flexDirection: 'column',
        gap: { base: '0.75rem', md: '1rem' },
        padding: { base: '0.5rem', md: '1rem' },
        maxWidth: '600px',
        margin: '0 auto',
        height: '100%',
        overflow: 'hidden',
      })}
    >
      <div
        data-section="problem-area"
        className={css({
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: { base: '0.75rem', md: '1rem' },
          flex: '1 1 100%',
          minHeight: 0,
          minWidth: 0,
          padding: { base: '1rem', md: '1.5rem 2rem' },
          backgroundColor: isDark ? 'gray.800' : 'white',
          borderRadius: '16px',
          boxShadow: 'md',
          overflow: 'hidden',
        })}
      >
        {/* The shell's do-over banner */}
        {banner}

        {inRetry && (
          <div
            data-element="retry-indicator"
            data-round={round}
            className={css({
              padding: '0.25rem 0.75rem',
              borderRadius: '20px',
              fontSize: '0.75rem',
              fontWeight: 'bold',
              textTransform: 'uppercase',
              backgroundColor: isDark ? 'red.900' : 'red.100',
              color: isDark ? 'red.200' : 'red.700',
              border: '1px solid',
              borderColor: isDark ? 'red.700' : 'red.300',
            })}
          >
            Retry {round}/2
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
              alignItems: 'center',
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
              >
                <PacedAnswerBox
                  text={outgoingAttempt.userAnswer}
                  verdict={outgoingAttempt.result}
                  focused={false}
                  isDark={isDark}
                  element={answerElement}
                />
                {/* The feedback stays with the outgoing item: its settled verdict (G12) */}
                <SlideOffFeedback
                  result={outgoingAttempt.result}
                  correctAnswer={outgoingAttempt.problem.answer}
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
              data-correct-answer={attempt.problem.answer}
              data-terms={attempt.problem.terms.length}
              style={{ opacity: track.activeOpacity }}
              className={css({
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '0.75rem',
              })}
            >
              {cover ??
                (done ? (
                  <PacedAnswerBox
                    text={attempt.userAnswer}
                    verdict={settled}
                    focused={canAcceptInput}
                    isDark={isDark}
                    element={answerElement}
                  />
                ) : (
                  card
                ))}
            </animated.div>
          </animated.div>
        </div>

        {/* The feedback, as arithmetic's: only for a wrong answer */}
        {showFeedback && settled === 'incorrect' && (
          <PracticeFeedback
            isCorrect={false}
            correctAnswer={attempt.problem.answer}
            showCorrectAnswer={showAnswer}
          />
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
      </div>

      {answering && showInputArea && !isPaused && (
        <div data-section="input-area" className={css({ flexShrink: 0 })}>
          {!showOnScreenKeypad && (
            <div
              className={css({
                display: 'flex',
                justifyContent: 'center',
                marginBottom: '0.75rem',
                minHeight: '48px',
              })}
            >
              <button
                type="button"
                data-action="submit"
                onClick={handleSubmit}
                disabled={!canAcceptInput || isSubmitting || attempt.userAnswer.length === 0}
                className={css({
                  padding: '0.75rem 2rem',
                  fontSize: '1.125rem',
                  fontWeight: 'bold',
                  borderRadius: '8px',
                  border: 'none',
                  cursor: 'pointer',
                  backgroundColor: 'blue.500',
                  color: 'white',
                  _hover: { backgroundColor: 'blue.600' },
                  _disabled: {
                    cursor: 'not-allowed',
                    backgroundColor: isDark ? 'gray.700' : 'gray.300',
                    color: isDark ? 'gray.400' : 'gray.500',
                  },
                })}
              >
                Submit
              </button>
            </div>
          )}
          {showOnScreenKeypad && (
            <NumericKeypad
              onDigit={handleDigit}
              onBackspace={handleBackspace}
              onSubmit={handleSubmit}
              disabled={isSubmitting}
              currentValue={attempt.userAnswer}
              showSubmitButton
            />
          )}
        </div>
      )}

      {debug && answering && (
        <DebugOverlay
          correctAnswer={attempt.problem.answer}
          partIndex={attempt.partIndex}
          slotIndex={attempt.slotIndex}
          partType={presentation}
          purpose="focus"
          onSubmitCorrect={() => debugSubmit(attempt.problem.answer)}
          onSubmitWrong={() => debugSubmit(attempt.problem.answer + 1)}
        />
      )}

      {/* The shell's overlays: the pause modal, the round interlude */}
      {overlays}
    </div>
  )
}
