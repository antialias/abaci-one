/**
 * The mapping panel is TOTAL over `materialize`'s output — including the rows
 * `materialize` has always been contractually allowed to produce and the panel
 * never handled: `spoolIndex: NO_SPOOL` for a role the service could not place.
 *
 * The first live end-to-end plans (THH#446 era) produced exactly that, and an
 * unguarded `catalog.spools[-1].name` took the entire panel down into the
 * fabrication error boundary. This render is the regression test: staging an
 * unplaced role must yield a labelled "no spool" row, not a throw.
 */
import { fireEvent, render } from '@testing-library/react'
import { beforeAll, describe, expect, it } from 'vitest'
import { exactMatchPlan, stubFilamentPlan } from '../__fixtures__/filament-plan-stub'
import type { FilamentCatalog, FilamentSpool } from '../abacus-catalog'
import { toAbacusDesign } from '../abacus-design'
import { defaultParams } from '../abacus-model'
import { FilamentPlanPanel } from '../FilamentPlanPanel'

const spool = (id: string, name: string, hex: string): FilamentSpool => ({
  id,
  name,
  hex,
  material: 'PLA',
})
const catalog: FilamentCatalog = {
  source: 'thh-ams',
  fetchedAt: '2026-08-18T00:00:00Z',
  spools: [spool('s-a', 'Matte Black', '#000000'), spool('s-b', 'Matte White', '#ffffff')],
}
const design = toAbacusDesign({ ...defaultParams, color_scheme: 'heaven-earth' }, 'test-profile')

const renderPanel = (
  extra: Parameters<typeof FilamentPlanPanel>[0] extends infer P ? Partial<P> : never
) =>
  render(
    <FilamentPlanPanel
      design={design}
      catalog={catalog}
      overrides={{}}
      onOverridesChange={() => {}}
      {...extra}
    />
  )

// jsdom lacks ResizeObserver, which the layer the warnings open on needs.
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

describe('FilamentPlanPanel — a role the service could not place', () => {
  it('renders a labelled unplaced row instead of crashing on spools[-1]', () => {
    const plan = stubFilamentPlan(
      design,
      catalog,
      {},
      {
        unplaced: ['bead-0'],
        status: 'unresolved',
      }
    )
    const { container, getAllByText } = renderPanel({ servicePlan: plan })
    const tile = container.querySelector(
      '[data-element="abacus-studio-role-tile"][data-role="bead-0"]'
    )
    expect(tile).not.toBeNull()
    expect(tile?.getAttribute('data-unplaced')).toBe('true')
    expect(getAllByText('no spool').length).toBeGreaterThan(0)
    // placed rows are untouched by the guard
    const placed = container.querySelector(
      '[data-element="abacus-studio-role-tile"][data-role="frame"]'
    )
    expect(placed?.getAttribute('data-unplaced')).toBe('false')
  })
})

