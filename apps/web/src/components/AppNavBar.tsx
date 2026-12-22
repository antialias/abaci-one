'use client'

import * as Tooltip from '@radix-ui/react-tooltip'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import React, { useContext, useMemo } from 'react'
import { css } from '../../styled-system/css'
import { container, hstack } from '../../styled-system/patterns'
import { type NavDesktopBreakpoint, navItemsFor } from '../config/navItems'
import { Z_INDEX } from '../constants/zIndex'
import { useDeploymentInfoPanel } from '@tidepool/debug-panel'
import { useFullscreen } from '../contexts/FullscreenContext'
// Import HomeHeroContext for optional usage
import type { Subtitle } from '../data/abaciOneSubtitles'
import { getRandomSubtitle } from '../data/abaciOneSubtitles'
import { type NavStepAside, useInheritedNavStepAside } from './nav/navStepAside'
import { HamburgerMenu } from './nav/SiteMenu'

type HomeHeroContextValue = {
  subtitle: Subtitle
  isHeroVisible: boolean
} | null

/**
 * Per-breakpoint visibility classes for the desktop bar's progressive reveal.
 *
 * Written out rather than computed: Panda extracts styles by reading source, so
 * `css({ display: { base: 'none', [bp]: 'block' } })` with a variable key emits
 * no class at all and the link would simply never appear. Enumerating the four
 * keeps the CSS static while the lookup stays data-driven.
 */
const DESKTOP_DISPLAY: Record<NavDesktopBreakpoint, string> = {
  sm: css({ display: { base: 'none', sm: 'block' } }),
  md: css({ display: { base: 'none', md: 'block' } }),
  lg: css({ display: { base: 'none', lg: 'block' } }),
  xl: css({ display: { base: 'none', xl: 'block' } }),
}

// HomeHeroContext - imported dynamically to avoid circular deps
let HomeHeroContextModule: any = null
try {
  HomeHeroContextModule = require('../contexts/HomeHeroContext')
} catch {
  // Context not available
}

const HomeHeroContext: React.Context<HomeHeroContextValue> =
  HomeHeroContextModule?.HomeHeroContext || React.createContext<HomeHeroContextValue>(null)

// Use HomeHeroContext without requiring it
function useOptionalHomeHero(): HomeHeroContextValue {
  return useContext(HomeHeroContext)
}

interface AppNavBarProps {
  variant?: 'full' | 'minimal'
  navSlot?: React.ReactNode
  /** Hidden, on every screen or a short landscape one (`PageWithNav navStepsAside`; globals.css) */
  stepAside?: NavStepAside
}

/**
 * Minimal navigation for game pages - centered game context with hamburger menu
 */
function MinimalNav({
  isFullscreen,
  isArcadePage,
  pathname,
  navSlot,
  toggleFullscreen,
  exitFullscreen,
  router,
  stepAside,
}: {
  stepAside?: NavStepAside
  isFullscreen: boolean
  isArcadePage: boolean
  pathname: string | null
  navSlot: React.ReactNode
  toggleFullscreen: () => void
  exitFullscreen: () => void
  router: any
}) {
  return (
    <header
      data-component="app-nav-bar"
      data-variant="minimal"
      data-step-aside={stepAside}
      style={{
        position: 'fixed',
        top: '16px',
        left: '16px',
        right: '16px',
        zIndex: Z_INDEX.NAV_BAR,
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'flex-start',
        pointerEvents: 'none',
        // Set active nav height for content to use
        ['--app-nav-height' as any]: 'var(--app-nav-height-minimal)',
        // Use the variable for min-height to ensure consistency
        minHeight: 'var(--app-nav-height-minimal)',
      }}
      className={css({ _print: { display: 'none' } })}
    >
      {/* Hamburger Menu - positioned absolutely on left */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          pointerEvents: 'auto',
        }}
      >
        <HamburgerMenu
          isFullscreen={isFullscreen}
          isArcadePage={isArcadePage}
          pathname={pathname}
          toggleFullscreen={toggleFullscreen}
          router={router}
        />
      </div>

      {/* Centered Game Context */}
      {navSlot && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            padding: '8px 16px',
            background: isFullscreen ? 'rgba(0, 0, 0, 0.85)' : 'white',
            border: isFullscreen ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid #e5e7eb',
            borderRadius: '8px',
            boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)',
            backdropFilter: isFullscreen ? 'blur(15px)' : 'none',
            opacity: '0.95',
            transition: 'opacity 0.3s ease',
            pointerEvents: 'auto',
            maxWidth: 'calc(100% - 128px)', // Leave space for hamburger + margin
            whiteSpace: 'nowrap',
            overflow: 'visible',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.opacity = '1'
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.opacity = '0.95'
          }}
        >
          {navSlot}
          {isFullscreen && (
            <div
              style={{
                padding: '4px 8px',
                background: 'rgba(34, 197, 94, 0.2)',
                border: '1px solid rgba(34, 197, 94, 0.3)',
                borderRadius: '9999px',
                fontSize: '12px',
                color: 'rgb(134, 239, 172)',
                fontWeight: 600,
              }}
            >
              ✨ FULLSCREEN
            </div>
          )}
        </div>
      )}
    </header>
  )
}

