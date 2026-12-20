/**
 * Modular columns (Gitea #30) — the panel is now three components, one per
 * studio question: ConstructionControl (design rail: what it IS),
 * ModularFitPanel (print options: what it asks of a printer) and ModuleKitExport
 * (files: what you're committing to). Each is thin wiring over a contract, and
 * every contract is pinned here: seam_mode and joint_type flow through the ONE
 * store setter (and the sliding clamp rides the joint change); verdicts and the
 * size delta come from the shared model (never a second copy of the arithmetic);
 * the coupon rides the single-pass escape hatch with the fit in the filename;
 * the kit rides the snapshot-once bundle into buildModuleKit and is unreachable
 * outside modular mode; and the coupon/kit interlock survives the split, carried
 * by the busy prop their common owner (FabricationRail) holds. The kit build
 * itself has its own suite over real STL soups — here it's a stubbed
 * collaborator (moduleKitPlan stays real: the hint line quotes it).
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAbacusStudio } from '../AbacusStudioContext'
import { defaultParams, type FilamentMap, type Params } from '../abacus-model'
import { buildModuleKit, type ModuleExportParts, type ModuleKit } from '../abacus-module-kit'
import { ConstructionControl } from '../ConstructionControl'
import {
  ModularFitPanel,
  ModuleKitExport,
  modularSizeDelta,
  type SeamBusy,
} from '../ModularSeamPanel'

vi.mock('../AbacusStudioContext', () => ({
  useAbacusStudio: vi.fn(),
}))

vi.mock('../abacus-module-kit', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../abacus-module-kit')>()
  return { ...actual, buildModuleKit: vi.fn() }
})

// All five bead roles pinned to one spool → a single mid variant, so the
// 13-col default plan is exactly 3 files (left, mid ×11, right) = 13 pieces.
const fm: FilamentMap = {
  slots: ['#1a1a1a', '#e11d48'],
  frame: 0,
  markerWhite: 0,
  markerBlack: 0,
  beadRoles: [1, 1, 1, 1, 1],
  markerContrast: 21,
  feet: 0,
}

const set = vi.fn()
const requestExportPass = vi.fn()
const requestExportModuleParts = vi.fn()

function studio(params: Partial<Params> = {}, overrides: Record<string, unknown> = {}) {
  vi.mocked(useAbacusStudio).mockReturnValue({
    params: { ...defaultParams, ...params },
    set,
    requestExportPass,
    requestExportModuleParts,
    exporterReady: true,
    filamentMap: fm,
    catalog: { spools: [{ name: 'Matte Black' }, { name: 'Crimson' }] },
    ...overrides,
    // biome-ignore lint/suspicious/noExplicitAny: partial context value
  } as any)
}

/** The two print-rail halves as the rail mounts them: different sections, one
 *  shared "a render is in flight" lock. */
function SeamDownloads() {
  const [busy, setBusy] = useState<SeamBusy>(null)
  return (
    <>
      <ModularFitPanel busy={busy} onBusy={setBusy} />
      <ModuleKitExport busy={busy} onBusy={setBusy} />
    </>
  )
}

const modularParts = (): ModuleExportParts => ({
  left: new ArrayBuffer(84),
  mid: new ArrayBuffer(84),
  right: new ArrayBuffer(84),
  leftFeet: null,
  midFeet: null,
  rightFeet: null,
  leftText: [],
  rightText: [],
  params: { ...defaultParams, seam_mode: 'modular' },
})

const fakeKit = (): ModuleKit => ({
  bytes: new Uint8Array([0x50, 0x4b]),
  filename: 'abacus-modular-kit-vertical-snap-13col-x1-fit0.1.zip',
  modules: [],
})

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

// jsdom implements neither object URLs nor anchor navigation — capture the
// download names instead of letting a.click() try to navigate.
let downloads: string[]
const realClick = HTMLAnchorElement.prototype.click

beforeEach(() => {
  vi.clearAllMocks()
  studio()
  downloads = []
  URL.createObjectURL = vi.fn(() => 'blob:mock')
  URL.revokeObjectURL = vi.fn()
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    downloads.push(this.download)
  }
})

afterEach(() => {
  HTMLAnchorElement.prototype.click = realClick
})