describe('FilamentPlanPanel — a part added since the mapping on screen was asked', () => {
  // The mapping on screen is an earlier answer (in flight, or held while the
  // printer is not answering) and has no row for a part added since. The panel
  // must not say the roster can't serve it: nobody has asked.
  const withCols = (cols: number) =>
    toAbacusDesign({ ...defaultParams, color_scheme: 'place-value', cols }, 'test-profile')
  const four = withCols(4)
  const five = withCols(5)
  const tileOf = (container: HTMLElement, role: string) =>
    container.querySelector(`[data-element="abacus-studio-role-tile"][data-role="${role}"]`)

  it('says it waits for the printer, not "no spool", while the printer is not answering', () => {
    const { container, queryByText } = renderPanel({
      design: five,
      servicePlan: stubFilamentPlan(four, catalog),
      planIsEarlier: true,
      notAnswering: true,
    })
    const tile = tileOf(container, 'bead-4')
    expect(tile?.getAttribute('data-waiting')).toBe('true')
    expect(tile?.getAttribute('data-unplaced')).toBe('false')
    expect(queryByText('waits for the printer')).not.toBeNull()
    expect(queryByText('no spool')).toBeNull()
    // the parts the printer did match are untouched
    expect(tileOf(container, 'bead-0')?.getAttribute('data-waiting')).toBe('false')
    expect(tileOf(container, 'bead-0')?.getAttribute('data-unplaced')).toBe('false')
  })

  it('says the same for the seconds a changed design is being checked', () => {
    const { container, queryByText } = renderPanel({
      design: five,
      servicePlan: stubFilamentPlan(four, catalog),
      planIsEarlier: true,
    })
    expect(tileOf(container, 'bead-4')?.getAttribute('data-waiting')).toBe('true')
    expect(queryByText('waits for the printer')).not.toBeNull()
    expect(queryByText('no spool')).toBeNull()
  })

  it('still says "no spool" for a part the printer answered it cannot place', () => {
    const { container, getAllByText } = renderPanel({
      design: five,
      servicePlan: stubFilamentPlan(
        four,
        catalog,
        {},
        { unplaced: ['bead-1'], status: 'degraded' }
      ),
      planIsEarlier: true,
      notAnswering: true,
    })
    expect(tileOf(container, 'bead-1')?.getAttribute('data-unplaced')).toBe('true')
    expect(tileOf(container, 'bead-1')?.getAttribute('data-waiting')).toBe('false')
    expect(getAllByText('no spool')).toHaveLength(1)
    expect(tileOf(container, 'bead-4')?.getAttribute('data-waiting')).toBe('true')
  })

  it('says "no spool" when nothing more is coming: the plan is the answer and omits the part', () => {
    const { container, queryByText } = renderPanel({
      design: five,
      servicePlan: stubFilamentPlan(four, catalog),
    })
    expect(tileOf(container, 'bead-4')?.getAttribute('data-unplaced')).toBe('true')
    expect(tileOf(container, 'bead-4')?.getAttribute('data-waiting')).toBe('false')
    expect(queryByText('waits for the printer')).toBeNull()
  })

  it('goes by that alone: a printer that is not answering does not by itself make a part wait', () => {
    // Only the filament LIST went unanswered; the plan is the printer's answer to
    // this design. The rail's status line says "not answering" (it covers both),
    // and the print dock calls the part unplaced — so must this.
    const { container, queryByText } = renderPanel({
      design: five,
      servicePlan: stubFilamentPlan(four, catalog),
      notAnswering: true,
    })
    expect(tileOf(container, 'bead-4')?.getAttribute('data-unplaced')).toBe('true')
    expect(tileOf(container, 'bead-4')?.getAttribute('data-waiting')).toBe('false')
    expect(queryByText('waits for the printer')).toBeNull()
  })
})

