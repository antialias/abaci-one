/**
 * The live session's slim bar (plan of record A41): one row of icons in the
 * sheet's order (the kid's picture, ⏸ ▾, the dots, the finish time (A45), ≡), each
 * icon button with an aria-label; the session controls' menu (Pause, Browse
 * the problems, Back to the dashboard, End the session) and the site's menu
 * (the nav config's session surface, then Settings); the save pill and the
 * game break's HUD keep their place in it.
 */
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type React from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { SessionPart } from '@/db/schema/session-plans'
import type { GameBreakHudData, SessionHudData } from '../SessionBar'

vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ theme: 'light', resolvedTheme: 'light', setTheme: vi.fn() }),
}))
vi.mock('next/link', () => ({
  default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) =>
    ({ home: 'Home', create: 'Create', practice: 'Practice', games: 'Games' })[key] ?? key,
}))
// The header's menu (HamburgerMenu), rendered for real: what it reads
vi.mock('next/navigation', () => ({
  usePathname: () => '/practice/s1',
  useRouter: () => ({ push: vi.fn() }),
}))
vi.mock('@/contexts/FullscreenContext', () => ({
  useFullscreen: () => ({
    isFullscreen: false,
    toggleFullscreen: vi.fn(),
    exitFullscreen: vi.fn(),
  }),
}))
vi.mock('@tidepool/debug-panel', () => ({
  useDeploymentInfoPanel: () => ({ isOpen: false, open: vi.fn(), close: vi.fn(), toggle: vi.fn() }),
}))
vi.mock('@/contexts/VisualDebugContext', () => ({
  useVisualDebug: () => ({
    isVisualDebugEnabled: false,
    toggleVisualDebug: vi.fn(),
    isDevelopment: false,
    isDebugAllowed: false,
  }),
}))
vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: null, status: 'unauthenticated' }),
  signOut: vi.fn(),
}))
vi.mock('@/components/AbacusDisplayDropdown', () => ({
  AbacusDisplayDropdown: () => <div data-testid="abacus-style" />,
}))
vi.mock('@/components/ThemeToggle', () => ({
  ThemeToggle: () => <div data-testid="theme-toggle" />,
}))
vi.mock('@/hooks/useStudentStakeholders', () => ({
  useStudentStakeholders: () => ({ data: undefined }),
}))
vi.mock('@/components/my-stuff/PlayerStuffModal', () => ({ PlayerStuffModal: () => null }))
vi.mock('../RelationshipCard', () => ({ RelationshipCard: () => null }))
vi.mock('../SessionProgressIndicator', () => ({
  SessionProgressIndicator: (props: { windowed?: boolean }) => (
    <div data-testid="dots" data-windowed={props.windowed || undefined} />
  ),
}))

// Radix's popper measures its anchor
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

const { SessionBar } = await import('../SessionBar')

const student = { id: 's1', name: 'Kid', emoji: '🦊', color: '#fca5a5' }
const parts = [
  { partNumber: 1, type: 'abacus', format: 'vertical', useAbacus: true, slots: [] },
] as unknown as SessionPart[]

function hud(over: Partial<SessionHudData> = {}): SessionHudData {
  return {
    isPaused: false,
    parts,
    currentPartIndex: 0,
    currentPart: { type: 'abacus', partNumber: 1 },
    progress: { done: 3, total: 7 },
    dots: { parts, results: [], currentPartIndex: 0, currentSlotIndex: 3 },
    // 4:35 in the afternoon, local time
    finishAt: new Date(2026, 11, 5, 16, 35).getTime(),
    isBrowseMode: false,
    onPause: vi.fn(),
    onResume: vi.fn(),
    onEndEarly: vi.fn(),
    onToggleBrowse: vi.fn(),
    ...over,
  }
}

const bar = () => document.querySelector<HTMLElement>('[data-component="practice-sub-nav"]')!
const row = () => bar().querySelector<HTMLElement>('[data-element="sub-nav-main-row"]')!

