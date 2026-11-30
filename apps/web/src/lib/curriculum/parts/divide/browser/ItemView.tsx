'use client'

/**
 * Divide's item view (multiply-divide §7.3, §8, §10; pictures 2–5): the
 * division very large in the card, the quotient box and, from level 2, `r`
 * and the remainder box. Digits go to the box in focus; Enter in the
 * quotient box moves to the remainder box, Enter there (or ✓) submits; an
 * empty remainder is 0; tapping a box focuses it. The answer sent is always
 * `{ quotient, remainder }`. The screen checks at once for display; the
 * verdict and the slip stored are the server's (the shell's submit).
 *
 * A wrong answer names its slip on the feedback card. On a retry round the
 * item comes back under "Last time: …" (the slip the server stored) with
 * "Show me", which opens the worked steps (`StepHelp`) in the item's place.
 * The kind's own idle pause (§10): no key, tap or help step for
 * `max(90 s, 3 × secondsPerItem)` while the item shows pauses the session.
 *
 * The frame is the other kinds': the problem card, the slide to the next
 * item, the retry badge, the feedback, the note slot, the keypad.
 */

import { animated, useSpring } from '@react-spring/web'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { DebugOverlay } from '@/components/practice/DebugOverlay'
import { NumericKeypad } from '@/components/practice/input/NumericKeypad'
import { useHasPhysicalKeyboard } from '@/components/practice/input/useDeviceDetection'
import type { ItemViewProps, TryRecordParts } from '@/components/practice/session/sessionKind'
import { StepHelp } from '@/components/practice/session/StepHelp'
import { SorobanProblemArea } from '../../soroban/browser/ProblemArea'
import { useTheme } from '@/contexts/ThemeContext'
import type { GeneratedProblem, SessionPlan } from '@/db/schema/session-plans'
import { css } from '../../../../../../styled-system/css'
import {
  DIVIDE_KIND,
  DIVIDE_PRESENTATION,
  type DivideAnswer,
  type DivideProblem,
  divideAnswerOf,
  divideContentOf,
  divideLine,
  dividePayloadSaid,
  dividePayloadSlip,
  divideWorkedOf,
  MAX_ANSWER_DIGITS,
} from '../content'
import { lastTimeLine, REMAINDER_NOTE, SHOW_ME, slipLineOf } from '../copy'
import { divideIdleMs } from '../levels'
import { DivideFeedback, divideFeedbackOf } from './Feedback'
import { DivideAnswerBoxes, DivideProblemLine } from './Problem'
import type { DivideAttempt, DivideBox, DivideOutgoing, DivideTryItem } from './types'

export type DivideItemViewProps = ItemViewProps<
  DivideTryItem,
  DivideAttempt,
  DivideOutgoing,
  never,
  DivideAnswer
>