export function AppNavBar({
  variant = 'full',
  navSlot,
  stepAside: stepAsideAsked,
}: AppNavBarProps) {
  // Asked by its page, or by a page above it (a game's nav in the practice
  // session's game break)
  const inheritedStepAside = useInheritedNavStepAside()
  const stepAside = inheritedStepAside ?? stepAsideAsked
  const pathname = usePathname()
  const router = useRouter()
  const isArcadePage = pathname?.startsWith('/arcade')
  const isVisionTrainingPage = pathname?.startsWith('/vision-training')
  const isToysPage = pathname?.startsWith('/toys/')
  const isHomePage = pathname === '/'
  const { isFullscreen, toggleFullscreen, exitFullscreen } = useFullscreen()
  const { open: openDeploymentInfo } = useDeploymentInfoPanel()
  const t = useTranslations('common.nav')

  // Try to get home hero context (if on homepage)
  const homeHero = useOptionalHomeHero()

  // Select a random subtitle once on mount (performance: won't change on re-renders)
  // Use homeHero subtitle if available, otherwise generate one
  const fallbackSubtitle = useMemo(() => getRandomSubtitle(), [])
  const subtitle = homeHero?.subtitle || fallbackSubtitle

  // Show branding unless we're on homepage with visible hero
  const showBranding = !isHomePage || !homeHero || !homeHero.isHeroVisible

  // Auto-detect variant based on context
  // Arcade pages and vision training pages use minimal nav with hamburger + centered content
  // This allows them to display their custom navSlot (game context, model selector, etc.)
  const actualVariant =
    variant === 'full' && (isArcadePage || isVisionTrainingPage || isToysPage) ? 'minimal' : variant

  // Mini nav for games/arcade (both fullscreen and non-fullscreen)
  if (actualVariant === 'minimal') {
    return (
      <MinimalNav
        isFullscreen={isFullscreen}
        isArcadePage={isArcadePage}
        pathname={pathname}
        navSlot={navSlot}
        toggleFullscreen={toggleFullscreen}
        exitFullscreen={exitFullscreen}
        router={router}
        stepAside={stepAside}
      />
    )
  }

  // Check if we should use transparent styling (when hero is visible on home page)
  const isTransparent = isHomePage && homeHero?.isHeroVisible

  return (
    <Tooltip.Provider delayDuration={200}>
      <header
        data-component="app-nav-bar"
        data-variant="full"
        data-step-aside={stepAside}
        style={{
          // Set active nav height for content to use
          ['--app-nav-height' as any]: 'var(--app-nav-height-full)',
          // Use the variable for min-height to ensure consistency
          minHeight: 'var(--app-nav-height-full)',
        }}
        className={css({
          // Nearly solid: its light text has to read over light pages too
          bg: isTransparent ? 'transparent' : 'rgba(17, 24, 39, 0.92)',
          backdropFilter: isTransparent ? 'none' : 'blur(12px)',
          shadow: isTransparent ? 'none' : 'lg',
          borderBottom: isTransparent ? 'none' : '1px solid',
          borderColor: isTransparent ? 'transparent' : 'rgba(139, 92, 246, 0.2)',
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          zIndex: Z_INDEX.NAV_BAR,
          transition: 'all 0.3s ease',
          // Hide when printing
          _print: { display: 'none' },
        })}
      >
        <div className={container({ maxW: '7xl', px: '4', py: '3' })}>
          <div
            className={hstack({
              justify: 'space-between',
              alignItems: 'center',
            })}
          >
            {/* Logo - conditionally shown based on hero visibility */}
            {showBranding ? (
              <Link
                href="/"
                className={css({
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0',
                  textDecoration: 'none',
                  _hover: {
                    '& > .brand-name': { color: 'rgba(196, 181, 253, 1)' },
                  },
                  opacity: 0,
                  animation: 'fadeIn 0.3s ease-out forwards',
                })}
              >
                <span
                  className={css({
                    fontSize: 'xl',
                    fontWeight: 'bold',
                    color: 'rgba(255, 255, 255, 0.95)',
                  })}
                >
                  Abaci One
                </span>
                <Tooltip.Root>
                  <Tooltip.Trigger asChild>
                    <span
                      className={css({
                        fontSize: 'xs',
                        fontWeight: 'medium',
                        color: 'rgba(196, 181, 253, 0.8)',
                        fontStyle: 'italic',
                        cursor: 'help',
                        whiteSpace: 'nowrap',
                        _hover: { color: 'rgba(196, 181, 253, 1)' },
                      })}
                    >
                      {subtitle.text}
                    </span>
                  </Tooltip.Trigger>
                  <Tooltip.Portal>
                    <Tooltip.Content
                      side="bottom"
                      align="start"
                      sideOffset={4}
                      className={css({
                        bg: 'gray.900',
                        color: 'white',
                        px: '3',
                        py: '2',
                        rounded: 'md',
                        fontSize: 'sm',
                        maxW: '250px',
                        shadow: 'lg',
                        zIndex: Z_INDEX.TOOLTIP,
                      })}
                    >
                      {subtitle.description}
                      <Tooltip.Arrow
                        className={css({
                          fill: 'gray.900',
                        })}
                      />
                    </Tooltip.Content>
                  </Tooltip.Portal>
                </Tooltip.Root>
              </Link>
            ) : (
              <div />
            )}

            <div className={hstack({ gap: '6', alignItems: 'center' })}>
              {/* Navigation Links - progressively hide as viewport narrows */}
              <nav className={hstack({ gap: '4' })}>
                {/* Progressively revealed as the viewport widens; each item
                    carries its own breakpoint. `?? 'sm'` is unreachable —
                    navItems.test.ts asserts every desktop item sets one. */}
                {navItemsFor('desktop').map((item) => (
                  <div key={item.href} className={DESKTOP_DISPLAY[item.desktopFrom ?? 'sm']}>
                    <NavLink href={item.href} currentPath={pathname} isTransparent={isTransparent}>
                      {t(item.labelKey)}
                    </NavLink>
                  </div>
                ))}
              </nav>

              {/* Hamburger Menu - always visible, contains all links + user actions */}
              <HamburgerMenu
                isFullscreen={false}
                isArcadePage={false}
                pathname={pathname}
                toggleFullscreen={toggleFullscreen}
                router={router}
              />
            </div>
          </div>
        </div>
      </header>

      {/* Keyframes for fade-in animation */}
      <style
        dangerouslySetInnerHTML={{
          __html: `
            @keyframes fadeIn {
              from {
                opacity: 0;
                transform: translateY(-5px);
              }
              to {
                opacity: 1;
                transform: translateY(0);
              }
            }
          `,
        }}
      />
    </Tooltip.Provider>
  )
}