describe('ConstructionControl (design rail)', () => {
  it('modularSizeDelta: seams widen the row and never the depth', () => {
    const d = modularSizeDelta(defaultParams)
    expect(d.modular[0]).toBeGreaterThan(d.mono[0])
    expect(d.modular[1]).toBeCloseTo(d.mono[1], 10)
  })

  it('modular: the option list quotes both footprints and the seam cost, and nests the joint', () => {
    studio({ seam_mode: 'modular' })
    const { container } = render(<ConstructionControl />)
    const d = modularSizeDelta({ ...defaultParams, seam_mode: 'modular' })
    const mono = container.querySelector(
      '[data-element="abacus-construction-choice-option"][data-value="mono"]'
    )
    const modular = container.querySelector(
      '[data-element="abacus-construction-choice-option"][data-value="modular"]'
    )
    expect(mono?.textContent).toContain(`${d.mono[0].toFixed(1)} × ${d.mono[1].toFixed(1)} mm`)
    expect(modular?.textContent).toContain(`${(d.modular[0] - d.mono[0]).toFixed(1)} mm wider`)
    expect(modular?.textContent).toContain(
      `${d.modular[0].toFixed(1)} × ${d.modular[1].toFixed(1)} mm`
    )
    expect(modular?.textContent).toContain('any subset stands')
    expect(modular?.getAttribute('data-selected')).toBe('true')
    // the module-only controls live INSIDE the selected option, not under the list
    const details = modular?.querySelector('[data-element="abacus-construction-choice-details"]')
    expect(details?.querySelector('[data-element="modular-joint-type"]')).not.toBeNull()
    expect(details?.querySelector('[data-element="modular-print-pointer"]')).not.toBeNull()
    expect(mono?.querySelector('[data-element="abacus-construction-choice-details"]')).toBeNull()
  })

  it('one piece: its option is selected and carries no nested controls', () => {
    studio({ seam_mode: 'mono' })
    const { container } = render(<ConstructionControl />)
    const d = modularSizeDelta(defaultParams)
    const mono = container.querySelector(
      '[data-element="abacus-construction-choice-option"][data-value="mono"]'
    )
    expect(mono?.getAttribute('data-selected')).toBe('true')
    expect(mono?.textContent).toContain(`${d.mono[0].toFixed(1)} × ${d.mono[1].toFixed(1)} mm`)
    expect(
      container.querySelector('[data-element="abacus-construction-choice-details"]')
    ).toBeNull()
    expect(container.querySelector('[data-element="modular-joint-type"]')).toBeNull()
  })

  it('the option list writes seam_mode through the one store setter', () => {
    render(<ConstructionControl />)
    fireEvent.click(screen.getByText('Column modules'))
    expect(set).toHaveBeenCalledWith('seam_mode', 'modular')
  })

  it('…and back to mono when already modular', () => {
    studio({ seam_mode: 'modular' })
    render(<ConstructionControl />)
    fireEvent.click(screen.getByText('One piece'))
    expect(set).toHaveBeenCalledWith('seam_mode', 'mono')
  })

  it('hides the joint question until there is a joint', () => {
    const { container } = render(<ConstructionControl />)
    expect(container.querySelector('[data-action="select-modular-joint-type"]')).toBeNull()
    expect(container.querySelector('[data-element="modular-joint-explanation"]')).toBeNull()
  })

  it('selects the joint topology and explains it in three sentences', () => {
    studio({ seam_mode: 'modular', joint_type: 'sliding_dovetail', joint_fit: 0.11 })
    const { container } = render(<ConstructionControl />)
    const select = container.querySelector('[data-action="select-modular-joint-type"]')
    expect(select).toHaveValue('sliding_dovetail')
    expect(
      container.querySelector('[data-element="modular-joint-explanation"]')?.textContent
    ).toContain('slides in from the back')
    fireEvent.change(select!, { target: { value: 'vertical_snap' } })
    expect(set).toHaveBeenCalledWith('joint_type', 'vertical_snap')
  })

  it('clamps an out-of-range fit onto the sliding ladder when the joint changes', () => {
    studio({ seam_mode: 'modular', joint_type: 'vertical_snap', joint_fit: 0.25 })
    const { container } = render(<ConstructionControl />)
    fireEvent.change(container.querySelector('[data-action="select-modular-joint-type"]')!, {
      target: { value: 'sliding_dovetail' },
    })
    expect(set).toHaveBeenCalledWith('joint_type', 'sliding_dovetail')
    expect(set).toHaveBeenCalledWith('joint_fit', 0.1)
  })

  it('points at the print rail for the tuning it does not own', () => {
    studio({ seam_mode: 'modular' })
    render(<ConstructionControl />)
    expect(screen.getByText(/seam coupon under Print options/)).toBeInTheDocument()
  })
})

