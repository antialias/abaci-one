import { fireEvent, render, screen } from '@testing-library/react'
import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  GeneratedProblem,
  ProblemSlot,
  SessionPart,
  SlotResult,
} from '@/db/schema/session-plans'
import { SessionProgressIndicator } from '../SessionProgressIndicator'

// Mock ThemeContext
vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({
    theme: 'light',
    resolvedTheme: 'light',
    setTheme: vi.fn(),
  }),
}))

// Mock Panda CSS
vi.mock('../../../../styled-system/css', () => ({
  css: vi.fn(() => 'mocked-css-class'),
}))

// Mock Tooltip - render trigger and content
vi.mock('../../ui/Tooltip', () => ({
  Tooltip: ({ children, content }: { children: React.ReactNode; content: React.ReactNode }) =>
    React.createElement('div', { 'data-testid': 'tooltip-wrapper' }, [
      React.createElement('div', { key: 'c' }, children),
      React.createElement('div', { key: 'tip', 'data-testid': 'tooltip-content' }, content),
    ]),
  TooltipProvider: ({ children }: { children: React.ReactNode }) => children,
}))

// Mock autoPauseCalculator
vi.mock('../autoPauseCalculator', () => ({
  formatMs: (ms: number) => `${(ms / 1000).toFixed(1)}s`,
}))

// Mock purposeExplanations
vi.mock('../purposeExplanations', () => ({
  getPurposeConfig: (purpose: string) => ({
    label: `${purpose} label`,
    shortLabel: purpose,
    emoji: purpose === 'focus' ? '\uD83C\uDFAF' : '\uD83D\uDCAA',
    color: 'blue',
    explanation: `${purpose} explanation`,
    shortExplanation: `${purpose} short`,
  }),
  getPurposeColors: () => ({
    background: 'blue.100',
    text: 'blue.700',
    border: 'blue.300',
  }),
}))

// Mock PurposeBadge extractTargetSkillName
vi.mock('@/lib/curriculum/parts/arithmetic/browser/PurposeBadge', () => ({
  extractTargetSkillName: () => null,
}))

// ============================================================================
// Test data factories
// ============================================================================

function createProblem(terms: number[] = [3, 4]): GeneratedProblem {
  return {
    terms,
    answer: terms.reduce((a, b) => a + b, 0),
    skillsRequired: ['basic.+3'],
  }
}

function createSlot(overrides: Partial<ProblemSlot> = {}): ProblemSlot {
  return {
    slotId: crypto.randomUUID(),
    index: 0,
    purpose: 'focus',
    constraints: {},
    ...overrides,
  }
}

function createPart(overrides: Partial<SessionPart> = {}): SessionPart {
  return {
    partNumber: 1,
    type: 'abacus',
    format: 'vertical',
    useAbacus: true,
    slots: [createSlot({ index: 0 }), createSlot({ index: 1 }), createSlot({ index: 2 })],
    estimatedMinutes: 5,
    ...overrides,
  }
}

function createResult(overrides: Partial<SlotResult> = {}): SlotResult {
  return {
    slotId: 'test-slot-0',
    partNumber: 1,
    slotIndex: 0,
    problem: createProblem(),
    studentAnswer: 7,
    isCorrect: true,
    responseTimeMs: 3000,
    skillsExercised: ['basic.+3'],
    usedOnScreenAbacus: false,
    timestamp: new Date(),
    hadHelp: false,
    incorrectAttempts: 0,
    ...overrides,
  }
}

// ============================================================================
// Rendering
// ============================================================================

