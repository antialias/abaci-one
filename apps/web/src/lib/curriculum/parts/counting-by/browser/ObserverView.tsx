'use client'

/**
 * Counting by's observer view (counting by CB7, A39 D11): the same trail as
 * the kid's screen, in step: the digits typed, the marker of the last
 * check-in on the way, the start's picture, the verdict, and a wrong
 * stretch held until the kid's tick. The broadcast is the shared
 * `BroadcastState`: the stretch's start and terms as `currentProblem.terms`
 * (`itemFacts`' operands), the expected value as its `answer`; the live
 * phase rides in `presentationState`.
 *
 * Mixed bundles: a kid's tab before A39 sends the stages `gate`, `prompt`,
 * `entry`, `timed`, `timed-on` and `timed-off` and none of A39's fields; this
 * view draws them as the trail (the gate as the start's picture, the box's
 * digits once it opened, the marker at an on-the-way check-in). A watcher
 * before A39 reads this tab's broadcast as `gate` and `entry` (types.ts).
 */

import type { ObserverViewProps } from '@/components/practice/session/sessionKind'
import type { BroadcastState } from '@/components/practice/session/types'
import { css } from '../../../../../../styled-system/css'
import { placeOnChain } from '../chain'
import type { ChainRun, CountingItem, Cue } from '../content'
import { beyondOf } from './stretch'
import { Trail, type TrailState } from './Trail'
import type { CountingLiveState, HeldOnTheWire, WireStage } from './types'
import { grownLineWords, heldLineWords } from './words'

const STAGES = new Set<WireStage>(['gate', 'prompt', 'entry', 'timed', 'timed-on', 'timed-off'])

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)

function pipsOf(value: unknown): { labels: number[]; at: number } | undefined {
  const p = value as { labels?: unknown; at?: unknown } | null | undefined
  if (!p || !Array.isArray(p.labels) || !p.labels.every(isInt) || !isInt(p.at)) return undefined
  return { labels: p.labels as number[], at: p.at }
}

function heldOf(value: unknown): HeldOnTheWire | undefined {
  const h = value as Record<string, unknown> | null | undefined
  if (!h || !isInt(h.startValue) || !isInt(h.typed)) return undefined
  if (!Array.isArray(h.terms) || h.terms.length === 0 || !h.terms.every(isInt)) return undefined
  const pips = pipsOf(h.pips)
  return {
    startValue: h.startValue,
    terms: h.terms as number[],
    typed: h.typed,
    ...(pips ? { pips } : {}),
  }
}

/** The live state a broadcast carries, checked; null when it holds none */
export function countingLiveOf(value: unknown): CountingLiveState | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const cue = v.cue as Partial<Cue> | null | undefined
  const cueOk =
    !!cue &&
    ((cue.cue === 'pass' && typeof (cue as { target?: unknown }).target === 'number') ||
      (cue.cue === 'count' && typeof (cue as { n?: unknown }).n === 'number'))
  if (!cueOk || typeof v.startValue !== 'number') return null
  const last = v.lastTimed as { value?: unknown; on?: unknown } | undefined
  const pips = pipsOf(v.pips)
  const held = heldOf(v.held)
  return {
    cue: cue as Cue,
    startValue: v.startValue,
    timed: typeof v.timed === 'number' ? v.timed : 0,
    ...(last && typeof last.value === 'number' && typeof last.on === 'boolean'
      ? { lastTimed: { value: last.value, on: last.on } }
      : {}),
    ...(STAGES.has(v.stage as WireStage) ? { stage: v.stage as WireStage } : {}),
    ...(typeof v.picture === 'boolean' ? { picture: v.picture } : {}),
    ...(isInt(v.columns) && v.columns >= 1 && v.columns <= 9 ? { columns: v.columns } : {}),
    ...(pips ? { pips } : {}),
    ...(held ? { held } : {}),
    ...(v.ends === true ? { ends: true } : {}),
  }
}

/**
 * A stretch rebuilt from its start and terms: a running sum's terms are
 * its numbers (`from + 1` … `count`), a same-step chain's are its step
 */
export function stretchOfTerms(
  startValue: number,
  terms: readonly number[]
): { run: ChainRun; item: CountingItem } | null {
  if (terms.length === 0 || terms.some((t) => !Number.isInteger(t) || t === 0)) return null
  const direction = terms[0] < 0 ? 'down' : 'up'
  const sign = direction === 'down' ? -1 : 1
  const running = terms.length > 1 && Math.abs(terms[1]) !== Math.abs(terms[0])
  if (running) {
    const from = Math.abs(terms[0]) - 1
    const count = from + terms.length
    return {
      run: {
        chain: { shape: 'running' },
        direction,
        start: startValue - (sign * from * (from + 1)) / 2,
      },
      item: { itemId: '', run: 0, from, count, cue: { cue: 'count', n: count } },
    }
  }
  return {
    run: { chain: { shape: 'same', step: Math.abs(terms[0]) }, direction, start: startValue },
    item: { itemId: '', run: 0, from: 0, count: terms.length, cue: { cue: 'count', n: 0 } },
  }
}

/**
 * The stretch a broadcast names, rebuilt from its terms (and an old tab's
 * cue, which tells a running sum of one term): the run from the stretch's
 * start, and the item
 */
