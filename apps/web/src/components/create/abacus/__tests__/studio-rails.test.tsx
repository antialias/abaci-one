/**
 * The two studio rails, as a division of labour (Gitea epic #5, PR A). Three
 * properties are structural rather than cosmetic, so they are pinned here:
 *
 *  1. PAPER PAYS FOR NOTHING. The sticker-sheet lane realizes the same design
 *     through intentOf — columns, resolved colors, markers — so the design rail
 *     must not ask it about size, construction, ink, feet or engraving.
 *  2. ONE PRIMARY ACTION. With a paired print service the submit is the point of
 *     the print rail and the files are a fallback in the secondary style; with
 *     no service the main FILE is the commitment and wears the cyan. Never two
 *     cyan buttons. The files keep ONE place either way — above the print
 *     section — so they never jump when the printer comes or goes.
 *  3. RIGHT RAIL, RIGHT QUESTION. Infill is how the thing is MADE, so it lives
 *     in the print rail and nowhere else — the design rail carried it for a
 *     while, which put a slicer question in front of people printing stickers.
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAbacusStudio } from '../AbacusStudioContext'
import { defaultParams, type FilamentMap, type Params } from '../abacus-model'
import { DesignInspectorRail } from '../DesignInspectorRail'
import { FabricationRail } from '../FabricationRail'

vi.mock('../AbacusStudioContext', () => ({ useAbacusStudio: vi.fn() }))

// The rails' heavy children are somebody else's suite: the 2D preview, the
// identity chip, the filament reconcile strip and the whole print panel. Stubbed
// to their presence, which is all these tests read.
vi.mock('@soroban/abacus-react', () => ({ AbacusReact: () => <div data-element="mock-hero" /> }))
vi.mock('@/components/shared/PlayerPicker', () => ({
  PlayerPicker: () => <div data-element="mock-player-picker" />,
}))
vi.mock('../DesignLinkChip', () => ({
  DesignLinkChip: () => <div data-element="mock-link-chip" />,
}))
vi.mock('../MyDesignsList', () => ({ MyDesignsList: () => <div data-element="mock-my-designs" /> }))
// …except for the two flags the rail hands them about a printer that stopped
// answering, which ARE the rail's to get right — echoed as data attributes.
vi.mock('../FilamentPlanPanel', () => ({
  FilamentPlanPanel: (props: {
    notAnswering?: boolean
    planIsEarlier?: boolean
    awaitingFirstAnswer?: boolean
  }) => (
    <div
      data-element="mock-filament-plan"
      data-not-answering={String(props.notAnswering)}
      data-plan-is-earlier={String(props.planIsEarlier)}
      data-awaiting-first-answer={String(props.awaitingFirstAnswer)}
    />
  ),
}))
vi.mock('../PrintPanel', () => ({
  PrintPanel: (props: {
    planNotAnswering?: boolean
    planPending?: boolean
    unavailable?: string | null
  }) => (
    <div
      data-element="mock-print-panel"
      data-plan-not-answering={String(props.planNotAnswering)}
      data-plan-pending={String(props.planPending)}
      data-unavailable={String(props.unavailable)}
    />
  ),
}))
vi.mock('../abacus-3mf', () => ({ buildAbacusThreeMf: vi.fn() }))

const fm: FilamentMap = {
  slots: ['#1a1a1a', '#e11d48'],
  frame: 0,
  markerWhite: 0,
  markerBlack: 0,
  beadRoles: [1, 1, 1, 1, 1],
  markerContrast: 21,
  feet: 0,
}

function studio(params: Partial<Params> = {}, overrides: Record<string, unknown> = {}) {
  // what the provider works out: paired, by the connections read once it lands
  const connections = (overrides.connections as unknown[] | undefined) ?? []
  vi.mocked(useAbacusStudio).mockReturnValue({
    printerExpected: connections.length > 0,
    params: { ...defaultParams, ...params },
    set: vi.fn(),
    fabrication: { kind: 'fdm' },
    profileId: 'stock',
    setProfileId: vi.fn(),
    profile: { label: 'Stock' },
    thhFilaments: {},
    connections: [],
    catalog: { spools: [{ name: 'Matte Black' }, { name: 'Crimson' }] },
    filamentMap: fm,
    servicePlan: null,
    solveResult: { reasons: [] },
    errors: [],
    warnings: [],
    exportBlocked: false,
    exporterReady: true,
    requestExportStl: vi.fn(),
    requestExportParts: vi.fn(),
    requestExportPass: vi.fn(),
    requestExportModuleParts: vi.fn(),
    ...overrides,
    // biome-ignore lint/suspicious/noExplicitAny: partial context value
  } as any)
}

const railProps = {
  selectedPlayerId: null,
  onSelectPlayer: vi.fn(),
  playerUnavailable: false,
  onDesignSaved: vi.fn(),
}

// jsdom lacks ResizeObserver, which the radix slider under DebugSlider needs.
beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
      // biome-ignore lint/suspicious/noExplicitAny: jsdom polyfill
    } as any
  }
})

beforeEach(() => {
  vi.clearAllMocks()
  studio()
})

describe('DesignInspectorRail — the paper lane is asked nothing a printer owns', () => {
  it('drops size, construction, ink, feet and writing on paper', () => {
    studio({}, { fabrication: { kind: 'paper' } })
    const { container } = render(<DesignInspectorRail {...railProps} />)

    expect(screen.queryByText('size ×')).toBeNull()
    expect(container.querySelector('[data-element="abacus-construction"]')).toBeNull()
    expect(container.querySelector('[data-element="abacus-text-fill"]')).toBeNull()
    expect(container.querySelector('[data-element="abacus-section-feet"]')).toBeNull()
    expect(screen.queryByText('Writing')).toBeNull()

    // …and still asks the two questions the sticker sheet honours, plus the
    // markers, which are the camera loop's input on BOTH outputs.
    expect(screen.getByText('columns')).toBeInTheDocument()
    expect(container.querySelector('[data-element="abacus-section-colors"]')).not.toBeNull()
    expect(screen.getByText('color scheme')).toBeInTheDocument()
    expect(screen.getByText('camera markers')).toBeInTheDocument()
  })

  it('asks all of them on the 3D-print lane', () => {
    const { container } = render(<DesignInspectorRail {...railProps} />)
    expect(screen.getByText('size ×')).toBeInTheDocument()
    expect(container.querySelector('[data-element="abacus-construction"]')).not.toBeNull()
    expect(container.querySelector('[data-element="abacus-text-fill"]')).not.toBeNull()
    expect(container.querySelector('[data-element="abacus-section-feet"]')).not.toBeNull()
    expect(screen.getByText('Writing')).toBeInTheDocument()
  })
})

describe('FabricationRail — one primary action', () => {
  /** Does the file button come BEFORE the print panel in the rail? (jsdom's
   *  querySelectorAll groups a comma selector by branch rather than by document
   *  order, so the two nodes are compared directly.) */
  const fileBeforePanel = (container: HTMLElement, fileSelector: string) => {
    const file = container.querySelector(fileSelector)
    const panel = container.querySelector('[data-element="mock-print-panel"]')
    if (!file || !panel) throw new Error(`missing ${fileSelector} or the print panel`)
    return Boolean(file.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING)
  }

  it('unpaired: the 3MF is the commitment — above the panel, in cyan', () => {
    const { container } = render(<FabricationRail />)
    expect(fileBeforePanel(container, '[data-action="export-3mf"]')).toBe(true)
    const btn = container.querySelector('[data-action="export-3mf"]') as HTMLElement
    expect(btn.style.background).toContain('gradient')
  })

  it('unpaired: one commitment card sits immediately before the primary 3MF action', () => {
    const { container } = render(<FabricationRail />)
    const card = container.querySelector('[data-element="print-commitment-card"]')!
    const action = container.querySelector('[data-action="export-3mf"]')!
    expect(container.querySelectorAll('[data-element="print-commitment-card"]')).toHaveLength(1)
    expect(Boolean(card.compareDocumentPosition(action) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(
      true
    )
    expect(card.querySelector('[data-line="pieces"]')?.textContent).toContain('One piece ·')
    const between = [...container.querySelectorAll('[data-action]')].filter(
      (node) =>
        Boolean(card.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        Boolean(node.compareDocumentPosition(action) & Node.DOCUMENT_POSITION_FOLLOWING)
    )
    expect(between).toHaveLength(0)
  })

  it('paired: the submit is the commitment — the files keep their place, secondary', () => {
    studio({}, { connections: [{ id: 'c1', name: 'Home printer' }] })
    const { container } = render(<FabricationRail />)
    // same place as unpaired: only the style says which action is primary
    expect(fileBeforePanel(container, '[data-action="export-3mf"]')).toBe(true)
    const btn = container.querySelector('[data-action="export-3mf"]') as HTMLElement
    expect(btn.style.background).not.toContain('gradient')
    expect(container.querySelectorAll('[data-element="print-commitment-card"]')).toHaveLength(0)
  })

  // paired is not the same as "can submit": a dead service or an empty roster
  // leaves the download as the only real action, so it takes the cyan and the
  // card comes up with it — instead of both hiding below a panel that can't act
  it.each([
    ['service unreachable', { thhFilaments: { unavailable: 'unreachable' } }],
    ['plan refused', { servicePlanUnavailable: 'unreachable' }],
    ['roster empty', { thhFilaments: { rosterEmpty: true } }],
  ] as const)('paired but %s: the download is the commitment again', (_label, overrides) => {
    studio({}, { connections: [{ id: 'c1', name: 'Home printer' }], ...overrides })
    const { container } = render(<FabricationRail />)
    expect(fileBeforePanel(container, '[data-action="export-3mf"]')).toBe(true)
    const btn = container.querySelector('[data-action="export-3mf"]') as HTMLElement
    expect(btn.style.background).toContain('gradient')
    const cards = container.querySelectorAll('[data-element="print-commitment-card"]')
    expect(cards).toHaveLength(1)
    expect(Boolean(cards[0].compareDocumentPosition(btn) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(
      true
    )
  })

  it('modular: the kit zip replaces the 3MF outright', () => {
    studio({ seam_mode: 'modular' })
    const { container } = render(<FabricationRail />)
    expect(container.querySelector('[data-action="export-3mf"]')).toBeNull()
    expect(container.querySelector('[data-action="export-stl"]')).toBeNull()
    expect(fileBeforePanel(container, '[data-action="download-module-kit"]')).toBe(true)
    const kit = container.querySelector('[data-action="download-module-kit"]') as HTMLElement
    expect(kit.style.background).toContain('gradient')
    expect(screen.getByText(/engraved marker pockets/)).toBeInTheDocument()
    const card = container.querySelector('[data-element="print-commitment-card"]')!
    expect(Boolean(card.compareDocumentPosition(kit) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)
  })

  it('modular: the joint fit and its coupon ride in Print options, not Files', () => {
    studio({ seam_mode: 'modular' })
    const { container } = render(<FabricationRail />)
    const options = container.querySelector('[data-element="abacus-section-print-options"]')
    expect(options?.querySelector('[data-element="modular-fit-panel"]')).not.toBeNull()
    expect(
      container
        .querySelector('[data-element="abacus-section-files"]')
        ?.querySelector('[data-element="modular-fit-panel"]')
    ).toBeNull()
  })
})

describe('FabricationRail — the printer’s one status line', () => {
  // The hooks keep the roster last read from the AMS and the mapping the printer
  // last gave. The rail's part: say what the printer is doing in ONE line that
  // is always there — it used to be a box that appeared above the mapping and
  // pushed it down — and keep the print setup on screen.
  // earlier today: the line then gives a time of day and no date
  const readAt = new Date().setHours(8, 54, 0, 0)
  const readTime = new Date(readAt).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  })
  // the fields the real studio always supplies for this, at their resting values
  const paired = (overrides: Record<string, unknown>) =>
    studio(
      {},
      {
        connections: [{ id: 'c1', name: 'Home printer' }],
        servicePlanUnavailable: null,
        printerNotAnswering: false,
        rosterNotAnswering: false,
        planNotAnswering: false,
        planPending: false,
        printerRechecking: false,
        recheckPrinter: vi.fn(),
        ...overrides,
      }
    )
  const line = (container: HTMLElement) =>
    container.querySelector('[data-element="printer-status"]') as HTMLElement | null
  const words = (container: HTMLElement) =>
    line(container)?.querySelector('[data-element="status-line-text"]') as HTMLElement | null
  const held = {
    printerNotAnswering: true,
    rosterNotAnswering: true,
    thhFilaments: { notAnswering: true, rosterReadAt: readAt, unavailable: null },
  }
  const answering = {
    thhFilaments: { notAnswering: false, rosterReadAt: readAt, unavailable: null },
  }

  it('is there in every state — the words change, the line does not come and go', () => {
    const states: [Record<string, unknown>, string, string][] = [
      [{ thhFilaments: { isLoading: true } }, 'busy', 'Asking your printer…'],
      [answering, 'ok', `Printer answering · filaments read ${readTime}`],
      [{ ...answering, planPending: true }, 'busy', 'Asking your printer…'],
      [held, 'warn', `Printer isn’t answering · showing filaments from ${readTime}`],
      [
        { thhFilaments: { unavailable: 'unreachable' } },
        'warn',
        'Print service unreachable right now',
      ],
      [
        { thhFilaments: { rosterEmpty: true, rosterReadAt: readAt, unavailable: null } },
        'warn',
        'No loaded filament to print with',
      ],
    ]
    for (const [overrides, tone, text] of states) {
      paired(overrides)
      const { container, unmount } = render(<FabricationRail />)
      expect(container.querySelectorAll('[data-element="printer-status"]')).toHaveLength(1)
      expect(line(container)?.getAttribute('data-tone')).toBe(tone)
      expect(words(container)?.textContent).toBe(text)
      unmount()
    }
    // unpaired too: nothing to ask, said in the same place
    studio()
    const { container } = render(<FabricationRail />)
    expect(line(container)).not.toBeNull()
  })

  it('no box is placed between the title and the mapping in any state', () => {
    for (const overrides of [answering, held, { thhFilaments: { isLoading: true } }]) {
      paired(overrides)
      const { container, unmount } = render(<FabricationRail />)
      expect(container.querySelector('[data-element="printer-not-answering"]')).toBeNull()
      expect(container.querySelector('[data-component="studio-notice"]')).toBeNull()
      unmount()
    }
  })

  it('says the printer is not answering, with when the AMS was last read, and keeps the setup up', () => {
    paired(held)
    const { container } = render(<FabricationRail />)
    // a time of day, in the reader's own locale — not a ticking "N min ago"
    expect(words(container)?.textContent).toContain(readTime)
    // the whole sentence is one hover away
    expect(words(container)?.getAttribute('title')).toContain(
      'Still showing the filaments last read from your AMS'
    )
    expect(
      container
        .querySelector('[data-element="mock-filament-plan"]')
        ?.getAttribute('data-not-answering')
    ).toBe('true')
    // the print panel is NOT told the service is unavailable: the setup stays
    expect(
      container.querySelector('[data-element="mock-print-panel"]')?.getAttribute('data-unavailable')
    ).toBe('null')
  })

  it('"Try again" asks the printer now; it reads "Checking…" while it does', () => {
    const recheckPrinter = vi.fn()
    paired({ ...held, recheckPrinter })
    const first = render(<FabricationRail />)
    const btn = first.container.querySelector('[data-action="recheck-printer"]') as HTMLElement
    expect(btn.textContent).toBe('Try again')
    fireEvent.click(btn)
    expect(recheckPrinter).toHaveBeenCalledTimes(1)
    const width = btn.style.minWidth
    first.unmount()

    paired({ ...held, recheckPrinter, printerRechecking: true })
    const { container } = render(<FabricationRail />)
    const busy = container.querySelector('[data-action="recheck-printer"]') as HTMLButtonElement
    expect(busy.textContent).toBe('Checking…')
    expect(busy.disabled).toBe(true)
    // one width for both labels, so the words beside it do not jump
    expect(width).not.toBe('')
    expect(busy.style.minWidth).toBe(width)
  })

  it('offers no "Try again" while the printer is answering or being asked', () => {
    for (const overrides of [answering, { thhFilaments: { isLoading: true } }]) {
      paired(overrides)
      const { container, unmount } = render(<FabricationRail />)
      expect(container.querySelector('[data-action="recheck-printer"]')).toBeNull()
      unmount()
    }
  })

  it('tells the print panel when the mapping on screen has not been checked', () => {
    // the print panel holds the submit on this — nothing prints on a mapping the
    // printer never judged for the design as it stands
    paired({ ...held, planNotAnswering: true })
    const { container } = render(<FabricationRail />)
    expect(
      container
        .querySelector('[data-element="mock-print-panel"]')
        ?.getAttribute('data-plan-not-answering')
    ).toBe('true')
  })

  it('tells the mapping whether its plan is an earlier answer — the studio’s reading, not the line’s', () => {
    // The print dock's "No loaded filament can print…" item comes from the
    // studio's reading. The mapping rows must use the same one, or a part reads
    // "waits for the printer" in one place and unplaceable in the other.
    const mapping = (container: HTMLElement) =>
      container.querySelector('[data-element="mock-filament-plan"]')

    // only the filament LIST went unanswered: the line says so, the plan is current
    paired({ ...held, planNotAnswering: false, planIsEarlier: false })
    const listOnly = render(<FabricationRail />)
    expect(mapping(listOnly.container)?.getAttribute('data-not-answering')).toBe('true')
    expect(mapping(listOnly.container)?.getAttribute('data-plan-is-earlier')).toBe('false')
    listOnly.unmount()

    // the mapping itself is held
    paired({ ...held, planNotAnswering: true, planIsEarlier: true })
    const heldPlan = render(<FabricationRail />)
    expect(mapping(heldPlan.container)?.getAttribute('data-plan-is-earlier')).toBe('true')
  })

  it('says in full only what is being held when the filament list is fresh', () => {
    // the list and the mapping fail separately: a list that just answered, with a
    // held mapping, is not "the filaments last read from your AMS". The line
    // keeps its one wording; the full sentence behind it says which is held
    paired({
      printerNotAnswering: true,
      rosterNotAnswering: false,
      planNotAnswering: true,
      thhFilaments: { notAnswering: false, rosterReadAt: readAt, unavailable: null },
    })
    const { container } = render(<FabricationRail />)
    expect(words(container)?.textContent).toBe(
      'Printer isn’t answering · showing filaments from 8:54 AM'
    )
    const full = words(container)?.getAttribute('title') ?? ''
    expect(full).toContain('Still showing the filament mapping it last gave.')
    expect(full).not.toContain('last read from your AMS')
    expect(full).toContain('Changes you make now get checked when it answers.')
  })

  it('tells the print panel while a changed design is still being checked', () => {
    // same rule as the outage, for the moment a plan is in flight: the submit
    // waits on the printer's answer for the design as it stands
    paired({ ...answering, planPending: true })
    const { container } = render(<FabricationRail />)
    expect(
      container
        .querySelector('[data-element="mock-print-panel"]')
        ?.getAttribute('data-plan-pending')
    ).toBe('true')
    expect(line(container)?.getAttribute('data-tone')).toBe('busy')
  })

  it.each([
    ['no roster was ever read', { thhFilaments: { unavailable: 'unreachable' } }],
    ['the mapping has nothing to hold', { servicePlanUnavailable: 'unreachable' }],
  ] as const)('says "unreachable", not "still showing…", when %s', (_label, overrides) => {
    // nothing earlier is on screen to explain, so "showing filaments from…" would
    // be describing something that is not there
    paired({ printerNotAnswering: true, ...overrides })
    const { container } = render(<FabricationRail />)
    expect(words(container)?.textContent).toBe('Print service unreachable right now')
    expect(container.querySelector('[data-action="recheck-printer"]')).not.toBeNull()
    expect(
      container.querySelector('[data-element="mock-print-panel"]')?.getAttribute('data-unavailable')
    ).toBe('unreachable')
  })
})

describe('FabricationRail — the mapping has its rows before the printer answers', () => {
  // The list used to be empty until the first answer, then grew a row per part
  // and pushed every control below it. The rail tells the list when an answer
  // may still be on its way; the list then draws every part as waiting.
  const awaiting = (container: HTMLElement) =>
    container
      .querySelector('[data-element="mock-filament-plan"]')
      ?.getAttribute('data-awaiting-first-answer')
  const paired = (overrides: Record<string, unknown>) =>
    studio(
      {},
      { connections: [{ id: 'c1', name: 'Home printer' }], planPending: false, ...overrides }
    )

  it('paired last time, connections not read yet: the rows wait without waiting for that read', () => {
    // the provider answers from this browser's memory until the read lands
    studio(
      {},
      {
        connections: [],
        printerExpected: true,
        planPending: false,
        thhFilaments: { isLoading: true },
      }
    )
    const { container } = render(<FabricationRail />)
    expect(awaiting(container)).toBe('true')
    // and the files already wear the secondary look they will keep
    const btn = container.querySelector('[data-action="export-3mf"]') as HTMLElement
    expect(btn.style.background).not.toContain('gradient')
  })

  it.each([
    ['the first filament read is in flight', { thhFilaments: { isLoading: true } }],
    ['the mapping is being asked for', { planPending: true }],
    ['the printer could not be reached yet', { thhFilaments: { unavailable: 'unreachable' } }],
    ['the service hit an error', { servicePlanUnavailable: 'error' }],
  ] as const)('waits while %s', (_label, overrides) => {
    paired(overrides)
    expect(awaiting(render(<FabricationRail />).container)).toBe('true')
  })

  it.each([
    ['the printer has answered', {}],
    ['the printer refused the design', { servicePlanUnavailable: 'refused' }],
    ['the credentials were rejected', { thhFilaments: { unavailable: 'unauthorized' } }],
  ] as const)('does not wait when %s — no answer is coming', (_label, overrides) => {
    paired(overrides)
    expect(awaiting(render(<FabricationRail />).container)).toBe('false')
  })

  it('does not wait with nothing paired', () => {
    studio({}, { thhFilaments: { isLoading: true }, planPending: true })
    expect(awaiting(render(<FabricationRail />).container)).toBe('false')
  })
})

describe('FabricationRail — the printability verdict rides on the profile menu', () => {
  // It used to be a box under the menu, above the bead-clearance slider whose
  // every step recomputes it — so dragging the slider moved the slider.
  const blocked = {
    solveResult: { reasons: [{ dim: 'rod' }] },
    errors: [{ dim: 'rod', message: 'The rods are thinner than this nozzle can print.' }],
    warnings: [],
    exportBlocked: true,
    scaleFix: 1.4,
    clearanceFix: null,
  }

  it('shows nothing when the design prints', () => {
    const { container } = render(<FabricationRail />)
    expect(container.querySelector('[data-action="toggle-solver-reasons"]')).toBeNull()
  })

  it('puts a trigger on the menu’s own label line, and the reasons on a layer', () => {
    studio({}, blocked)
    const { container } = render(<FabricationRail />)
    const profile = container.querySelector('[data-element="abacus-studio-profile"]') as HTMLElement
    const trigger = profile.querySelector('[data-action="toggle-solver-reasons"]') as HTMLElement
    expect(trigger.getAttribute('data-verdict')).toBe('errors')
    // closed: the reasons are nowhere in the rail
    expect(container.textContent).not.toContain('The rods are thinner')
    fireEvent.click(trigger)
    const layer = document.querySelector('[data-element="abacus-studio-solver-reasons"]')
    expect(layer?.textContent).toContain('The rods are thinner than this nozzle can print.')
    expect(layer?.querySelector('[data-action="apply-solver-fix"]')?.textContent).toContain(
      'Scale up to 1.4×'
    )
    // the layer is outside the rail's flow: it cannot push a control
    expect(container.contains(layer)).toBe(false)
  })

  it('warnings alone read as a heads-up, not a refusal', () => {
    studio(
      {},
      {
        solveResult: { reasons: [{ dim: 'bead' }] },
        errors: [],
        warnings: [{ dim: 'bead', message: 'Beads this small may fuse.' }],
      }
    )
    const { container } = render(<FabricationRail />)
    const trigger = container.querySelector('[data-action="toggle-solver-reasons"]') as HTMLElement
    expect(trigger.getAttribute('data-verdict')).toBe('warnings')
    expect(trigger.textContent).toBe('Heads up')
  })
})

describe('infill is a print question', () => {
  it('renders in the print rail and not in the design rail', () => {
    const { container: right } = render(<FabricationRail />)
    expect(right.querySelector('[data-element="abacus-infill-frame"]')).not.toBeNull()
    expect(
      right
        .querySelector('[data-element="abacus-section-print-options"]')
        ?.querySelector('[data-element="abacus-infill-frame"]')
    ).not.toBeNull()

    const { container: left } = render(<DesignInspectorRail {...railProps} />)
    expect(left.querySelector('[data-element="abacus-infill-frame"]')).toBeNull()
  })
})