describe('SessionProgressIndicator', () => {
  const defaultProps = {
    parts: [createPart()],
    results: [] as SlotResult[],
    currentPartIndex: 0,
    currentSlotIndex: 0,
    isBrowseMode: false,
    isDark: false,
  }

  it('renders the component with data-component attribute', () => {
    render(<SessionProgressIndicator {...defaultProps} />)
    const indicator = document.querySelector('[data-component="session-progress-indicator"]')
    expect(indicator).toBeInTheDocument()
  })

  it('sets data-browse-mode attribute', () => {
    render(<SessionProgressIndicator {...defaultProps} isBrowseMode={true} />)
    const indicator = document.querySelector('[data-component="session-progress-indicator"]')
    expect(indicator).toHaveAttribute('data-browse-mode', 'true')
  })

  it('renders current slot as pending with circle marker', () => {
    render(<SessionProgressIndicator {...defaultProps} />)
    // Current slot should show '○' when not completed
    // But current slot gets status 'current'
    const currentButton = document.querySelector('[data-status="current"]')
    expect(currentButton).toBeInTheDocument()
  })

  it('renders pending slots', () => {
    render(<SessionProgressIndicator {...defaultProps} />)
    const pendingSlots = document.querySelectorAll('[data-status="pending"]')
    // 3 slots total: 1 current + 2 pending
    expect(pendingSlots).toHaveLength(2)
  })

  it('renders correct results with check mark', () => {
    const results = [createResult({ partNumber: 1, slotIndex: 0, isCorrect: true })]
    render(<SessionProgressIndicator {...defaultProps} results={results} currentSlotIndex={1} />)
    const correctSlots = document.querySelectorAll('[data-status="correct"]')
    expect(correctSlots).toHaveLength(1)
  })

  it('renders incorrect results with X mark', () => {
    const results = [createResult({ partNumber: 1, slotIndex: 0, isCorrect: false })]
    render(<SessionProgressIndicator {...defaultProps} results={results} currentSlotIndex={1} />)
    const incorrectSlots = document.querySelectorAll('[data-status="incorrect"]')
    expect(incorrectSlots).toHaveLength(1)
  })
})

// ============================================================================
// Multiple parts
// ============================================================================

describe('SessionProgressIndicator - multiple parts', () => {
  const threeParts = [
    createPart({
      partNumber: 1,
      type: 'abacus',
      slots: [createSlot({ index: 0 }), createSlot({ index: 1 })],
    }),
    createPart({
      partNumber: 2,
      type: 'visualization',
      slots: [createSlot({ index: 0 }), createSlot({ index: 1 })],
    }),
    createPart({
      partNumber: 3,
      type: 'linear',
      slots: [createSlot({ index: 0 }), createSlot({ index: 1 })],
    }),
  ]

  it('renders sections element', () => {
    render(
      <SessionProgressIndicator
        parts={threeParts}
        results={[]}
        currentPartIndex={1}
        currentSlotIndex={0}
        isBrowseMode={false}
        isDark={false}
      />
    )
    const sections = document.querySelector('[data-element="sections"]')
    expect(sections).toBeInTheDocument()
  })

  it('collapses completed parts in practice mode', () => {
    render(
      <SessionProgressIndicator
        parts={threeParts}
        results={[]}
        currentPartIndex={1}
        currentSlotIndex={0}
        isBrowseMode={false}
        isDark={false}
      />
    )
    // Part 0 is completed (before current), should be collapsed
    const collapsed = document.querySelectorAll('[data-element="collapsed-section"]')
    expect(collapsed.length).toBeGreaterThanOrEqual(1)
  })

  it('collapses future parts in practice mode', () => {
    render(
      <SessionProgressIndicator
        parts={threeParts}
        results={[]}
        currentPartIndex={0}
        currentSlotIndex={0}
        isBrowseMode={false}
        isDark={false}
      />
    )
    // Parts 1,2 are future (after current), should be collapsed
    const collapsed = document.querySelectorAll('[data-element="collapsed-section"]')
    expect(collapsed.length).toBe(2)
  })

  it('expands current part in practice mode', () => {
    render(
      <SessionProgressIndicator
        parts={threeParts}
        results={[]}
        currentPartIndex={1}
        currentSlotIndex={0}
        isBrowseMode={false}
        isDark={false}
      />
    )
    // Current part should be expanded
    const expanded = document.querySelectorAll('[data-element="expanded-section"]')
    expect(expanded.length).toBeGreaterThanOrEqual(1)
  })

  it('expands all parts in browse mode', () => {
    render(
      <SessionProgressIndicator
        parts={threeParts}
        results={[]}
        currentPartIndex={1}
        currentSlotIndex={0}
        isBrowseMode={true}
        isDark={false}
      />
    )
    // All parts should be expanded (collapsed sections become expanded in browse mode)
    const expanded = document.querySelectorAll('[data-element="expanded-section"]')
    expect(expanded).toHaveLength(3)
  })
})

// ============================================================================
// Browse mode
// ============================================================================

