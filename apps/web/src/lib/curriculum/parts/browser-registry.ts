/**
 * The browser-kind registry (practice-kinds plan §1.3, §4 K5a-3b): a part's
 * browser half, by `part.kind` (absent = arithmetic, as `registry.ts`). The
 * session shell reads every kind through here and never names one.
 *
 * Client-only: the kinds' views come with it.
 */

import { type ComponentType, createElement, type ReactElement } from 'react'
import { AnnotatedProblem } from '@/components/practice/AnnotatedProblem'
import {
  CompactLinearProblem,
  CompactVerticalProblem,
} from '@/components/practice/CompactProblemDisplay'
import type { AnySessionKind } from '@/components/practice/session/sessionKind'
import type { BroadcastState } from '@/components/practice/session/types'
import type { PlanPart } from '@/db/schema/player-session-preferences'
import type { ProblemSlot, SessionPart, SessionPlan, SlotResult } from '@/db/schema/session-plans'
import type {
  KindBroadcast,
  ObserverPosition,
  PracticeItemRef,
  PracticeStateEvent,
} from '@/lib/classroom/socket-events'
import type { SkillBktResult } from '@/lib/curriculum/bkt'
import type { KindOffer } from '@/lib/curriculum/plan/offers'
import type { SessionReport } from '@/lib/curriculum/session-report'
import { arithmeticSessionKind } from './arithmetic/browser'
import { LinearProblem } from './arithmetic/browser/LinearProblem'
import { extractTargetSkillName } from './arithmetic/browser/PurposeBadge'
import { ArithmeticSettingsPanel } from './arithmetic/browser/settings/ArithmeticSettingsPanel'
import { VerticalProblem } from './arithmetic/browser/VerticalProblem'
import {
  type ArithmeticCellsPlan,
  type ArithmeticItemCell,
  type ArithmeticItemStatus,
  type ArithmeticPurpose,
  arithmeticItemCells,
  arithmeticPartOverview,
  arithmeticSlotsOf,
  triesBeforeItem,
} from './arithmetic/result-view'
import { arithmeticCursorLinearIndex, arithmeticItemNumber } from './arithmetic/session-view'
import type { StoredPart } from './kind'
import { readAbacusSessionKind } from './read-abacus/browser'
import { kindIdOf, partItemsOf } from './registry'

const browserKinds: ReadonlyMap<string, AnySessionKind> = new Map([
  [arithmeticSessionKind.id, arithmeticSessionKind as AnySessionKind],
  // `unknown`: its entry phases are `never` (it has none), which `any` is not assignable to
  [readAbacusSessionKind.id, readAbacusSessionKind as unknown as AnySessionKind],
])

/** The part's browser half; undefined for a kind this image does not know (the shell shows loading). */
export function browserKindOf(
  part: Pick<StoredPart, 'kind'> | undefined
): AnySessionKind | undefined {
  return part ? browserKinds.get(kindIdOf(part)) : undefined
}

/**
 * The dots' index of the plan's cursor (the "Back to #N" number and the
 * browse start). Arithmetic's dots today; K5b draws the dots from `items()`.
 */
export function cursorDotsIndexOf(plan: SessionPlan): number {
  return arithmeticCursorLinearIndex(plan)
}

/**
 * An item's number on screen (the dots' number, "Redoing Problem #N"); null
 * when part `partIndex` has no such item. Arithmetic's dots today, as above.
 */
export function itemNumberOf(plan: SessionPlan, partIndex: number, itemId: string): number | null {
  return arithmeticItemNumber(plan.parts, partIndex, itemId)
}

// ============================================================================
// Start screen (K6b)
// ============================================================================

/** What a part's own panel on the start screen gets (practice-kinds A28.7, A28.11). */
export interface SettingsPanelProps<S> {
  part: PlanPart & { settings?: S }
  setSettings(next: S): void
  offer: KindOffer
  /** The dialog is wide (≥ 600 px): sections may sit side by side */
  wide: boolean
}

