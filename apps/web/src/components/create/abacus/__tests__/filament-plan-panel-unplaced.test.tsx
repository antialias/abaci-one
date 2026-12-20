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
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { stubFilamentPlan } from '../__fixtures__/filament-plan-stub'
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

const renderPanel = (extra: Parameters<typeof FilamentPlanPanel>[0] extends infer P
  ? Partial<P>
  : never) =>
  render(
    <FilamentPlanPanel
      design={design}
      catalog={catalog}
      overrides={{}}
      onOverridesChange={() => {}}
      {...extra}
    />
  )

describe('FilamentPlanPanel — a role the service could not place', () => {
  it('renders a labelled unplaced row instead of crashing on spools[-1]', () => {
    const plan = stubFilamentPlan(design, catalog, {}, {
      unplaced: ['bead-0'],
      status: 'unresolved',
    })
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
      planPending: true,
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

  it('goes by that alone: the header saying "not answering" does not make a part wait', () => {
    // Only the filament LIST went unanswered; the plan is the printer's answer to
    // this design. The header still says "printer not answering" (the rail's note
    // covers both), and the print section calls the part unplaced — so must this.
    const { container, queryByText } = renderPanel({
      design: five,
      servicePlan: stubFilamentPlan(four, catalog),
      notAnswering: true,
      planPending: true,
    })
    expect(queryByText(/printer not answering/)).not.toBeNull()
    expect(tileOf(container, 'bead-4')?.getAttribute('data-unplaced')).toBe('true')
    expect(tileOf(container, 'bead-4')?.getAttribute('data-waiting')).toBe('false')
    expect(queryByText('waits for the printer')).toBeNull()
  })
})

describe('FilamentPlanPanel — the async plan announces itself', () => {
  it('shows the pending line while the service is answering, and only then', () => {
    const plan = stubFilamentPlan(design, catalog)
    const pending = renderPanel({ servicePlan: plan, planPending: true })
    expect(pending.queryByText(/asking your printer/)).not.toBeNull()
    pending.unmount()
    const settled = renderPanel({ servicePlan: plan, planPending: false })
    expect(settled.queryByText(/asking your printer/)).toBeNull()
  })

  it('says the printer is not answering INSTEAD of "asking" while a held mapping is re-asked', () => {
    // The re-asks run every half minute under a held mapping. A header that
    // flipped to "asking your printer…" for each one would read as the panel
    // changing its mind; it says one thing until the printer answers.
    const plan = stubFilamentPlan(design, catalog)
    const held = renderPanel({ servicePlan: plan, notAnswering: true, planPending: true })
    expect(held.queryByText(/printer not answering/)).not.toBeNull()
    expect(held.queryByText(/asking your printer/)).toBeNull()
    // the mapping itself is still there, on the printer's last answer
    expect(
      held.container.querySelector('[data-element="abacus-studio-role-tile"][data-role="frame"]')
    ).not.toBeNull()
    held.unmount()
    const answering = renderPanel({ servicePlan: plan })
    expect(answering.queryByText(/printer not answering/)).toBeNull()
  })
})
