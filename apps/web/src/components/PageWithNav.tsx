'use client'

import dynamic from 'next/dynamic'
import type React from 'react'
import { useContext } from 'react'
import { AppNavBar } from './AppNavBar'
import type { RosterWarning } from './nav/GameContextNav'
import type { PlayerBadge } from './nav/types'
import { PreviewModeContext } from '@/contexts/PreviewModeContext'
import { NavStepAsideContext, useInheritedNavStepAside } from './nav/navStepAside'

// Lazy load GameContextNav - it pulls in game mode hooks and arcade room components
// Only loaded when navTitle is provided (arcade games, not practice pages)
const GameContextNav = dynamic(() => import('./nav/GameContextNav').then((m) => m.GameContextNav), {
  ssr: false,
})

// Lazy load dialogs and notifications - these are rarely visible initially
const PlayerConfigDialog = dynamic(
  () => import('./nav/PlayerConfigDialog').then((m) => m.PlayerConfigDialog),
  { ssr: false }
)
const ModerationNotifications = dynamic(
  () => import('./nav/ModerationNotifications').then((m) => m.ModerationNotifications),
  { ssr: false }
)

// Lazy load the game nav content component - this contains the hooks
// that pull in GameModeContext and useRoomData (100KB+ of arcade dependencies)
const GameNavContent = dynamic(() => import('./nav/GameNavContent').then((m) => m.GameNavContent), {
  ssr: false,
})

interface PageWithNavProps {
  navTitle?: string
  navEmoji?: string
  gameName?: 'matching' | 'memory-quiz' | 'complement-race' // Internal game name for API
  emphasizePlayerSelection?: boolean
  disableFullscreenSelection?: boolean // Disable "Select Your Champions" overlay
  onExitSession?: () => void
  onSetup?: () => void
  onNewGame?: () => void
  children: React.ReactNode
  // Custom nav slot content (for non-game pages like vision-training)
  navSlot?: React.ReactNode
  /**
   * On a short landscape screen (a phone held sideways) the site's top bar
   * steps aside and the page starts at the top: the page has its own way
   * back (the practice session's bar; Gitea #54). Other screens: no change
   */
  stepAsideOnShortLandscape?: boolean
  // Game state for turn indicator
  currentPlayerId?: string
  playerScores?: Record<string, number>
  playerStreaks?: Record<string, number>
  playerBadges?: Record<string, PlayerBadge>
  // Game-specific roster warnings
  rosterWarning?: RosterWarning
  // Side assignments (for 2-player games like Rithmomachia)
  whitePlayerId?: string | null
  blackPlayerId?: string | null
  onAssignWhitePlayer?: (playerId: string | null) => void
  onAssignBlackPlayer?: (playerId: string | null) => void
  // Game phase (for showing spectating vs assign)
  gamePhase?: 'setup' | 'playing' | 'results'
  // Custom mode display (overrides player-count-based mode)
  customModeLabel?: string
  customModeEmoji?: string
  customModeColor?: string
}

/**
 * PageWithNav - Lightweight wrapper that conditionally loads game features
 *
 * For non-game pages (no navTitle): renders just AppNavBar + children
 * For game pages (with navTitle): lazy-loads GameNavContent which contains
 * the hooks for GameModeContext, useRoomData, etc.
 *
 * This reduces the practice session report page bundle by ~100KB by not
 * loading arcade game dependencies on non-game pages.
 */
export function PageWithNav({
  navTitle,
  navEmoji,
  gameName,
  emphasizePlayerSelection = false,
  disableFullscreenSelection = false,
  onExitSession,
  onSetup,
  onNewGame,
  children,
  currentPlayerId,
  playerScores,
  playerStreaks,
  playerBadges,
  rosterWarning,
  whitePlayerId,
  blackPlayerId,
  onAssignWhitePlayer,
  onAssignBlackPlayer,
  gamePhase,
  customModeLabel,
  customModeEmoji,
  customModeColor,
  navSlot,
  stepAsideOnShortLandscape = false,
}: PageWithNavProps) {
  // A page above this one (the practice session, for a game in its break)
  // may ask its navs to step aside: this page's does too
  const stepAside = useInheritedNavStepAside() || stepAsideOnShortLandscape
  // In preview mode, render just the children without navigation
  const previewMode = useContext(PreviewModeContext)
  if (previewMode?.isPreview) {
    return <>{children}</>
  }

  // For game pages (with navTitle), render the full GameNavContent
  // which includes all game-related hooks and components
  if (navTitle) {
    return (
      <GameNavContent
        navTitle={navTitle}
        navEmoji={navEmoji}
        gameName={gameName}
        emphasizePlayerSelection={emphasizePlayerSelection}
        disableFullscreenSelection={disableFullscreenSelection}
        onExitSession={onExitSession}
        onSetup={onSetup}
        onNewGame={onNewGame}
        currentPlayerId={currentPlayerId}
        playerScores={playerScores}
        playerStreaks={playerStreaks}
        playerBadges={playerBadges}
        rosterWarning={rosterWarning}
        whitePlayerId={whitePlayerId}
        blackPlayerId={blackPlayerId}
        onAssignWhitePlayer={onAssignWhitePlayer}
        onAssignBlackPlayer={onAssignBlackPlayer}
        gamePhase={gamePhase}
        customModeLabel={customModeLabel}
        customModeEmoji={customModeEmoji}
        customModeColor={customModeColor}
      >
        {children}
      </GameNavContent>
    )
  }

  // Standard path (no navTitle): AppNavBar + children with automatic nav offset.
  //
  // The wrapper div applies paddingTop to compensate for the fixed-position AppNavBar.
  // Pages should NOT add their own nav-height padding — it's handled here.
  //
  // The navTitle path above does NOT get this wrapper because those pages use
  // StandardGameLayout (which dynamically measures the nav height) or the
  // `with-fixed-nav` CSS class to handle the offset themselves.
  return (
    <>
      <AppNavBar navSlot={navSlot ?? null} stepAsideOnShortLandscape={stepAside} />
      {/* `data-nav-step-aside`: globals.css zeroes the nav height for this
          page on a short landscape screen; a nav beneath it steps aside too */}
      <div
        data-nav-step-aside={stepAside ? 'short-landscape' : undefined}
        style={{ paddingTop: 'var(--app-nav-height)' }}
      >
        <NavStepAsideContext.Provider value={stepAside}>{children}</NavStepAsideContext.Provider>
      </div>
    </>
  )
}
