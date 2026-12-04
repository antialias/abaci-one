'use client'

import { createContext, useContext } from 'react'

/**
 * How a page's site bar steps aside (`PageWithNav navStepsAside`):
 * - `page`: on every screen (a live practice session, whose slim bar carries
 *   the site's menu; plan of record A41)
 * - `short-landscape`: only on a short landscape screen, a phone held
 *   sideways (the practice session's game break; Gitea #54)
 */
export type NavStepAside = 'page' | 'short-landscape'

/**
 * A page whose site bar steps aside says how to everything inside it: a nav
 * rendered beneath it (a game's own, in the practice session's game break)
 * steps aside the same way, and outside such a page every nav keeps its place
 */
export const NavStepAsideContext = createContext<NavStepAside | undefined>(undefined)

/** How a page above this one asks its navs to step aside, if it does */
export const useInheritedNavStepAside = () => useContext(NavStepAsideContext)