export function observedStretchOf(
  state: Pick<BroadcastState, 'currentProblem' | 'presentationState'>
): { run: ChainRun; item: CountingItem; live: CountingLiveState } | null {
  const live = countingLiveOf(state.presentationState)
  const terms = state.currentProblem.terms.slice(1)
  if (!live) return null
  if (live.cue.cue === 'count' && terms.length > 0 && terms.every(Number.isInteger)) {
    const count = live.cue.n
    const from = count - terms.length
    if (from < 0) return null
    const sign = terms[0] < 0 ? -1 : 1
    return {
      run: {
        chain: { shape: 'running' },
        direction: sign < 0 ? 'down' : 'up',
        start: live.startValue - (sign * from * (from + 1)) / 2,
      },
      item: { itemId: '', run: 0, from, count, cue: live.cue },
      live,
    }
  }
  const stretch = stretchOfTerms(live.startValue, terms)
  return stretch ? { ...stretch, live } : null
}

/** The values at each stop of a stretch: its start, then each term added */
function valuesOfTerms(startValue: number, terms: readonly number[]): number[] {
  const values = [startValue]
  for (const t of terms) values.push(values[values.length - 1] + t)
  return values
}

/** The pictures' rods when the tab sent none: the stretch's widest value, at least 2 */
const columnsOfValues = (values: readonly number[]) =>
  Math.max(2, ...values.map((v) => String(Math.abs(v)).length))

export function CountingObserverView({ state, isDark, aside, itemRef, note }: ObserverViewProps) {
  const stretch = observedStretchOf(state)
  const verdict = state.isCorrect === null ? undefined : state.isCorrect ? 'correct' : 'incorrect'
  const judged = state.phase === 'feedback' && verdict !== undefined
  const live = stretch?.live
  const stage = live?.stage ?? 'entry'
  const typed = state.studentAnswer

  let grown = ''
  let drawing = null
  if (stretch && live) {
    const terms = state.currentProblem.terms.slice(1)
    const values = valuesOfTerms(live.startValue, terms)
    const columns = live.columns ?? columnsOfValues(values)
    const running = stretch.run.chain.shape === 'running'
    const held = !judged && stage === 'gate' ? live.held : undefined
    const heldStretch = held ? stretchOfTerms(held.startValue, held.terms) : null
    if (held && heldStretch) {
      // The stretch before, held on its wrong try until the kid's tick
      const heldValues = valuesOfTerms(held.startValue, held.terms)
      grown = heldLineWords(heldStretch.run, heldStretch.item)
      drawing = (
        <Trail
          terms={held.terms}
          running={heldStretch.run.chain.shape === 'running'}
          pips={held.pips}
          values={heldValues}
          trail={{ state: 'held', typed: held.typed }}
          picture="held"
          columns={columns}
          isDark={isDark}
        />
      )
    } else {
      // The marker: the last check-in on the way, where it lies on this trail
      const lastOn = live.lastTimed?.on ? live.lastTimed.value : undefined
      const hereAt = lastOn === undefined ? -1 : values.lastIndexOf(lastOn)
      const boxOpen = stage === 'entry' || stage === 'timed'
      // A right try past the end: where she is, as her screen draws it
      const placed =
        judged && typed.length > 0 ? placeOnChain(stretch.run, stretch.item, Number(typed)) : null
      const past =
        placed?.on && placed.index > stretch.item.count ? placed.index - stretch.item.count : 0
      // A wrong try is held only where the run carries on (a tab before the
      // review sends no `ends`: held, as it was)
      const holds = live.ends !== true
      const trail: TrailState = judged
        ? verdict === 'correct'
          ? past > 0
            ? { state: 'right', beyond: beyondOf(stretch.run, stretch.item, past) }
            : { state: 'right' }
          : { state: 'held', typed: Number(typed) }
        : {
            state: 'typing',
            typed: boxOpen ? typed : '',
            ...(hereAt >= 0 && hereAt < terms.length ? { here: hereAt } : {}),
          }
      grown =
        judged && verdict === 'incorrect'
          ? heldLineWords(stretch.run, stretch.item, holds)
          : grownLineWords(stretch.run, stretch.item)
      const picture = judged
        ? verdict === 'incorrect' && holds
          ? 'held'
          : null
        : (live.picture ?? stage === 'gate')
          ? 'start'
          : null
      drawing = (
        <Trail
          terms={terms}
          running={running}
          pips={live.pips}
          values={values}
          trail={trail}
          picture={picture}
          columns={columns}
          isDark={isDark}
        />
      )
    }
  }

  return (
    <div
      data-component="counting-observer-view"
      data-phase={state.phase}
      data-stage={stage}
      className={css({
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: { base: '8px', md: '16px' },
        width: '100%',
      })}
    >
      <div
        data-element="problem-with-dock"
        className={css({
          display: 'flex',
          flexDirection: { base: 'column', sm: 'row' },
          alignItems: 'center',
          justifyContent: 'center',
          gap: { base: '12px', sm: '24px' },
          width: '100%',
        })}
      >
        <div
          ref={itemRef}
          data-element="counting-watch"
          data-verdict={judged ? verdict : 'none'}
          className={css({
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '0.5rem',
            flexShrink: 0,
            padding: '12px',
            width: '100%',
            maxWidth: '26rem',
          })}
        >
          {grown && (
            <div
              data-element="counting-grown-line"
              className={css({
                textAlign: 'center',
                fontSize: '12.5px',
                color: isDark ? 'gray.500' : 'gray.400',
              })}
            >
              {grown}
            </div>
          )}
          {drawing}
        </div>
        {aside}
      </div>

      {note}
    </div>
  )
}