describe('ModularFitPanel + ModuleKitExport (print rail)', () => {
  it('shows the wood-PLA strain provenance when every verdict passes', () => {
    studio({ seam_mode: 'modular' })
    const { container } = render(<ModularFitPanel />)
    const ok = container.querySelector('[data-element="modular-seam-verdict-ok"]')
    // 45/64 % at stock constants — the flexure-gate number, shown as provenance
    const words = ok?.querySelector('[data-element="status-line-text"]')
    expect(words?.textContent).toBe('Fit OK · strain 0.70% of 1.0%')
    // the full sentence is one hover away…
    expect(words?.getAttribute('title')).toMatch(/snap-clip strain 0\.70% \(wood-PLA gate 1\.0%\)/)
    expect(container.querySelector('[data-element="modular-seam-verdict-bad"]')).toBeNull()
  })

  it('…and one tap away: the whole OK sentence opens behind Details', () => {
    // a hover title alone leaves touch and keyboard with no way to read it
    studio({ seam_mode: 'modular' })
    const { container } = render(<ModularFitPanel />)
    expect(screen.queryByText(/wood-PLA gate/)).toBeNull()
    fireEvent.click(screen.getByText('Details'))
    const layer = document.querySelector('[data-element="modular-seam-verdict-reasons"]')
    expect(layer?.textContent).toMatch(/snap-clip strain 0\.70% \(wood-PLA gate 1\.0%\)/)
    expect(container.querySelector('[data-element="modular-fit-panel"]')?.contains(layer)).toBe(
      false
    )
  })

  it('the verdict button is one button at one width in both states', () => {
    studio({ seam_mode: 'modular' })
    const { container, rerender } = render(<ModularFitPanel />)
    const chip = () =>
      container.querySelector('[data-action="toggle-seam-verdict"]') as HTMLButtonElement
    const okWidth = chip().style.minWidth
    expect(okWidth).not.toBe('')
    expect(chip().textContent).toBe('Details')
    studio({ scale_factor: 0.6, seam_mode: 'modular' })
    rerender(<ModularFitPanel />)
    expect(chip().textContent).toBe('Why?')
    expect(chip().style.minWidth).toBe(okWidth)
  })

  it('does not announce the strain on every step of the drag, but does announce a failure', () => {
    studio({ seam_mode: 'modular' })
    const { container, rerender } = render(<ModularFitPanel />)
    const ok = container.querySelector('[data-element="modular-seam-verdict-ok"]')
    expect(ok?.getAttribute('role')).toBeNull()
    studio({ scale_factor: 0.6, seam_mode: 'modular' })
    rerender(<ModularFitPanel />)
    const bad = container.querySelector('[data-element="modular-seam-verdict-bad"]')
    expect(bad?.getAttribute('role')).toBe('status')
  })

  it('the verdict is one line above the slider in both states, its reasons on a layer', () => {
    const panel = (c: HTMLElement) =>
      c.querySelector('[data-element="modular-fit-panel"]') as HTMLElement
    const shape = (c: HTMLElement) =>
      [...panel(c).children].map(
        (el) => el.getAttribute('data-element') ?? el.getAttribute('data-component') ?? el.tagName
      )
    studio({ seam_mode: 'modular' })
    const { container, rerender } = render(<ModularFitPanel />)
    const okShape = shape(container)
    // drag the scale far enough to fail: the same children, in the same places
    studio({ scale_factor: 0.6, seam_mode: 'modular' })
    rerender(<ModularFitPanel />)
    const badShape = shape(container)
    expect(badShape).toHaveLength(okShape.length)
    expect(okShape.indexOf('modular-seam-verdict-ok')).toBe(
      badShape.indexOf('modular-seam-verdict-bad')
    )
    const bad = container.querySelector('[data-element="modular-seam-verdict-bad"]') as HTMLElement
    expect(bad.getAttribute('data-component')).toBe('studio-status-line')
    expect(bad.textContent).toContain('Joint won’t fit')
    // the failing rows are not in the flow until asked for
    expect(screen.queryByText(/clip socket leaves/)).toBeNull()
    fireEvent.click(screen.getByText('Why?'))
    const layer = document.querySelector('[data-element="modular-seam-verdict-reasons"]')
    expect(layer?.textContent).toMatch(/clip socket leaves/)
    expect(panel(container).contains(layer)).toBe(false)
  })

  it('an export error appears in a slot that was already there', async () => {
    requestExportPass.mockRejectedValue(new Error('no triangles'))
    const { container } = render(<ModularFitPanel />)
    const panel = container.querySelector('[data-element="modular-fit-panel"]') as HTMLElement
    const before = panel.children.length
    const slot = container.querySelector('[data-element="modular-seam-coupon-error-slot"]')
    expect((slot as HTMLElement).style.height).toBe('22px')
    fireEvent.click(screen.getByText('⬇ Seam coupon (STL)'))
    await screen.findByText(/Export failed: no triangles/)
    expect(panel.children.length).toBe(before)
    expect(container.querySelector('[data-element="modular-seam-coupon-error"]')).not.toBeNull()
  })

  it('a long export error can be read whole behind Details, not only on hover', async () => {
    const long = `the seam_coupon render has no triangles ${'and more '.repeat(20)}`.trim()
    requestExportPass.mockRejectedValue(new Error(long))
    const { container } = render(<ModularFitPanel />)
    fireEvent.click(screen.getByText('⬇ Seam coupon (STL)'))
    await screen.findByText(/Export failed: the seam_coupon/)
    const line = container.querySelector('[data-element="modular-seam-coupon-error"]') as Element
    fireEvent.click(line.querySelector('[data-action="export-error-details"]') as Element)
    const layer = document.querySelector('[data-element="modular-seam-coupon-error-details"]')
    expect(layer?.textContent).toContain(long)
    expect(container.contains(layer)).toBe(false)
  })

  it('a failing seamFit blocks both downloads and names the knobs', () => {
    // S = 0.6 trips exactly clip_walls, seat, module_feet (pinned in CP4)
    studio({ scale_factor: 0.6, seam_mode: 'modular' })
    const { container } = render(<SeamDownloads />)
    expect(container.querySelector('[data-element="modular-seam-verdict-bad"]')).not.toBeNull()
    fireEvent.click(screen.getByText('Why?'))
    expect(screen.getByText(/clip socket leaves/)).toBeInTheDocument()
    expect(screen.getByText(/bottom seat/)).toBeInTheDocument()
    expect(screen.getByText(/module feet/)).toBeInTheDocument()
    expect((screen.getByText('⬇ Seam coupon (STL)') as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByText('⬇ Module print kit (.zip)') as HTMLButtonElement).disabled).toBe(true)
  })

  it('keeps the feet-free coupon available when only module-foot checks fail', () => {
    studio({ seam_mode: 'modular', feet_mode: 'adhesive', feet_w: 9.5 })
    render(<SeamDownloads />)
    fireEvent.click(screen.getByText('Why?'))
    expect(screen.getByText(/stick-on bumper doesn’t fit/)).toBeInTheDocument()
    expect((screen.getByText('⬇ Seam coupon (STL)') as HTMLButtonElement).disabled).toBe(false)
    expect((screen.getByText('⬇ Module print kit (.zip)') as HTMLButtonElement).disabled).toBe(true)
  })

  it('the kit needs modular mode; the coupon is gated on geometry alone', () => {
    render(<SeamDownloads />) // defaults: mono, everything passing
    expect((screen.getByText('⬇ Seam coupon (STL)') as HTMLButtonElement).disabled).toBe(false)
    const kit = screen.getByText('⬇ Module print kit (.zip)') as HTMLButtonElement
    expect(kit.disabled).toBe(true)
    expect(kit.title).toBe('Switch to modular columns first')
  })

  it('both buttons wait for the exporter chunk', () => {
    studio({ seam_mode: 'modular' }, { exporterReady: false })
    render(<SeamDownloads />)
    const coupon = screen.getByText('⬇ Seam coupon (STL)') as HTMLButtonElement
    expect(coupon.disabled).toBe(true)
    expect(coupon.title).toBe('Preparing the 3D exporter…')
    expect((screen.getByText('⬇ Module print kit (.zip)') as HTMLButtonElement).disabled).toBe(true)
  })

  it('coupon: single-pass escape hatch, fit and scale in the filename', async () => {
    requestExportPass.mockResolvedValue(new ArrayBuffer(84))
    render(<ModularFitPanel />)
    fireEvent.click(screen.getByText('⬇ Seam coupon (STL)'))
    await waitFor(() => expect(downloads).toHaveLength(1))
    expect(requestExportPass).toHaveBeenCalledWith({ only: 'seam_coupon' })
    expect(downloads[0]).toBe(
      `abacus-seam-coupon-vertical-snap-fit${defaultParams.joint_fit}-x${defaultParams.scale_factor}.stl`
    )
  })

  it('shows the sliding topology’s own guidance and strain', () => {
    studio({ seam_mode: 'modular', joint_type: 'sliding_dovetail', joint_fit: 0.11 })
    const { container } = render(<ModularFitPanel />)
    expect(screen.getByText(/bounded plate contains 0\.10, 0\.11, and 0\.12/)).toBeInTheDocument()
    // one flexure in this topology — the detent's male tongue — so the ok line
    // carries its strain alongside the self-holding taper
    const ok = container.querySelector('[data-element="modular-seam-verdict-ok"]')
    const words = ok?.querySelector('[data-element="status-line-text"]')
    expect(words?.textContent).toBe('Fit OK · strain 0.69% of 1.0%')
    const full = words?.getAttribute('title')
    expect(full).toContain('self-holding')
    expect(full).toMatch(/detent strain 0\.69%/)
  })

  it('sliding coupon filename carries the stable joint slug', async () => {
    requestExportPass.mockResolvedValue(new ArrayBuffer(84))
    studio({ joint_type: 'sliding_dovetail', joint_fit: 0.11 })
    render(<ModularFitPanel />)
    fireEvent.click(screen.getByText('⬇ Seam coupon (STL)'))
    await waitFor(() => expect(downloads).toHaveLength(1))
    expect(downloads[0]).toBe('abacus-seam-coupon-sliding-dovetail-fit0.11-x1.stl')
  })

  it('kit: snapshot bundle → buildModuleKit with the live map and spool names', async () => {
    studio({ seam_mode: 'modular' })
    const parts = modularParts()
    requestExportModuleParts.mockResolvedValue(parts)
    vi.mocked(buildModuleKit).mockReturnValue(fakeKit())
    render(<ModuleKitExport />)
    fireEvent.click(screen.getByText('⬇ Module print kit (.zip)'))
    await waitFor(() => expect(downloads).toHaveLength(1))
    expect(buildModuleKit).toHaveBeenCalledWith({
      parts,
      filamentMap: fm,
      slotLabels: ['Matte Black', 'Crimson'],
    })
    expect(downloads[0]).toBe(fakeKit().filename)
  })

  it('quotes the real kit plan in the hint', () => {
    studio({ seam_mode: 'modular' })
    render(<ModuleKitExport />)
    expect(
      screen.getByText(
        'One 3MF per bead-color variant; print counts are in the filenames and the README.'
      )
    ).toBeInTheDocument()
  })

  it('locks both downloads while one render is in flight', async () => {
    studio({ seam_mode: 'modular' })
    let finish!: (v: ModuleExportParts) => void
    requestExportModuleParts.mockReturnValue(
      new Promise<ModuleExportParts>((r) => {
        finish = r
      })
    )
    vi.mocked(buildModuleKit).mockReturnValue(fakeKit())
    render(<SeamDownloads />)
    fireEvent.click(screen.getByText('⬇ Module print kit (.zip)'))
    expect(await screen.findByText('Rendering module passes…')).toBeInTheDocument()
    expect((screen.getByText('⬇ Seam coupon (STL)') as HTMLButtonElement).disabled).toBe(true)
    finish(modularParts())
    await waitFor(() => expect(screen.getByText('⬇ Module print kit (.zip)')).toBeInTheDocument())
    expect(downloads).toHaveLength(1)
  })

  it('a rejected render surfaces in place instead of vanishing', async () => {
    requestExportPass.mockRejectedValue(new Error('the seam_coupon render has no triangles'))
    render(<ModularFitPanel />)
    fireEvent.click(screen.getByText('⬇ Seam coupon (STL)'))
    expect(await screen.findByText(/Export failed: .*no triangles/)).toBeInTheDocument()
    expect(downloads).toHaveLength(0)
  })

  it('the kit wears the primary style only when nothing else in the rail does', () => {
    studio({ seam_mode: 'modular' })
    const { rerender } = render(<ModuleKitExport />)
    expect(screen.getByText('⬇ Module print kit (.zip)').style.background).not.toContain('gradient')
    rerender(<ModuleKitExport primary />)
    expect(screen.getByText('⬇ Module print kit (.zip)').style.background).toContain('gradient')
  })
})