describe('SessionProgressIndicator - browse mode', () => {
  const parts = [
    createPart({
      partNumber: 1,
      slots: [createSlot({ index: 0 }), createSlot({ index: 1 }), createSlot({ index: 2 })],
    }),
  ]

  it('shows linear index numbers in browse mode', () => {
    render(
      <SessionProgressIndicator
        parts={parts}
        results={[]}
        currentPartIndex={0}
        currentSlotIndex={0}
        isBrowseMode={true}
        isDark={false}
      />
    )
    // Browse mode shows numbers: 1, 2, 3
    expect(screen.getByText('1')).toBeInTheDocument()
    expect(screen.getByText('2')).toBeInTheDocument()
    expect(screen.getByText('3')).toBeInTheDocument()
  })

  it('calls onNavigate when clicking slot in browse mode', () => {
    const onNavigate = vi.fn()
    render(
      <SessionProgressIndicator
        parts={parts}
        results={[]}
        currentPartIndex={0}
        currentSlotIndex={0}
        isBrowseMode={true}
        isDark={false}
        onNavigate={onNavigate}
      />
    )
    // Click the second slot (linear index 1)
    const slot = document.querySelector('[data-linear-index="1"]') as HTMLElement
    fireEvent.click(slot)
    expect(onNavigate).toHaveBeenCalledWith(1)
  })

  it('makes slots clickable in browse mode', () => {
    const onNavigate = vi.fn()
    render(
      <SessionProgressIndicator
        parts={parts}
        results={[]}
        currentPartIndex={0}
        currentSlotIndex={0}
        isBrowseMode={true}
        isDark={false}
        onNavigate={onNavigate}
      />
    )
    const slot = document.querySelector('[data-linear-index="0"]') as HTMLButtonElement
    expect(slot).not.toBeDisabled()
  })
})

// ============================================================================
// Redo mode
// ============================================================================

describe('SessionProgressIndicator - redo mode', () => {
  const parts = [
    createPart({
      partNumber: 1,
      slots: [createSlot({ index: 0 }), createSlot({ index: 1 })],
    }),
  ]

  it('marks redo slot with data-redo and status redo', () => {
    const results = [createResult({ partNumber: 1, slotIndex: 0, isCorrect: false })]
    render(
      <SessionProgressIndicator
        parts={parts}
        results={results}
        currentPartIndex={0}
        currentSlotIndex={1}
        isBrowseMode={false}
        isDark={false}
        redoLinearIndex={0}
      />
    )
    const redoSlot = document.querySelector('[data-redo="true"]')
    expect(redoSlot).toBeInTheDocument()
    expect(redoSlot).toHaveAttribute('data-status', 'redo')
  })

  it('calls onRedoProblem when clicking a completed problem', () => {
    const onRedoProblem = vi.fn()
    const results = [createResult({ partNumber: 1, slotIndex: 0, isCorrect: false })]
    render(
      <SessionProgressIndicator
        parts={parts}
        results={results}
        currentPartIndex={0}
        currentSlotIndex={1}
        isBrowseMode={false}
        isDark={false}
        onRedoProblem={onRedoProblem}
      />
    )
    // Completed slot at index 0 should be clickable for redo
    const completedSlot = document.querySelector('[data-status="incorrect"]') as HTMLElement
    expect(completedSlot).toBeInTheDocument()
    fireEvent.click(completedSlot)
    // The dot names its item, so the page never decodes the dots' index (Phase 5b)
    expect(onRedoProblem).toHaveBeenCalledWith({
      linearIndex: 0,
      partIndex: 0,
      itemId: parts[0].slots[0].slotId,
      originalResult: results[0],
    })
  })

  it('calls onCancelRedo when clicking current slot during redo', () => {
    const onCancelRedo = vi.fn()
    const results = [createResult({ partNumber: 1, slotIndex: 0, isCorrect: false })]
    render(
      <SessionProgressIndicator
        parts={parts}
        results={results}
        currentPartIndex={0}
        currentSlotIndex={1}
        isBrowseMode={false}
        isDark={false}
        redoLinearIndex={0}
        onCancelRedo={onCancelRedo}
      />
    )
    // Current slot is index 1
    const currentSlot = document.querySelector('[data-status="current"]') as HTMLElement
    expect(currentSlot).toBeInTheDocument()
    fireEvent.click(currentSlot)
    expect(onCancelRedo).toHaveBeenCalledTimes(1)
  })
})

// ============================================================================
// Retry badge
// ============================================================================

