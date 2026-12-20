'use client'

// RailSlots — the right rail's two regions that never scroll.
//
// A rail used to be one scrolling column, and anything that had to say something
// (the printer stopped answering, two things stand between you and a print) was
// a box dropped between the controls. Every such box moved everything below it
// when it came, went or changed length — on a timer, under the pointer.
//
// So the rail has three regions now. The HEAD is pinned above the scrolling
// body and holds the rail's title and its one status line. The DOCK is pinned
// below it and holds the rail's one primary action with its readiness line. The
// body between them scrolls and holds controls only. A notice lives in the head,
// in the dock, in a fixed slot on the control it is about, or on a layer above
// the rail (`NoticeLayer`) — never between two controls. See
// `no-inflow-notices.test.ts`. The pictures this was built to are in
// docs/mockups/studio-notices/ (the rail's states, the layer open, the print
// section).
//
// The shell owns the two regions' DOM; the rail's content fills them from
// wherever its state lives, through a portal (`<RailHead>`, `<RailDock>`). That
// keeps the print panel's submit state where it is while its button renders in
// the dock. With no shell above (a unit test, a story) the content renders in
// place, so a test finds it without mounting the frame.

import { createContext, type ReactNode, useContext, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'

interface RailSlotTargets {
  head: HTMLElement | null
  dock: HTMLElement | null
  /** the rail itself — the box a layer opened from the rail must stay inside */
  rail: HTMLElement | null
}

const RailSlotsContext = createContext<RailSlotTargets | null>(null)

/**
 * The shell's half: two callback refs for the region elements, and the provider
 * value that hands them to the rail's content. State, not a ref object, so the
 * content re-renders into the regions once they are attached.
 */
export function useRailSlotTargets() {
  const [head, setHead] = useState<HTMLElement | null>(null)
  const [dock, setDock] = useState<HTMLElement | null>(null)
  const [rail, setRail] = useState<HTMLElement | null>(null)
  const targets = useMemo<RailSlotTargets>(() => ({ head, dock, rail }), [head, dock, rail])
  return { targets, setHead, setDock, setRail }
}

/**
 * The rail a layer is opened from, or null with no shell above. A `NoticeLayer`
 * keeps inside it, so a layer never spills over the 3D view beside the rail.
 */
export function useRailBoundary(): HTMLElement | null {
  return useContext(RailSlotsContext)?.rail ?? null
}

export function RailSlotsProvider({
  targets,
  children,
}: {
  targets: RailSlotTargets
  children: ReactNode
}) {
  return <RailSlotsContext.Provider value={targets}>{children}</RailSlotsContext.Provider>
}

function RailSlot({ region, children }: { region: 'head' | 'dock'; children: ReactNode }) {
  const targets = useContext(RailSlotsContext)
  // no shell above: render where we stand
  if (targets === null) return <>{children}</>
  const target = targets[region]
  // the shell is mounting; its region attaches in this same commit
  if (target === null) return null
  return createPortal(children, target)
}

/** Content for the rail's pinned head: its title and status line. */
export function RailHead({ children }: { children: ReactNode }) {
  return <RailSlot region="head">{children}</RailSlot>
}

/** Content for the rail's pinned dock: its one primary action and readiness line. */
export function RailDock({ children }: { children: ReactNode }) {
  return <RailSlot region="dock">{children}</RailSlot>
}