function NavLink({
  href,
  currentPath,
  children,
  isTransparent,
}: {
  href: string
  currentPath: string | null
  children: React.ReactNode
  isTransparent?: boolean
}) {
  const isActive = currentPath === href || (href !== '/' && currentPath?.startsWith(href))

  return (
    <Link
      href={href}
      style={{
        backdropFilter: isTransparent ? 'blur(8px)' : 'none',
      }}
      className={css({
        px: { base: '4', md: '3' },
        py: { base: '3', md: '2' },
        minH: { base: '44px', md: 'auto' },
        minW: { base: '44px', md: 'auto' },
        fontSize: 'sm',
        fontWeight: 'medium',
        color: isTransparent
          ? isActive
            ? 'text.primary'
            : 'text.secondary'
          : isActive
            ? 'rgba(196, 181, 253, 1)'
            : 'rgba(209, 213, 219, 0.9)',
        bg: isTransparent
          ? isActive
            ? 'bg.muted'
            : 'bg.subtle'
          : isActive
            ? 'rgba(139, 92, 246, 0.2)'
            : 'transparent',
        border: isTransparent ? '1px solid' : 'none',
        borderColor: isTransparent
          ? isActive
            ? 'border.default'
            : 'border.subtle'
          : 'transparent',
        rounded: 'lg',
        transition: 'all',
        textDecoration: 'none',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxShadow: isTransparent ? '0 2px 8px rgba(0, 0, 0, 0.2)' : 'none',
        _hover: {
          color: isTransparent ? 'text.primary' : 'rgba(196, 181, 253, 1)',
          bg: isTransparent ? 'interactive.hover' : 'rgba(139, 92, 246, 0.25)',
          borderColor: isTransparent ? 'border.emphasis' : 'transparent',
          boxShadow: isTransparent ? '0 4px 12px rgba(0, 0, 0, 0.3)' : 'none',
        },
      })}
    >
      {children}
    </Link>
  )
}