// G6 (A23.1): the dots read the kind's `answerShown`, as the server refuses a
// do-over of an item whose answer the kid has been shown
describe('SessionProgressIndicator - a divulged item is not offered for a do-over', () => {
  it('a wrong try of the last retry round: not clickable; a wrong first try: clickable', async () => {
    const { DEFAULT_MAX_ROUNDS } = await import('@/lib/curriculum/parts/cursor/retry-rounds')
    const slots = [createSlot({ index: 0 }), createSlot({ index: 1 }), createSlot({ index: 2 })]
    const parts = [createPart({ partNumber: 1, slots })]
    const wrong = (slotIndex: number, round: number) =>
      createResult({
        partNumber: 1,
        slotIndex,
        slotId: slots[slotIndex].slotId,
        isCorrect: false,
        studentAnswer: 1,
        isRetry: round > 0,
        epochNumber: round,
      })
    const results = [
      wrong(0, 0),
      wrong(1, 0),
      // slot 0 failed every round: its answer was shown
      ...Array.from({ length: DEFAULT_MAX_ROUNDS }, (_, i) => wrong(0, i + 1)),
    ]
    const onRedoProblem = vi.fn()
    render(
      <SessionProgressIndicator
        parts={parts}
        results={results}
        currentPartIndex={0}
        currentSlotIndex={2}
        isBrowseMode={false}
        isDark={false}
        onRedoProblem={onRedoProblem}
      />
    )
    const dot = (i: number) => document.querySelector(`[data-slot-index="${i}"]`) as HTMLElement
    expect(dot(0)).not.toHaveAttribute('data-clickable-for-redo')
    expect(dot(1)).toHaveAttribute('data-clickable-for-redo')
    fireEvent.click(dot(0))
    expect(onRedoProblem).not.toHaveBeenCalled()
  })
})

describe('SessionProgressIndicator - retry badge', () => {
  const parts = [
    createPart({
      partNumber: 1,
      slots: [createSlot({ index: 0 }), createSlot({ index: 1 })],
    }),
  ]

  it('shows retry badge when multiple attempts exist', () => {
    const results = [
      createResult({ partNumber: 1, slotIndex: 0, isCorrect: false }),
      createResult({ partNumber: 1, slotIndex: 0, isCorrect: true }),
    ]
    render(
      <SessionProgressIndicator
        parts={parts}
        results={results}
        currentPartIndex={0}
        currentSlotIndex={1}
        isBrowseMode={false}
        isDark={false}
      />
    )
    const retryBadge = document.querySelector('[data-element="retry-badge"]')
    expect(retryBadge).toBeInTheDocument()
  })

  it('shows correct attempt count', () => {
    const results = [
      createResult({ partNumber: 1, slotIndex: 0, isCorrect: false }),
      createResult({ partNumber: 1, slotIndex: 0, isCorrect: true }),
    ]
    render(
      <SessionProgressIndicator
        parts={parts}
        results={results}
        currentPartIndex={0}
        currentSlotIndex={1}
        isBrowseMode={false}
        isDark={false}
      />
    )
    const slot = document.querySelector('[data-linear-index="0"]') as HTMLElement
    expect(slot).toHaveAttribute('data-attempt-count', '2')
  })

  it('does not show retry badge for single attempt', () => {
    const results = [createResult({ partNumber: 1, slotIndex: 0, isCorrect: true })]
    render(
      <SessionProgressIndicator
        parts={parts}
        results={results}
        currentPartIndex={0}
        currentSlotIndex={1}
        isBrowseMode={false}
        isDark={false}
      />
    )
    const retryBadge = document.querySelector('[data-element="retry-badge"]')
    expect(retryBadge).not.toBeInTheDocument()
  })
})

// ============================================================================
// Observer viewing
// ============================================================================

describe('SessionProgressIndicator - observer viewing', () => {
  const parts = [
    createPart({
      partNumber: 1,
      slots: [createSlot({ index: 0 }), createSlot({ index: 1 })],
    }),
  ]

  it('marks observer viewing slot', () => {
    render(
      <SessionProgressIndicator
        parts={parts}
        results={[]}
        currentPartIndex={0}
        currentSlotIndex={0}
        isBrowseMode={false}
        isDark={false}
        observerViewingIndex={1}
      />
    )
    const observerSlot = document.querySelector('[data-observer-viewing="true"]')
    expect(observerSlot).toBeInTheDocument()
  })
})

// ============================================================================
// Game break icons
// ============================================================================