describe('SessionBar: one slim row in the sheet’s order', () => {
  it('the picture, ⏸ ▾, the dots (windowed), the finish time, then ≡', () => {
    render(<SessionBar student={student} sessionHud={hud()} />)
    expect(bar()).toHaveAttribute('data-variant', 'slim')
    const order = Array.from(row().children)
      .filter((el) => el.tagName !== 'STYLE')
      .map(
        (el) =>
          el.getAttribute('data-element') ??
          el.querySelector('[data-testid]')?.getAttribute('data-testid') ??
          el.tagName
      )
    expect(order).toEqual([
      'student-avatar',
      'session-controls',
      'progress-indicator',
      'session-eta',
      'site-menu-trigger',
    ])
    expect(screen.getByTestId('dots')).toHaveAttribute('data-windowed', 'true')
  })

  it('the finish time is a still time of day: a flag, hour and minutes, no AM/PM, nothing to tap', () => {
    render(<SessionBar student={student} sessionHud={hud()} />)
    const eta = row().querySelector<HTMLElement>('[data-element="session-eta"]')!
    expect(eta.tagName).not.toBe('BUTTON')
    expect(eta).not.toHaveAttribute('tabindex')
    expect(eta.querySelector('svg')).not.toBeNull()
    expect(eta.textContent).toMatch(/^(4|16):35$/)
    expect(eta).toHaveAttribute('aria-label', `Finishes around ${eta.textContent}`)
    expect(row().querySelector('[data-element="session-mood-indicator"]')).toBeNull()
  })

  it('no finish time before the report’s progress has loaded', () => {
    render(<SessionBar student={student} sessionHud={hud({ progress: undefined })} />)
    expect(row().querySelector('[data-element="session-eta"]')).toBeNull()
    expect(row().querySelector('[data-element="session-mood-indicator"]')).toBeNull()
  })

  it('every icon button has an aria-label and no words of its own', () => {
    render(<SessionBar student={student} sessionHud={hud()} />)
    for (const button of within(row()).getAllByRole('button')) {
      expect(button.getAttribute('aria-label'), button.outerHTML).toBeTruthy()
      expect(button.textContent ?? '').not.toMatch(/[A-Za-z]{2,}/)
    }
    expect(screen.getByRole('button', { name: 'Session controls' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Site menu' })).toBeInTheDocument()
  })

  it('Browse and End are not in the bar, only in the session controls’ menu', () => {
    render(<SessionBar student={student} sessionHud={hud()} />)
    expect(row().querySelector('[data-action="toggle-browse"]')).toBeNull()
    expect(row().querySelector('[data-action="end-session"]')).toBeNull()
  })
})

describe('SessionBar: the session controls’ menu', () => {
  it('Pause, Browse the problems, Back to the dashboard, End the session', async () => {
    const user = userEvent.setup()
    const h = hud()
    render(<SessionBar student={student} sessionHud={h} />)
    await user.click(screen.getByRole('button', { name: 'Session controls' }))
    const items = (await screen.findAllByRole('menuitem')).map((i) => i.textContent?.trim())
    expect(items).toEqual([
      '⏸\uFE0EPause',
      '🔍Browse the problems',
      '↩︎Back to the dashboard',
      '⏹\uFE0EEnd the session',
    ])
    expect(screen.getByRole('menuitem', { name: /Back to the dashboard/ })).toHaveAttribute(
      'href',
      '/practice/s1/dashboard'
    )
    await user.click(screen.getByRole('menuitem', { name: /Pause/ }))
    expect(h.onPause).toHaveBeenCalledTimes(1)
  })

  it('Browse and End call their handlers', async () => {
    const user = userEvent.setup()
    const h = hud()
    render(<SessionBar student={student} sessionHud={h} />)
    await user.click(screen.getByRole('button', { name: 'Session controls' }))
    await user.click(await screen.findByRole('menuitem', { name: /Browse the problems/ }))
    expect(h.onToggleBrowse).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: 'Session controls' }))
    await user.click(await screen.findByRole('menuitem', { name: /End the session/ }))
    expect(h.onEndEarly).toHaveBeenCalledTimes(1)
  })

  it('paused: ▶ on the button and Resume in the menu; browsing: 🔍 and Back to the problem', async () => {
    const user = userEvent.setup()
    const h = hud({ isPaused: true })
    const { rerender } = render(<SessionBar student={student} sessionHud={h} />)
    const trigger = screen.getByRole('button', { name: 'Session controls' })
    expect(trigger).toHaveAttribute('data-paused', 'true')
    await user.click(trigger)
    await user.click(await screen.findByRole('menuitem', { name: /Resume/ }))
    expect(h.onResume).toHaveBeenCalledTimes(1)

    rerender(<SessionBar student={student} sessionHud={hud({ isBrowseMode: true })} />)
    const browsing = screen.getByRole('button', { name: 'Session controls' })
    expect(browsing).toHaveTextContent('🔍')
    await user.click(browsing)
    expect(
      await screen.findByRole('menuitem', { name: /Back to the problem$/ })
    ).toBeInTheDocument()
  })

  it('ending: the End item reads Ending… and is disabled', async () => {
    const user = userEvent.setup()
    const h = hud({ isEndingSession: true })
    render(<SessionBar student={student} sessionHud={h} />)
    await user.click(screen.getByRole('button', { name: 'Session controls' }))
    const end = await screen.findByRole('menuitem', { name: /Ending/ })
    expect(end).toHaveAttribute('data-disabled')
    fireEvent.click(end)
    expect(h.onEndEarly).not.toHaveBeenCalled()
  })
})