const settingsPanels: ReadonlyMap<string, ComponentType<SettingsPanelProps<unknown>>> = new Map([
  ['arithmetic', ArithmeticSettingsPanel],
])

/**
 * A presentation's own panel on the start screen, under its time (A28.11
 * `PartPanel`); undefined for a part with none. Arithmetic's serves all three
 * of its presentations (its shared settings, and Linear's Abacus choice).
 */
export function settingsPanelOf(
  kind: string,
  _presentation: string
): ComponentType<SettingsPanelProps<unknown>> | undefined {
  return settingsPanels.get(kind)
}

// ============================================================================
// Observer (K5b)
// ============================================================================

/**
 * The item a `practice-state` event shows, as its kind broadcast it (K5b,
 * §1.3 `KindBroadcast`). A kid's screen on an older bundle sends no
 * `broadcast`: its top-level fields are arithmetic's broadcast body (the
 * shape `broadcastOf` makes), so they are read as that, the kind named by the
 * part of `currentItem` (absent = arithmetic).
 */
export function kindBroadcastOf(event: PracticeStateEvent): KindBroadcast {
  const sent = event.broadcast
  if (
    sent &&
    typeof sent.kind === 'string' &&
    typeof sent.itemId === 'string' &&
    typeof sent.answerText === 'string'
  ) {
    return sent
  }
  const parts = Array.isArray(event.sessionParts) ? (event.sessionParts as StoredPart[]) : []
  const part = event.currentItem ? parts[event.currentItem.partIndex] : undefined
  return {
    kind: kindIdOf(part ?? {}),
    itemId: event.currentItem?.itemId ?? '',
    answerText: typeof event.studentAnswer === 'string' ? event.studentAnswer : '',
    display: event,
  }
}

/** What the kid's screen broadcasts of the item on it: its `KindBroadcast` (K5b). */
export function kindBroadcastFromScreen(
  parts: readonly StoredPart[],
  state: BroadcastState
): KindBroadcast {
  const { note: _note, holding: _holding, ...display } = state
  return {
    kind: kindIdOf(parts[state.item.partIndex] ?? {}),
    itemId: state.item.itemId,
    answerText: state.studentAnswer,
    display,
  }
}

/** A watched item, as its kind draws it; null when no kind here can draw it. */
export function observedItemOf(
  broadcast: KindBroadcast
): { kind: AnySessionKind; state: BroadcastState } | null {
  const kind = browserKinds.get(broadcast.kind)
  const state = kind?.observedStateOf(broadcast.display) ?? null
  return kind && state ? { kind, state } : null
}

/**
 * The position fields of a `practice-state` broadcast, from the server's plan
 * and the item on the kid's screen (a do-over's own item, else the one the
 * plan expects). Kind-blind: observers place the current dot by
 * `currentItem` through the part's `items()`.
 */
export function observerPositionOf(
  plan: Pick<SessionPlan, 'parts' | 'results'>,
  item: PracticeItemRef | null
): ObserverPosition {
  return {
    sessionParts: plan.parts,
    slotResults: plan.results,
    ...(item ? { currentItem: { partIndex: item.partIndex, itemId: item.itemId } } : {}),
  }
}

/**
 * The observer's dots of a `practice-state` event: the plan's parts and
 * tries, and the current dot, `currentItem`'s position in its part's
 * `items()` (absent when the part has no such item).
 */
export function observerDotsOf(
  event: Pick<PracticeStateEvent, 'sessionParts' | 'slotResults' | 'currentItem'>
): {
  sessionParts?: SessionPart[]
  slotResults?: SlotResult[]
  currentPartIndex?: number
  currentSlotIndex?: number
} {
  const sessionParts = event.sessionParts as SessionPart[] | undefined
  const item = event.currentItem
  const part = item && sessionParts ? sessionParts[item.partIndex] : undefined
  const index = part && item ? partItemsOf(part).findIndex((r) => r.itemId === item.itemId) : -1
  return {
    sessionParts,
    slotResults: event.slotResults as SlotResult[] | undefined,
    ...(item && index >= 0 ? { currentPartIndex: item.partIndex, currentSlotIndex: index } : {}),
  }
}