describe('SessionProgressIndicator - game breaks', () => {
  const twoParts = [
    createPart({
      partNumber: 1,
      type: 'abacus',
      slots: [createSlot({ index: 0 }), createSlot({ index: 1 })],
    }),
    createPart({
      partNumber: 2,
      type: 'visualization',
      slots: [createSlot({ index: 0 }), createSlot({ index: 1 })],
    }),
  ]

  it('does not show game break icons when disabled', () => {
    render(
      <SessionProgressIndicator
        parts={twoParts}
        results={[]}
        currentPartIndex={0}
        currentSlotIndex={0}
        isBrowseMode={false}
        isDark={false}
        gameBreakEnabled={false}
      />
    )
    const gameBreak = document.querySelector('[data-element="game-break-icon"]')
    expect(gameBreak).not.toBeInTheDocument()
  })

  it('shows game break icon between parts when enabled', () => {
    render(
      <SessionProgressIndicator
        parts={twoParts}
        results={[]}
        currentPartIndex={0}
        currentSlotIndex={0}
        isBrowseMode={false}
        isDark={false}
        gameBreakEnabled={true}
      />
    )
    const gameBreak = document.querySelector('[data-element="game-break-icon"]')
    expect(gameBreak).toBeInTheDocument()
  })

  it('draws a game only in the gaps after a part marked for one (A28.4)', () => {
    const marked = [
      createPart({ partNumber: 1, gameAfter: false }),
      createPart({ partNumber: 2, type: 'visualization' }),
      createPart({ partNumber: 3, type: 'linear' }),
    ]
    render(
      <SessionProgressIndicator
        parts={marked}
        results={[]}
        currentPartIndex={0}
        currentSlotIndex={0}
        isBrowseMode={false}
        isDark={false}
        gameBreakEnabled={true}
      />
    )
    // Gap 1→2 has none (a separator instead); gap 2→3 has the game
    expect(document.querySelectorAll('[data-element="game-break-icon"]')).toHaveLength(1)
    expect(
      document.querySelector('[data-element="game-break-icon"][data-state="upcoming"]')
    ).toBeInTheDocument()
  })

  it('marks game break as current when in current part', () => {
    render(
      <SessionProgressIndicator
        parts={twoParts}
        results={[]}
        currentPartIndex={0}
        currentSlotIndex={1}
        isBrowseMode={false}
        isDark={false}
        gameBreakEnabled={true}
      />
    )
    const gameBreak = document.querySelector(
      '[data-element="game-break-icon"][data-state="current"]'
    )
    expect(gameBreak).toBeInTheDocument()
  })

  it('marks game break as passed when part is completed', () => {
    render(
      <SessionProgressIndicator
        parts={twoParts}
        results={[]}
        currentPartIndex={1}
        currentSlotIndex={0}
        isBrowseMode={false}
        isDark={false}
        gameBreakEnabled={true}
      />
    )
    const gameBreak = document.querySelector(
      '[data-element="game-break-icon"][data-state="passed"]'
    )
    expect(gameBreak).toBeInTheDocument()
  })
})

// ============================================================================
// Compact mode
// ============================================================================

describe('SessionProgressIndicator - compact', () => {
  it('renders with compact prop', () => {
    render(
      <SessionProgressIndicator
        parts={[createPart()]}
        results={[]}
        currentPartIndex={0}
        currentSlotIndex={0}
        isBrowseMode={false}
        isDark={false}
        compact={true}
      />
    )
    const indicator = document.querySelector('[data-component="session-progress-indicator"]')
    expect(indicator).toBeInTheDocument()
  })
})

// ============================================================================
// Collapsed section
// ============================================================================

describe('SessionProgressIndicator - collapsed section', () => {
  const twoParts = [
    createPart({
      partNumber: 1,
      type: 'abacus',
      slots: [createSlot({ index: 0 }), createSlot({ index: 1 })],
    }),
    createPart({
      partNumber: 2,
      type: 'visualization',
      slots: [createSlot({ index: 0 }), createSlot({ index: 1 })],
    }),
  ]

  it('shows collapsed section for completed part with status=completed', () => {
    const results = [
      createResult({ partNumber: 1, slotIndex: 0, isCorrect: true }),
      createResult({ partNumber: 1, slotIndex: 1, isCorrect: true }),
    ]
    render(
      <SessionProgressIndicator
        parts={twoParts}
        results={results}
        currentPartIndex={1}
        currentSlotIndex={0}
        isBrowseMode={false}
        isDark={false}
      />
    )
    const collapsed = document.querySelector(
      '[data-element="collapsed-section"][data-status="completed"]'
    )
    expect(collapsed).toBeInTheDocument()
  })

  it('shows collapsed section for future part with status=future', () => {
    render(
      <SessionProgressIndicator
        parts={twoParts}
        results={[]}
        currentPartIndex={0}
        currentSlotIndex={0}
        isBrowseMode={false}
        isDark={false}
      />
    )
    const collapsed = document.querySelector(
      '[data-element="collapsed-section"][data-status="future"]'
    )
    expect(collapsed).toBeInTheDocument()
  })
})

