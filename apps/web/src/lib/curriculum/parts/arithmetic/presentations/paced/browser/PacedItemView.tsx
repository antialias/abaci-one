'use client'

/**
 * The item view of a paced presentation (Flash K8, Listening K10):
 * arithmetic's card, on which the presentation runs its own sequence (the
 * flash, the spoken numbers), then the answer box, typed on the answer
 * pad (A40, dimmed while the sequence runs); the feedback as arithmetic's. Digits wait for the sequence
 * to end, and the answer's clock starts where it ended. The screen checks
 * at once for display; the verdict stored is the server's (the shell's
 * submit). No help, no auto-pause (`autoPause` false).
 *
 * The frame is arithmetic's: the problem card, the slide to the next item,
 * the retry badge, the feedback line, the note slot. The
 * presentation hands it what runs on the card (`run`, `card`) and, for a
 * card that must come first (Listening's tap), `cover`.
 */

import { animated, useSpring } from '@react-spring/web'
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { calculateAutoPauseInfo } from '@/components/practice/autoPauseCalculator'
import { DebugOverlay } from '@/components/practice/DebugOverlay'
import { FocusLightLayers } from '@/components/practice/focus-light/FocusLightLayers'
import { ShrugButton } from '@/components/practice/give-up/ShrugButton'
import { useShrugMoments } from '@/components/practice/give-up/useShrugMoments'
import {
  abacusColumnsOf,
  typedAbacus,
  useAnswerPad,
} from '@/components/practice/input/answerPadBinding'
import { isTypingTarget } from '@/components/practice/input/isTypingTarget'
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
  /**
   * Watch again (Flash, A43): a button left of the answer, once the sequence
   * is done and while the item takes input; a tap plays the sequence again.
   * Absent: no button (Listening)
   */
  again?: { onAgain: () => void }
  /**
   * Give up (Flash, A48): the shrugging button on the answer's right, shown
   * and live as Watch again is. A tap records the try as given up (a skip,
   * its payload saying `gaveUp`; the server judges it wrong) and shows the
   * total calmly. With it, an empty ✓ plays the sequence again when Watch
   * again was not used on the item (`againUsed`) and gives up after.
   * Absent: no button, and an empty ✓ does nothing (Listening)
   */
  giveUp?: { againUsed: boolean }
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
  showing,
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
  again,
  giveUp,
  stalled,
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
  // The beads set the answer off the keys: the try's record of its digits
  // goes (A51), as on arithmetic's own pad
  const setAnswerOffKeys = useCallback(
    (typed: string) => {
      setPhase((prev) => {
        if (prev.phase !== 'inputting' || !prev.attempt.flash?.done) return prev
        const { entry: _dropped, ...rest } = prev.attempt
        return { phase: 'inputting', attempt: { ...rest, userAnswer: typed } }
      })
    },
    [setPhase]
  )
  // An erasure is counted on the try's record of its digits (A51); this pad
  // never refuses a digit, so that record's refusals stay empty
  const handleBackspace = useCallback(() => {
    setPhase((prev) => {
      if (prev.phase !== 'inputting' || !prev.attempt.flash?.done) return prev
      const at = prev.attempt
      if (at.userAnswer.length === 0) return prev
      return {
        phase: 'inputting',
        attempt: {
          ...at,
          userAnswer: at.userAnswer.slice(0, -1),
          ...(at.entry ? { entry: { ...at.entry, backspaces: at.entry.backspaces + 1 } } : {}),
        },
      }
    })
  }, [setPhase])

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
            ...(at.entry ? { entry: at.entry } : {}),
          },
        }),
      })
    },
    [channel, capMs, plan.parts, presentation, level, pacing, observed]
  )

  // Give up (A48): the try is recorded as a skip that says so, the total
  // shown in the box; the shell paces the next item as a wrong answer's
  const [gaveUpOf, setGaveUpOf] = useState<string | null>(null)
  const giveUpNow = useCallback(() => {
    if (!giveUp || phase.phase !== 'inputting') return
    const at = phase.attempt
    if (!at.flash?.done) return
    const replayCount = at.flash.replays
    setGaveUpOf(at.tryId)
    void channel.skip(at, {
      capMs,
      reveal: () => setAnswer(() => String(at.problem.answer)),
      resultOf: ({ timing, hiddenTimeExcludedMs }) => ({
        ...answeredProblemIdentity(plan.parts, at),
        problem: at.problem,
        // As arithmetic's skip: the answer shown is recorded
        studentAnswer: at.problem.answer,
        // The screen's own check, for display; never sent (K4, A15)
        isCorrect: false,
        outcome: 'skipped' as const,
        ...timing,
        hiddenTimeExcludedMs,
        skillsExercised: at.problem.skillsRequired,
        usedOnScreenAbacus: false,
        incorrectAttempts: 0,
        hadHelp: true,
        helpTrigger: 'manual' as const,
        payload: {
          kind: 'arithmetic',
          presentation,
          level,
          pacing,
          ...observed,
          replays: replayCount,
          gaveUp: true,
          ...(at.entry ? { entry: at.entry } : {}),
        },
      }),
    })
  }, [giveUp, phase, channel, capMs, setAnswer, plan.parts, presentation, level, pacing, observed])

  // `held`: a key repeat (a held Enter), never a fresh press
  const handleSubmit = useCallback(
    (held?: boolean) => {
      if (phase.phase !== 'inputting') return
      // ✓ with nothing typed (A48): Watch again first, unless used; then give
      // up. A held key's repeats do neither: only a fresh press acts
      if (giveUp && phase.attempt.userAnswer.length === 0 && phase.attempt.flash?.done) {
        if (held === true) return
        if (!giveUp.againUsed && again) again.onAgain()
        else giveUpNow()
        return
      }
      void submitAttempt(phase.attempt)
    },
    [phase, submitAttempt, giveUp, again, giveUpNow]
  )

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

  // The answer pad (A40): bound from the start of the item, its keys dimmed
  // while the terms flash or are spoken (a Watch again's too, A43) and live
  // once the sequence is done
  const takesAnswer =
    showing && answering && showInputArea && !isPaused && canAcceptInput && !isSubmitting
  useAnswerPad(
    hidden
      ? null
      : {
          keys: 'full',
          enabled: takesAnswer,
          onDigit: handleDigit,
          onBackspace: handleBackspace,
          onSubmit: () => handleSubmit(),
          // The abacus face (A44): the beads are the answer's digits, live
          // once the sequence is done, as the keys are
          ...(attempt
            ? {
                // A bead answer is set whole, never refused: the try's
                // record of its digits goes (A51), and none is sent
                abacus: typedAbacus(
                  attempt.userAnswer,
                  setAnswerOffKeys,
                  abacusColumnsOf(attempt.problem.answer)
                ),
              }
            : {}),
        }
  )

  // A physical keyboard: digits, Backspace, Enter, once the sequence is done
  useEffect(() => {
    if (!canAcceptInput || !answering) return
    const onKeyDown = (e: KeyboardEvent) => {
      // A text field keeps its own keys (the shared rule, A40)
      if (isTypingTarget(e.target)) return
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault()
        handleBackspace()
      } else if (e.key === 'Enter') {
        e.preventDefault()
        handleSubmit(e.repeat)
      } else if (/^[0-9]$/.test(e.key)) {
        handleDigit(e.key)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [canAcceptInput, answering, handleBackspace, handleSubmit, handleDigit])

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

  // A given-up item shows its total calmly: no wrong verdict, no feedback line
  const gaveUp = gaveUpOf !== null && gaveUpOf === attempt.tryId
  const settled = phase.phase === 'showingFeedback' && !gaveUp ? phase.result : undefined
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
      data-gave-up={gaveUp ? 'true' : undefined}
      {...Object.fromEntries(
        Object.entries(dataAttributes ?? {}).map(([name, value]) => [`data-${name}`, value])
      )}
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
      <div
        data-section="problem-area"
        className={css({
          // The corner badge's box, and the size container the item's type
          // is sized from (input step 3: cqw/cqh are this card's room)
          position: 'relative',
          containerType: 'size',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          // Centred in the card; content taller than the card (a short
          // screen) scrolls from its top rather than being cut off (safe).
          // The corner badge is out of the flow, so no first-child margins
          justifyContent: 'safe center',
          gap: { base: '0.75rem', md: '1rem' },
          flex: '1 1 100%',
          minHeight: 0,
          minWidth: 0,
          padding: { base: '1rem', md: '1.5rem 2rem' },
          backgroundColor: isDark ? 'gray.800' : 'white',
          borderRadius: '16px',
          boxShadow: 'md',
          overflowX: 'hidden',
          overflowY: 'auto',
        })}
      >
        {/* The shell's do-over banner */}
        {banner}

        {inRetry && (
          <div
            data-element="retry-indicator"
            data-round={round}
            className={css({
              // In the card's top-left corner (input step 3), beside the item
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
            flexShrink: 0,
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
              <FocusLightLayers />
              {cover ??
                (done ? (
                  again ? (
                    <div
                      data-element="paced-answer-row"
                      className={css({
                        position: 'relative',
                        display: 'flex',
                        justifyContent: 'center',
                      })}
                    >
                      <PacedAnswerBox
                        text={attempt.userAnswer}
                        verdict={settled}
                        focused={canAcceptInput}
                        isDark={isDark}
                        element={answerElement}
                      />
                      {/* Watch again (A43), as Read the abacus's Again (A38.1): out
                          of the row's flow, so nothing moves when it comes and goes,
                          and on the answer's left. A picture, no word */}
                      {takesAnswer && phase.phase === 'inputting' && (
                        <WatchAgainButton isDark={isDark} onClick={again.onAgain} />
                      )}
                      {/* Give up (A48), mirrored on the answer's right; it
                          stays, not live, through a given-up item's moments */}
                      {giveUp && ((takesAnswer && phase.phase === 'inputting') || gaveUp) && (
                        <GiveUpSlot
                          isDark={isDark}
                          itemKey={attempt.tryId}
                          stalled={stalled ?? false}
                          gaveUp={gaveUp}
                          onGiveUp={giveUpNow}
                        />
                      )}
                    </div>
                  ) : (
                    <PacedAnswerBox
                      text={attempt.userAnswer}
                      verdict={settled}
                      focused={canAcceptInput}
                      isDark={isDark}
                      element={answerElement}
                    />
                  )
                ) : (
                  card
                ))}
            </animated.div>
          </animated.div>
        </div>

        {/* The feedback, as arithmetic's: only for a wrong answer */}
        {showFeedback && settled === 'incorrect' && !gaveUp && (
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

/**
 * The give-up button's place (A48): out of the row's flow on the answer's
 * right, as Watch again on its left, far enough out that the hands, which
 * reach past the body, never cover the answer
 */
function GiveUpSlot({
  isDark,
  itemKey,
  stalled,
  gaveUp,
  onGiveUp,
}: {
  isDark: boolean
  itemKey: string
  stalled: boolean
  gaveUp: boolean
  onGiveUp: () => void
}) {
  const pose = useShrugMoments({ itemKey, stalled, gaveUp })
  return (
    <div
      data-element="give-up-slot"
      className={css({
        position: 'absolute',
        left: '100%',
        top: '50%',
        transform: 'translateY(-50%)',
        marginLeft: '34px',
      })}
    >
      <ShrugButton pose={pose} isDark={isDark} onClick={onGiveUp} disabled={gaveUp} />
    </div>
  )
}

/** The Watch again button (A43): a replay arrow, no word, a 48 px target */
function WatchAgainButton({ isDark, onClick }: { isDark: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      data-action="flash-again"
      aria-label="Watch again"
      onClick={onClick}
      className={css({
        position: 'absolute',
        right: '100%',
        top: '50%',
        transform: 'translateY(-50%)',
        marginRight: '0.5rem',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        minWidth: '48px',
        minHeight: '48px',
        padding: '0.5rem',
        borderRadius: '12px',
        border: '2px solid',
        borderColor: isDark ? 'blue.400' : 'blue.500',
        backgroundColor: isDark ? 'blue.900' : 'blue.50',
        color: isDark ? 'blue.100' : 'blue.700',
        cursor: 'pointer',
        _hover: { backgroundColor: isDark ? 'blue.800' : 'blue.100' },
      })}
    >
      <svg
        aria-hidden="true"
        focusable="false"
        width="28"
        height="28"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {/* ↻: an open circle, clockwise, its arrowhead at the top */}
        <path d="M20 12a8 8 0 1 1-2.34-5.66" />
        <path d="M20 4v5h-5" />
      </svg>
    </button>
  )
}