describe('FilamentPlanPanel — nothing in it comes and goes', () => {
  // The owner's rule (2026-12-20): a notice may change what it says, never where
  // a control is. This panel sits above the profile menu and every print option,
  // so anything that changed its height moved all of them.
  const rows = (container: HTMLElement) =>
    container.querySelectorAll('[data-element="abacus-studio-mapping-row"]')
  const header = (container: HTMLElement) =>
    container.querySelector('[data-element="abacus-studio-mapping-header"]') as HTMLElement

  it('has a row for every part before the printer has answered at all', () => {
    // it used to be empty until the first answer, then grow a row per part
    const before = renderPanel({ awaitingFirstAnswer: true })
    const waitingRows = rows(before.container).length
    expect(waitingRows).toBeGreaterThan(0)
    for (const tile of before.container.querySelectorAll(
      '[data-element="abacus-studio-role-tile"]'
    )) {
      expect(tile.getAttribute('data-waiting')).toBe('true')
      expect(tile.getAttribute('data-unplaced')).toBe('false')
    }
    expect(before.queryByText('no spool')).toBeNull()
    // nothing to pick from yet, so no row opens
    expect(before.container.querySelector('[data-action="toggle-mapping-row"]')).toBeNull()
    before.unmount()

    // the answer changes what the rows say, not how many there are
    const after = renderPanel({
      awaitingFirstAnswer: false,
      servicePlan: stubFilamentPlan(design, catalog),
    })
    expect(rows(after.container)).toHaveLength(waitingRows)
  })

  it('without an answer on its way it stays empty-handed rather than pretending to wait', () => {
    // refused, or nothing paired: no answer is coming, so no "waits for the printer"
    const { queryByText } = renderPanel({ awaitingFirstAnswer: false })
    expect(queryByText('waits for the printer')).toBeNull()
  })

  it('goes by the printer’s answer once there is one, whatever the rail still says', () => {
    const { container } = renderPanel({
      awaitingFirstAnswer: true,
      servicePlan: stubFilamentPlan(design, catalog),
    })
    expect(
      container
        .querySelector('[data-element="abacus-studio-role-tile"][data-role="frame"]')
        ?.getAttribute('data-waiting')
    ).toBe('false')
  })

  it('keeps the filament’s name and material in one fixed-width block on every row', () => {
    // "PLA" and "TPU-AMS" are different widths; the tile to their left must not
    // sit in a different column per row, or shift when a row starts waiting
    const { container } = renderPanel({ servicePlan: stubFilamentPlan(design, catalog) })
    const blocks = [
      ...container.querySelectorAll<HTMLElement>('[data-element="abacus-studio-role-filament"]'),
    ]
    expect(blocks).toHaveLength(rows(container).length)
    // one class sets the width for all of them, and no row overrides it inline
    expect(new Set(blocks.map((b) => b.className)).size).toBe(1)
    expect(blocks[0].className).not.toBe('')
    for (const b of blocks) expect(b.getAttribute('style')).toBeNull()
  })

  it('says nothing about the printer in its header — the rail’s status line does', () => {
    const plan = stubFilamentPlan(design, catalog)
    for (const extra of [{}, { notAnswering: true }, { planIsEarlier: true, notAnswering: true }]) {
      const { container, unmount } = renderPanel({ servicePlan: plan, ...extra })
      expect(header(container).textContent).toContain('Filament mapping')
      expect(header(container).textContent).not.toMatch(/printer|asking|answering/i)
      unmount()
    }
  })

  it('puts the plan’s warnings behind a count in the header, on a layer above the panel', () => {
    // two spools for a design that wants more colours: the plan has things to say
    const { container } = renderPanel({ servicePlan: stubFilamentPlan(design, catalog) })
    // closed: no warning box anywhere in the panel's flow
    expect(container.querySelector('[data-element="abacus-studio-plan-warning"]')).toBeNull()
    const chip = container.querySelector('[data-action="toggle-plan-warnings"]') as HTMLElement
    expect(header(container).contains(chip)).toBe(true)
    fireEvent.click(chip)
    const layer = document.querySelector('[data-element="abacus-studio-plan-warnings"]')
    const shown = layer?.querySelectorAll('[data-element="abacus-studio-plan-warning"]') ?? []
    expect(shown.length).toBeGreaterThan(0)
    // the count on the chip is the number of warnings behind it
    expect(chip.textContent).toBe(`⚠ ${shown.length}`)
    // outside the panel, so it cannot push a row
    expect(container.contains(layer)).toBe(false)
  })

  it('keeps the header one line of one height when the warning count arrives', () => {
    // the count arrives with the printer's answer: a header that wrapped for it
    // would move every row under it
    const calm = exactMatchPlan(design)
    const without = renderPanel({ catalog: calm.catalog, servicePlan: calm.plan })
    const bare = header(without.container).style
    const shape = { height: bare.height, wrap: bare.flexWrap, padding: bare.padding }
    expect(shape).toEqual({ height: '26px', wrap: 'nowrap', padding: '2px 0px' })
    without.unmount()

    const { container } = renderPanel({ servicePlan: stubFilamentPlan(design, catalog) })
    expect(container.querySelector('[data-action="toggle-plan-warnings"]')).not.toBeNull()
    const h = header(container).style
    expect({ height: h.height, wrap: h.flexWrap, padding: h.padding }).toEqual(shape)
    // the title is what gives way, never the chips
    const title = container.querySelector(
      '[data-element="abacus-studio-mapping-title"]'
    ) as HTMLElement
    expect(title.style.textOverflow).toBe('ellipsis')
    expect(title.style.minWidth).toMatch(/^0(px)?$/)
  })

  it('shows no warning count when the plan has nothing to say', () => {
    // every part served at its own designed colour
    const exact = exactMatchPlan(design)
    const { container } = renderPanel({ catalog: exact.catalog, servicePlan: exact.plan })
    expect(container.querySelector('[data-action="toggle-plan-warnings"]')).toBeNull()
  })
})