// ============================================================================
// Linear index calculation
// ============================================================================

describe('SessionProgressIndicator - linear index', () => {
  it('calculates correct linear indices across parts', () => {
    const parts = [
      createPart({
        partNumber: 1,
        slots: [createSlot({ index: 0 }), createSlot({ index: 1 })],
      }),
      createPart({
        partNumber: 2,
        slots: [createSlot({ index: 0 }), createSlot({ index: 1 })],
      }),
    ]
    render(
      <SessionProgressIndicator
        parts={parts}
        results={[]}
        currentPartIndex={1}
        currentSlotIndex={0}
        isBrowseMode={true}
        isDark={false}
      />
    )
    // Part 1 slots: linear 0, 1; Part 2 slots: linear 2, 3
    const slot2 = document.querySelector('[data-linear-index="2"]')
    const slot3 = document.querySelector('[data-linear-index="3"]')
    expect(slot2).toBeInTheDocument()
    expect(slot3).toBeInTheDocument()
  })
})

// ============================================================================
// Legacy try fields (Phase 6a): the dots read a try's kind and round through
// the normalizer, so rows written without the legacy fields read the same
// ============================================================================

describe('SessionProgressIndicator - rows without legacy fields', () => {
  const parts = [
    createPart({
      partNumber: 1,
      slots: [createSlot({ index: 0 }), createSlot({ index: 1 }), createSlot({ index: 2 })],
    }),
  ]

  /**
   * Slot 0 wrong through its last retry round (the answer was shown); slot 1
   * wrong, then a do-over. Each row names its slot's item, as the recorder
   * writes it (the dots read the kind's `answerShown` by item, G6)
   */
  function writtenResults(): SlotResult[] {
    return writtenRows().map((r) => ({ ...r, slotId: parts[0].slots[r.slotIndex].slotId }))
  }

  function writtenRows(): SlotResult[] {
    const wrong = { isCorrect: false, studentAnswer: 0 }
    return [
      createResult({
        slotIndex: 0,
        kind: 'first',
        round: 0,
        isRetry: false,
        epochNumber: 0,
        originalSlotIndex: 0,
        ...wrong,
      }),
      createResult({
        slotIndex: 1,
        kind: 'first',
        round: 0,
        isRetry: false,
        epochNumber: 0,
        originalSlotIndex: 1,
        ...wrong,
      }),
      createResult({
        slotIndex: 0,
        kind: 'retry',
        round: 1,
        isRetry: true,
        epochNumber: 1,
        originalSlotIndex: 0,
        ...wrong,
      }),
      createResult({
        slotIndex: 0,
        kind: 'retry',
        round: 2,
        isRetry: true,
        epochNumber: 2,
        originalSlotIndex: 0,
        ...wrong,
      }),
      createResult({
        slotIndex: 1,
        kind: 'do_over',
        round: 2,
        isManualRedo: true,
        isRetry: false,
        epochNumber: 0,
        originalSlotIndex: 1,
        ...wrong,
      }),
    ]
  }

  function strip(r: SlotResult): SlotResult {
    const { isRetry: _r, epochNumber: _e, isManualRedo: _m, originalSlotIndex: _o, ...rest } = r
    return rest as SlotResult
  }

  function dots(results: SlotResult[]) {
    const onRedoProblem = vi.fn()
    const { unmount } = render(
      <SessionProgressIndicator
        parts={parts}
        results={results}
        currentPartIndex={0}
        currentSlotIndex={2}
        isBrowseMode={false}
        isDark={false}
        onRedoProblem={onRedoProblem}
      />
    )
    const read = [0, 1].map((i) => {
      const el = document.querySelector(`[data-linear-index="${i}"]`) as HTMLElement
      fireEvent.click(el)
      return {
        attempts: el.getAttribute('data-attempt-count'),
        status: el.getAttribute('data-status'),
      }
    })
    const redone = onRedoProblem.mock.calls.map(([target]) => target.linearIndex)
    unmount()
    return { read, redone }
  }

  it('blocks the do-over of a slot whose answer was shown, with or without the fields', () => {
    const withFields = dots(writtenResults())
    // slot 0's answer was shown (wrong in round 2): only slot 1 takes a do-over
    expect(withFields.redone).toEqual([1])
    expect(withFields.read.map((r) => r.attempts)).toEqual(['3', '2'])
    expect(dots(writtenResults().map(strip))).toEqual(withFields)
  })
})
