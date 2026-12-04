import { render, screen } from '@testing-library/react'
import { vi } from 'vitest'
import { Suspense } from 'react'
import { AppNavBar } from '../AppNavBar'
import { PageWithNav } from '../PageWithNav'

// Mock Next.js hooks
const mockUsePathname = vi.fn(() => '/games/matching')
vi.mock('next/navigation', () => ({
  usePathname: () => mockUsePathname(),
  useRouter: () => ({
    push: vi.fn(),
  }),
}))

// Mock contexts
vi.mock('../../contexts/FullscreenContext', () => ({
  useFullscreen: () => ({
    isFullscreen: false,
    toggleFullscreen: vi.fn(),
    exitFullscreen: vi.fn(),
  }),
}))

vi.mock('@tidepool/debug-panel', () => ({
  useDeploymentInfoPanel: () => ({
    isOpen: false,
    open: vi.fn(),
    close: vi.fn(),
    toggle: vi.fn(),
  }),
}))

vi.mock('../../contexts/ThemeContext', () => ({
  useTheme: () => ({
    theme: 'dark',
    resolvedTheme: 'dark',
    setTheme: vi.fn(),
  }),
}))

vi.mock('../../contexts/VisualDebugContext', () => ({
  useVisualDebug: () => ({
    isVisualDebugEnabled: false,
    toggleVisualDebug: vi.fn(),
    isDevelopment: false,
    isDebugAllowed: false,
  }),
}))

// Mock next-auth/react (HamburgerMenu uses useSession)
vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: null, status: 'unauthenticated' }),
  signOut: vi.fn(),
  SessionProvider: ({ children }: { children: React.ReactNode }) => children,
}))

// Mock AbacusDisplayDropdown
vi.mock('../AbacusDisplayDropdown', () => ({
  AbacusDisplayDropdown: () => <div data-testid="abacus-dropdown">Dropdown</div>,
}))

// A lazy component the way the app loads one; the game's nav (GameNavContent)
// is reduced to what matters here: it renders an AppNavBar of its own
vi.mock('next/dynamic', async () => {
  const React = await import('react')
  return {
    default: (loader: () => Promise<React.ComponentType>) =>
      React.lazy(() => loader().then((Component) => ({ default: Component }))),
  }
})
vi.mock('../nav/GameNavContent', () => ({
  GameNavContent: ({ children }: { children: React.ReactNode }) => (
    <>
      <AppNavBar navSlot={<span>game</span>} />
      {children}
    </>
  ),
}))

// Plan of record A41 and Gitea #54: a live practice session's nav steps aside
// on every screen (`page`), and in a game break on a phone held sideways only
// (`short-landscape`); a game in the break wraps itself in its own
// PageWithNav and its nav steps aside the same way, and a game opened on its
// own keeps its nav
describe('PageWithNav: a nav beneath a page whose nav steps aside', () => {
  beforeEach(() => {
    mockUsePathname.mockReturnValue('/practice/student-1')
  })

  const navs = (container: HTMLElement) =>
    Array.from(container.querySelectorAll('[data-component="app-nav-bar"]'))
  const wrappers = (container: HTMLElement) =>
    Array.from(container.querySelectorAll('[data-nav-step-aside]'))

  it('a nested page (standard) steps aside too, its nav and its wrapper', () => {
    const { container } = render(
      <PageWithNav navStepsAside="page">
        <PageWithNav>
          <div data-testid="game">game</div>
        </PageWithNav>
      </PageWithNav>
    )

    expect(screen.getByTestId('game')).toBeInTheDocument()
    expect(navs(container)).toHaveLength(2)
    for (const nav of navs(container)) {
      expect(nav).toHaveAttribute('data-step-aside', 'page')
    }
    expect(wrappers(container)).toHaveLength(2)
    for (const wrapper of wrappers(container)) {
      expect(wrapper).toHaveAttribute('data-nav-step-aside', 'page')
    }
  })

  it('in a game break, a nested game page (navTitle) steps its nav aside on a short landscape screen only', async () => {
    const { container } = render(
      <PageWithNav navStepsAside="short-landscape">
        <Suspense fallback={null}>
          <PageWithNav navTitle="Card sorting">
            <div data-testid="game">game</div>
          </PageWithNav>
        </Suspense>
      </PageWithNav>
    )

    expect(await screen.findByTestId('game')).toBeInTheDocument()
    expect(navs(container)).toHaveLength(2)
    for (const nav of navs(container)) {
      expect(nav).toHaveAttribute('data-step-aside', 'short-landscape')
    }
  })

  it('a page on its own keeps its nav (standard)', () => {
    const { container } = render(
      <PageWithNav>
        <div data-testid="game">game</div>
      </PageWithNav>
    )

    expect(navs(container)).toHaveLength(1)
    expect(navs(container)[0]).not.toHaveAttribute('data-step-aside')
    expect(wrappers(container)).toHaveLength(0)
  })

  it('a game page on its own keeps its nav (navTitle)', async () => {
    const { container } = render(
      <Suspense fallback={null}>
        <PageWithNav navTitle="Card sorting">
          <div data-testid="game">game</div>
        </PageWithNav>
      </Suspense>
    )

    expect(await screen.findByTestId('game')).toBeInTheDocument()
    expect(navs(container)).toHaveLength(1)
    expect(navs(container)[0]).not.toHaveAttribute('data-step-aside')
  })
})
