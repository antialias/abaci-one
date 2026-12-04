'use client'

import { createContext, useContext } from 'react'

/**
 * A page whose site bar steps aside (`PageWithNav navStepsAside`: a live
 * practice session, plan of record A41) says so to everything inside it: a
 * nav rendered beneath it (a game's own, in the practice session's game
 * break) steps aside with it, and outside such a page every nav keeps its place
 */
export const NavStepAsideContext = createContext(false)

/** Whether a page above this one asks its navs to step aside */
export const useInheritedNavStepAside = () => useContext(NavStepAsideContext)