describe('SessionBar: the site’s menu (≡) is the header’s', () => {
  it('opens the header’s own menu: the pages, the abacus style, the theme', async () => {
    const user = userEvent.setup()
    render(<SessionBar student={student} sessionHud={hud()} />)
    const trigger = screen.getByRole('button', { name: 'Site menu' })
    await user.click(trigger)
    const menu = await screen.findByRole('menu')
    expect(menu).toHaveAttribute('data-component', 'site-menu')
    for (const label of ['Home', 'Create', 'Practice', 'Games'])
      expect(within(menu).getByText(label)).toBeInTheDocument()
    expect(within(menu).getByTestId('abacus-style')).toBeInTheDocument()
    expect(within(menu).getByTestId('theme-toggle')).toBeInTheDocument()
  })
})

describe('SessionBar: the save pill and the game break keep their place', () => {
  it('the save pill shows with its Send now', () => {
    const onSendNow = vi.fn()
    render(
      <SessionBar
        student={student}
        sessionHud={hud({ outbox: { count: 2, sending: false }, onSendNow })}
      />
    )
    const pill = bar().querySelector<HTMLElement>('[data-component="outbox-pill"]')!
    expect(pill).toBeInTheDocument()
    fireEvent.click(pill.querySelector('[data-action="send-now"]')!)
    expect(onSendNow).toHaveBeenCalledTimes(1)
  })

  it('in a game break: the game, its time and the way back take the dots’ place', () => {
    const gameBreakHud: GameBreakHudData = {
      startTime: Date.now(),
      maxDurationMs: 5 * 60_000,
      onSkip: vi.fn(),
      gameIcon: '🃏',
      gameName: 'Card sorting',
    }
    render(<SessionBar student={student} sessionHud={hud()} gameBreakHud={gameBreakHud} />)
    expect(bar().querySelector('[data-section="game-break-hud"]')).toBeInTheDocument()
    expect(bar().querySelector('[data-element="game-break-timer"]')).toHaveTextContent(/[45]:\d\d/)
    expect(screen.queryByRole('button', { name: 'Session controls' })).toBeNull()
    expect(screen.queryByTestId('dots')).toBeNull()
    expect(screen.getByRole('button', { name: 'Site menu' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Back to practice' }))
    expect(gameBreakHud.onSkip).toHaveBeenCalledTimes(1)
  })

  it('the focus banner, when there is one, is a row under the bar', () => {
    render(<SessionBar student={student} sessionHud={hud()} focusSkills={['+4 = +5 - 1']} />)
    const banner = bar().querySelector('[data-element="focus-skill-banner"]')!
    expect(banner).toHaveTextContent('+4 = +5 - 1')
    expect(row().contains(banner)).toBe(false)
  })
})

describe('SessionBar: the kid’s picture opens their context popover', () => {
  it('with the dashboard among its links', async () => {
    const user = userEvent.setup()
    render(<SessionBar student={student} sessionHud={hud()} />)
    await user.click(screen.getByRole('button', { name: /Kid: dashboard/ }))
    const popover = await screen.findByText('Practice dashboard')
    expect(popover.closest('a')).toHaveAttribute('href', '/practice/s1/dashboard')
  })
})