// ============================================================================
// Try cards: history, review, browse (K5b)
// ============================================================================

// The history, review and browse panels draw a recorded try through these,
// never through a kind's own views. Each is arithmetic's view with the props
// its panel passed it before K5b (so nothing on screen changed); a part of
// another kind draws nothing and its grid has no cells. They become the
// kind's `TryCard` variants when `TryCard` takes them (§8).

/** One item of a part in a result grid, with the report's tries of it (arithmetic's slots). */
export type TryCell = ArithmeticItemCell
/** How a grid cell counts in the report */
export type TryCellStatus = ArithmeticItemStatus

/**
 * One cell per item, per part, with the report's tries of each item: a part
 * of a kind without a result grid has none. Without a report every cell is
 * unanswered.
 */
export function tryCellsOf(
  plan: ArithmeticCellsPlan,
  report: Pick<SessionReport, 'tries'> | null | undefined
): TryCell[][] {
  return arithmeticItemCells(plan, report)
}

/** The stored tries recorded before a cell's item was first answered (its auto-pause history). */
export function triesBeforeCell(
  plan: Pick<SessionPlan, 'results'>,
  cell: Pick<TryCell, 'firstTry' | 'tries'>
): SlotResult[] {
  return triesBeforeItem(plan, cell)
}

/**
 * A grid cell's item as an equation line (the problem popover): the shown
 * try's problem, else the planned one; null when the cell has none.
 */
export function tryCellEquationOf(
  cell: Pick<TryCell, 'slot'> & { shown?: TryCell['shown'] }
): { expression: string; answer: number } | null {
  const problem = cell.shown?.problem ?? cell.slot.problem
  if (!problem) return null
  return {
    expression: problem.terms
      .map((t, i) => (i === 0 ? String(t) : t < 0 ? ` − ${Math.abs(t)}` : ` + ${t}`))
      .join(''),
    answer: problem.answer,
  }
}

/** The problem slots of a part the session summary lists; none for another kind's part. */
export function summarySlotsOf(part: SessionPart | undefined): readonly ProblemSlot[] {
  return arithmeticSlotsOf(part)
}

/** The kind that recorded a stored try: its payload's (a row without one is arithmetic's). */
function tryKindIdOf(row: Pick<SlotResult, 'payload'>): string {
  return kindIdOf({ kind: row.payload?.kind })
}

/**
 * What the kid answered on a stored try, as text ("You said …", "Answered:
 * …"): arithmetic's top-level `studentAnswer` (a skip's is the correct
 * answer, the legacy projection, S4); '?' for a try another kind recorded.
 */
export function tryAnswerTextOf(row: Pick<SlotResult, 'payload' | 'studentAnswer'>): string {
  if (tryKindIdOf(row) !== arithmeticSessionKind.id) return '?'
  return row.studentAnswer === undefined || row.studentAnswer === null
    ? ''
    : String(row.studentAnswer)
}

/** A grid cell's problem, compact (the all-problems grid); green / red by `isCorrect`. */
export function TryCellProblem({
  cell,
  isCorrect,
  isDark,
}: {
  cell: Pick<TryCell, 'part' | 'slot' | 'shown'>
  isCorrect?: boolean
  isDark: boolean
}): ReactElement | null {
  if (kindIdOf(cell.part) !== arithmeticSessionKind.id) return null
  const result = cell.shown ?? undefined
  const problem = result?.problem ?? cell.slot.problem
  if (!problem) return null
  const type = cell.part.type
  return createElement(
    type === 'abacus' || type === 'visualization' ? CompactVerticalProblem : CompactLinearProblem,
    {
      terms: problem.terms,
      answer: problem.answer,
      studentAnswer: result?.studentAnswer,
      isCorrect,
      isDark,
    }
  )
}