/** Whether the page is visible: a hidden tab holds the idle pause */
function useDocumentVisible(): boolean {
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

/** A key sent to something that takes typing: a field, a list or editable text */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (
    target.isContentEditable ||
    target.closest('[contenteditable]:not([contenteditable="false"])')
  )
    return true
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

const QUOTIENT_TEXT = new RegExp(`^\\d{1,${MAX_ANSWER_DIGITS}}$`)
const REMAINDER_TEXT = new RegExp(`^\\d{0,${MAX_ANSWER_DIGITS}}$`)

/**
 * The answer the boxes hold (§7.3): an empty remainder is 0, a leading zero
 * reads as the number; null when there is none to send (an empty quotient,
 * anything but digits, or more digits than a box takes)
 */
export function answerOfBoxes(
  at: Pick<DivideAttempt, 'quotient' | 'remainder'>
): DivideAnswer | null {
  if (!QUOTIENT_TEXT.test(at.quotient) || !REMAINDER_TEXT.test(at.remainder)) return null
  return {
    quotient: Number(at.quotient),
    remainder: at.remainder === '' ? 0 : Number(at.remainder),
  }
}

/**
 * The line the item comes back under (DV7): the slip the server stored on
 * this item's last try in its part; null when it named none
 */
export function lastTimeOf(
  plan: Pick<SessionPlan, 'results'>,
  partNumber: number,
  itemId: string,
  problem: DivideProblem
): string | null {
  for (let i = plan.results.length - 1; i >= 0; i--) {
    const r = plan.results[i] as (typeof plan.results)[number] & { itemId?: string }
    if (r.partNumber !== partNumber || (r.itemId ?? r.slotId) !== itemId) continue
    const said = dividePayloadSaid(r.payload)
    const line = said ? slipLineOf(dividePayloadSlip(r.payload), problem, said) : null
    return line ? lastTimeLine(line) : null
  }
  return null
}

export function DivideItemView({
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
}: DivideItemViewProps) {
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
  const content = part ? divideContentOf(part) : null
  const level = content?.level ?? 1
  const showRemainder = content?.showRemainder ?? false

  // The shell's timing guard caps a try at the kind's own idle pause (§10):
  // a long division is meant to take a minute, past arithmetic's threshold
  const capMs = divideIdleMs(level)

  const visible = useDocumentVisible()
  const listening =
    showing && visible && canAcceptInput && !isSubmitting && phase.phase === 'inputting'

  // The help, open on one try
  const tryId = attempt?.tryId
  const [helpFor, setHelpFor] = useState<string | null>(null)
  const helpOpen = helpFor !== null && helpFor === tryId
  const problem = attempt?.item
  const worked = useMemo(() => (problem ? divideWorkedOf(problem, level) : null), [problem, level])

  // Every key, tap and help step restarts the idle pause (§10)
  const [touched, setTouched] = useState(0)
  const touch = useCallback(() => setTouched((n) => n + 1), [])

  const edit = useCallback(
    (next: (at: DivideAttempt) => DivideAttempt) => {
      setPhase((prev) =>
        prev.phase === 'inputting' ? { phase: 'inputting', attempt: next(prev.attempt) } : prev
      )
    },
    [setPhase]
  )

  const recordOf = useCallback(
    (at: DivideAttempt, answer: DivideAnswer, isCorrect: boolean, parts: TryRecordParts) => ({
      tryId: at.tryId,
      partIndex: at.partIndex,
      slotId: at.itemId,
      slotIndex: at.itemIndex,
      // The round tells the server a resubmit from the next try of the same item
      epochNumber: at.round,
      // No arithmetic problem: the server builds this try's snapshot (`snapshotOf`)
      problem: undefined as unknown as GeneratedProblem,
      // The wire's answer (`envelopeOfScreenTry` sends `studentAnswer`): the
      // pair; the server stores the quotient here and the pair in the payload
      studentAnswer: answer as unknown as number,
      // The screen's own check, for display; never sent (K4, A15)
      isCorrect,
      ...parts.timing,
      hiddenTimeExcludedMs: parts.hiddenTimeExcludedMs,
      skillsExercised: [],
      usedOnScreenAbacus: false,
      incorrectAttempts: 0,
      hadHelp: at.helped === true,
      ...(at.helped ? { helpTrigger: 'manual' as const } : {}),
      payload: {
        kind: DIVIDE_KIND,
        presentation: DIVIDE_PRESENTATION,
        ...(at.helped ? { help: true } : {}),
      },
    }),
    []
  )

  const submitAttempt = useCallback(
    (at: DivideAttempt) => {
      const answer = answerOfBoxes(at)
      if (!answer) return
      void channel.submit(at, {
        answer,
        capMs,
        onVerdict: () => {},
        resultOf: ({ isCorrect, ...parts }) => recordOf(at, answer, isCorrect, parts),
      })
    },
    [channel, capMs, recordOf]
  )

  const handleDigit = useCallback(
    (digit: string) => {
      if (!listening || helpOpen) return
      touch()
      edit((at) => {
        const box = showRemainder ? at.focus : 'quotient'
        const text = at[box]
        if (text.length >= MAX_ANSWER_DIGITS) return at
        // A leading 0 is replaced, as a calculator does
        return { ...at, focus: box, [box]: text === '0' ? digit : text + digit }
      })
    },
    [listening, helpOpen, touch, edit, showRemainder]
  )

  const handleBackspace = useCallback(() => {
    if (!listening || helpOpen) return
    touch()
    edit((at) => {
      const box = showRemainder ? at.focus : 'quotient'
      // An empty remainder box steps back to the quotient
      if (box === 'remainder' && at.remainder === '') return { ...at, focus: 'quotient' }
      return { ...at, [box]: at[box].slice(0, -1) }
    })
  }, [listening, helpOpen, touch, edit, showRemainder])

  // Enter: from the quotient box to the remainder box; from there, submit
  const handleEnter = useCallback(() => {
    if (!listening || helpOpen || phase.phase !== 'inputting') return
    touch()
    const at = phase.attempt
    // Nothing in the quotient: stay there, nothing else
    if (at.quotient === '') {
      if (at.focus !== 'quotient') edit((a) => ({ ...a, focus: 'quotient' }))
      return
    }
    if (showRemainder && at.focus === 'quotient') {
      edit((a) => ({ ...a, focus: 'remainder' }))
      return
    }
    submitAttempt(at)
  }, [listening, helpOpen, phase, touch, showRemainder, edit, submitAttempt])

  // Tab and Shift+Tab move between the two boxes; past them, the page's own order
  const handleTab = useCallback(
    (back: boolean): boolean => {
      if (!listening || helpOpen || !showRemainder || phase.phase !== 'inputting') return false
      const from = phase.attempt.focus
      const to: DivideBox | null =
        !back && from === 'quotient'
          ? 'remainder'
          : back && from === 'remainder'
            ? 'quotient'
            : null
      if (!to) return false
      touch()
      edit((a) => ({ ...a, focus: to }))
      return true
    },
    [listening, helpOpen, showRemainder, phase, touch, edit]
  )

  // The Submit button (a physical keyboard's screen) submits from either
  // box; the keypad's ✓ is Enter, as the keypad has no other
  const handleCheck = useCallback(() => {
    if (!listening || helpOpen || phase.phase !== 'inputting') return
    touch()
    // Nothing in the quotient: stay there, nothing else (as Enter)
    if (phase.attempt.quotient === '') {
      if (phase.attempt.focus !== 'quotient') edit((a) => ({ ...a, focus: 'quotient' }))
      return
    }
    submitAttempt(phase.attempt)
  }, [listening, helpOpen, phase, touch, edit, submitAttempt])

  const focusBox = useCallback(
    (box: DivideBox) => {
      if (!listening || helpOpen) return
      touch()
      edit((at) => ({ ...at, focus: box }))
    },
    [listening, helpOpen, touch, edit]
  )

  const openHelp = useCallback(() => {
    if (!tryId || !worked) return
    touch()
    // Opening it marks the try as helped (§7.2): `hadHelp`, trigger manual
    edit((at) => ({ ...at, helped: true }))
    setHelpFor(tryId)
  }, [tryId, worked, touch, edit])

  const hasPhysicalKeyboard = useHasPhysicalKeyboard()
  // Once the keypad was shown it stays (as the other kinds')
  const keypadWasShownRef = useRef(false)
  if (hasPhysicalKeyboard === false) keypadWasShownRef.current = true
  const showOnScreenKeypad = hasPhysicalKeyboard === false || keypadWasShownRef.current

  // A physical keyboard: digits, Backspace, Enter. Listened for until the
  // device is known to have none; the help takes its own keys while open
  useEffect(() => {
    if (hasPhysicalKeyboard === false || !listening || helpOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      // A digit typed into a field (a teacher's note, the debug panel) is not an answer
      if (isTypingTarget(e.target)) return
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault()
        handleBackspace()
      } else if (e.key === 'Enter') {
        e.preventDefault()
        handleEnter()
      } else if (e.key === 'Tab') {
        if (handleTab(e.shiftKey)) e.preventDefault()
      } else if (/^[0-9]$/.test(e.key)) {
        handleDigit(e.key)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [
    hasPhysicalKeyboard,
    listening,
    helpOpen,
    handleBackspace,
    handleEnter,
    handleTab,
    handleDigit,
  ])

  // The slip the server stored on this try, once its row is in the plan: on
  // the attempt, so the watcher's broadcast carries the server's, not ours
  const storedRow = useMemo(() => {
    if (!tryId) return null
    const row = plan.results.find((r) => (r as { tryId?: string }).tryId === tryId)
    return row ? { slip: dividePayloadSlip(row.payload) } : null
  }, [plan.results, tryId])
  useEffect(() => {
    if (!storedRow) return
    setPhase((prev) =>
      prev.phase === 'showingFeedback' &&
      prev.attempt.tryId === tryId &&
      prev.attempt.stored === undefined
        ? { ...prev, attempt: { ...prev.attempt, stored: storedRow } }
        : prev
    )
  }, [storedRow, tryId, setPhase])

  // The idle pause (§10): while the item shows and the tab is visible, no
  // key, tap or help step for `divideIdleMs(level)` pauses the session; a
  // resume starts it again
  const [resumed, setResumed] = useState(0)
  handle.current = { onResumed: () => setResumed((n) => n + 1) }
  const idleMs = divideIdleMs(level)
  const idleArmed = Boolean(tryId) && showing && visible && canAcceptInput && !isPaused
  useEffect(() => {
    if (!idleArmed) return
    const timer = setTimeout(() => {
      channel.pause({ pausedAt: new Date(), reason: 'auto-timeout' })
    }, idleMs)
    return () => clearTimeout(timer)
  }, [idleArmed, idleMs, tryId, touched, resumed, channel])

  // The slide to the next item, as the other kinds': the shell sets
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

  // Debug: submit the right answer or a wrong one, for automated tests (`?debug=1`)
  const debugSubmit = useCallback(
    (answer: DivideAnswer) => {
      if (phase.phase !== 'inputting') return
      const at: DivideAttempt = {
        ...phase.attempt,
        quotient: String(answer.quotient),
        remainder: String(answer.remainder),
      }
      flushSync(() => setPhase({ phase: 'inputting', attempt: at }))
      submitAttempt(at)
    },
    [phase, setPhase, submitAttempt]
  )

  if (hidden || !part || !attempt || !content) return null

  const settled = phase.phase === 'showingFeedback' ? phase.result : undefined
  const showAnswer = feedback?.showAnswer ?? true
  const inRetry = attempt.round > 0 && !redo?.isActive
  const right = divideAnswerOf(attempt.item)
  const lastTime = inRetry ? lastTimeOf(plan, part.partNumber, attempt.itemId, attempt.item) : null
  // What a screen reader hears when the verdict shows (a polite live region)
  const said = answerOfBoxes(attempt)
  const announced =
    settled === 'correct'
      ? 'Correct!'
      : settled === 'incorrect' && showFeedback
        ? (() => {
            const { head, line } = divideFeedbackOf(attempt.item, said, showAnswer, showRemainder)
            return line ? `${head} ${line}` : head
          })()
        : ''
  // DV5: once a part, at level 2, on its first item
  const remainderNote =
    level === 2 && attempt.itemIndex === 0 && attempt.round === 0 && !redo?.isActive

  return (
    <div
      data-component="active-session"
      data-kind={DIVIDE_KIND}
      data-status={isPaused ? 'paused' : 'active'}
      data-phase={phase.phase}
      data-level={level}
      data-listening={listening}
      className={css({
        display: 'flex',
        flexDirection: 'column',
        gap: { base: '0.75rem', md: '1rem' },
        padding: { base: '0.5rem', md: '1rem' },
        // Tighter on a short screen, with the area's own gaps below (Gitea #51)
        '@media (max-height: 600px)': { gap: '0.25rem', padding: '0.25rem' },
        maxWidth: '600px',
        margin: '0 auto',
        height: '100%',
        overflow: 'hidden',
      })}
    >
      <SorobanProblemArea
        helpOpen={helpOpen && worked !== null}
        isDark={isDark}
        // Tighter on a short screen, so Show me is in view at 375 x 548 (type and tap targets keep their size)
        className={css({
          gap: { base: '1.5rem', md: '2rem' },
          '@media (max-height: 600px)': { gap: '0.25rem' },
        })}
      >
        {/* The shell's do-over banner */}
        {banner}

        {helpOpen && worked ? (
          <StepHelp
            worked={worked}
            heading={divideLine(attempt.item)}
            onClose={() => {
              touch()
              setHelpFor(null)
            }}
            onStep={touch}
          />
        ) : (
          <>
            {inRetry && (
              <div
                data-element="retry-indicator"
                data-round={attempt.round}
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
                Retry {attempt.round}/2
              </div>
            )}

            {lastTime && (
              <div
                data-element="divide-last-time"
                className={css({
                  maxWidth: '26rem',
                  textAlign: 'center',
                  fontSize: '1rem',
                  // Picture 4: the line sits well clear of the problem (less so
                  // on a short screen, so Show me stays in view at 375 x 548)
                  marginBottom: { base: '1.25rem', md: '1.5rem' },
                  '@media (max-height: 600px)': { marginBottom: '0.5rem' },
                  color: isDark ? 'gray.400' : 'gray.600',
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
                    style={{ opacity: track.outgoingOpacity, marginRight: '2rem' }}
                    className={css({
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: { base: '1.5rem', md: '2rem' },
                      '@media (max-height: 600px)': { gap: '0.25rem' },
                    })}
                  >
                    <DivideProblemLine
                      problem={outgoingAttempt.attempt.item}
                      isDark={isDark}
                      size="item"
                    />
                    <DivideAnswerBoxes
                      quotient={outgoingAttempt.attempt.quotient}
                      remainder={outgoingAttempt.attempt.remainder}
                      showRemainder={showRemainder}
                      focus={null}
                      verdict={outgoingAttempt.result}
                      isDark={isDark}
                      size="item"
                    />
                  </animated.div>
                )}

                <animated.div
                  data-element="problem-container"
                  data-item-id={attempt.itemId}
                  data-correct-answer={`${right.quotient} r ${right.remainder}`}
                  style={{ opacity: track.activeOpacity }}
                  className={css({
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: { base: '1.5rem', md: '2rem' },
                    '@media (max-height: 600px)': { gap: '0.25rem' },
                  })}
                >
                  <DivideProblemLine problem={attempt.item} isDark={isDark} size="item" />
                  <DivideAnswerBoxes
                    quotient={attempt.quotient}
                    remainder={attempt.remainder}
                    showRemainder={showRemainder}
                    focus={settled ? null : listening ? attempt.focus : null}
                    verdict={settled}
                    isDark={isDark}
                    size="item"
                    onFocus={focusBox}
                  />
                </animated.div>
              </animated.div>
            </div>

            <output
              data-element="divide-announce"
              aria-live="polite"
              className={css({
                position: 'absolute',
                width: '1px',
                height: '1px',
                overflow: 'hidden',
                clip: 'rect(0 0 0 0)',
                whiteSpace: 'nowrap',
              })}
            >
              {announced}
            </output>

            {/* A wrong answer names its slip; no button on the card */}
            {showFeedback && settled === 'incorrect' && (
              <DivideFeedback
                problem={attempt.item}
                said={said}
                showAnswer={showAnswer}
                showRemainder={showRemainder}
                isDark={isDark}
              />
            )}

            {inRetry && !settled && worked && (
              <button
                type="button"
                data-action="divide-show-me"
                onClick={openHelp}
                disabled={!listening}
                className={css({
                  minWidth: '10.5rem',
                  padding: '0.75rem 2rem',
                  borderRadius: '999px',
                  border: '2px solid',
                  borderColor: isDark ? 'blue.400' : 'blue.500',
                  backgroundColor: 'transparent',
                  color: isDark ? 'blue.300' : 'blue.500',
                  fontSize: '1.5rem',
                  fontWeight: 'bold',
                  cursor: 'pointer',
                  _disabled: { opacity: 0.5, cursor: 'not-allowed' },
                })}
              >
                {SHOW_ME}
              </button>
            )}

            {(note || remainderNote) && (
              <div
                data-element="session-note-slot"
                className={css({
                  display: 'flex',
                  justifyContent: 'center',
                  maxWidth: '100%',
                  marginTop: '8px',
                })}
              >
                {note ?? (
                  <span
                    data-element="divide-remainder-note"
                    className={css({ fontSize: '1rem', color: isDark ? 'gray.400' : 'gray.600' })}
                  >
                    {REMAINDER_NOTE}
                  </span>
                )}
              </div>
            )}
          </>
        )}
      </SorobanProblemArea>

      {showInputArea && !isPaused && !helpOpen && (
        <div data-section="input-area" className={css({ flexShrink: 0 })}>
          {showOnScreenKeypad ? (
            <NumericKeypad
              onDigit={handleDigit}
              onBackspace={handleBackspace}
              onSubmit={handleEnter}
              disabled={!listening}
              showSubmitButton
            />
          ) : (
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
                onClick={handleCheck}
                disabled={!listening || attempt.quotient.length === 0}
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
        </div>
      )}

      {debug && (
        <DebugOverlay
          correctAnswer={right.quotient}
          partIndex={attempt.partIndex}
          slotIndex={attempt.itemIndex}
          partType={DIVIDE_KIND}
          purpose="focus"
          onSubmitCorrect={() => debugSubmit(right)}
          onSubmitWrong={() =>
            debugSubmit({ quotient: right.quotient + 1, remainder: right.remainder })
          }
        />
      )}

      {/* The shell's overlays: the pause modal, the round interlude */}
      {overlays}
    </div>
  )
}