/** A try to review (the summary's problems to review): annotated, by its skills' mastery when expanded. */
export function TryReviewProblem({
  part,
  slot,
  result,
  skillMasteries,
  expanded,
  isDark,
}: {
  part: SessionPart
  slot: ProblemSlot
  result: SlotResult
  skillMasteries?: Map<string, SkillBktResult> | Record<string, SkillBktResult>
  expanded: boolean
  isDark: boolean
}): ReactElement | null {
  if (kindIdOf(part) !== arithmeticSessionKind.id) return null
  const problem = slot.problem
  if (!problem) return null
  return createElement(AnnotatedProblem, {
    terms: problem.terms,
    answer: problem.answer,
    studentAnswer: result.studentAnswer,
    isCorrect: result.isCorrect,
    trace: problem.generationTrace,
    skillMasteries,
    expanded,
    isDark,
    format: part.format,
  })
}

/** An item to try out in the browse preview (no record is written): large, as the part shows it. */
export function TryPreviewProblem({
  part,
  slot,
  userAnswer,
  isCompleted,
  isDark,
}: {
  part: SessionPart
  slot: ProblemSlot
  userAnswer: string
  isCompleted: boolean
  isDark: boolean
}): ReactElement | null {
  if (kindIdOf(part) !== arithmeticSessionKind.id) return null
  const problem = slot.problem
  if (!problem) return null
  const correctAnswer = problem.answer
  return part.format === 'linear'
    ? createElement(LinearProblem, {
        terms: problem.terms,
        userAnswer,
        isCompleted,
        correctAnswer,
        isDark,
      })
    : createElement(VerticalProblem, {
        terms: problem.terms,
        userAnswer,
        isCompleted,
        correctAnswer,
        size: 'large',
        generationTrace: problem.generationTrace,
      })
}

// ============================================================================
// Dots, overviews and part labels (K5b)
// ============================================================================

/**
 * What a part's dot shows of an item besides its verdict: the purpose the
 * planner gave it (its tooltip and pending border) and what it targets. A
 * kind whose items have no purpose answers none (a plain dot).
 */
export interface ItemDotInfo {
  itemId: string
  purpose?: ArithmeticPurpose
  /** The one skill the item targets, when it targets one */
  targetSkillName?: string | null
  /** The term range the item was generated in, when its kind has terms */
  termCount?: { min: number; max: number }
}

/**
 * One entry per item of the part, in `items()` order (the dots' order, R9):
 * arithmetic's slot purposes and targets; a kind without them gives only the
 * item id; a kind this image does not know has no items, so no dots.
 */
export function partItemDotsOf(part: StoredPart): ItemDotInfo[] {
  const items = partItemsOf(part)
  if (kindIdOf(part) !== arithmeticSessionKind.id) return items.map(({ itemId }) => ({ itemId }))
  const slots = arithmeticSlotsOf(part as SessionPart)
  return items.map(({ itemId }, index) => {
    const slot = slots[index]
    if (!slot) return { itemId }
    const termCount = slot.constraints?.termCount
    return {
      itemId,
      purpose: slot.purpose,
      targetSkillName: extractTargetSkillName(slot),
      ...(termCount ? { termCount: { min: termCount.min, max: termCount.max } } : {}),
    }
  })
}

/** What the plan overview shows of a part besides its count and label. */
export interface PartOverview {
  /** Items per purpose (in focus, reinforce, review, challenge order); empty for a kind without purposes */
  purposeCounts: Partial<Record<ArithmeticPurpose, number>>
  /** The comfort level the planner chose the part's sizes by, when it recorded one */
  comfortLevel?: number
}

/** A part's overview by its kind (arithmetic's purposes and comfort level); empty for any other. */
export function partOverviewOf(part: StoredPart): PartOverview {
  if (kindIdOf(part) !== arithmeticSessionKind.id) return { purposeCounts: {} }
  return arithmeticPartOverview(part as SessionPart)
}
