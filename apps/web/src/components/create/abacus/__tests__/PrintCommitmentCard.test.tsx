/**
 * The summary card's rows hold their height (owner's rule, 2026-12-20: a notice
 * may change what it says, never where a control is). The printer changes what
 * some rows say by itself — a re-pack, a plan, a spool swapped at the printer —
 * and a row that got shorter pulled "Print settings" and everything under the
 * card up. Pinned here: a row with held faces draws ALL of them in one grid
 * cell, so its height is the tallest face's whichever one shows; only the shown
 * face is visible and in the accessibility tree; and a row with nothing held is
 * drawn plain.
 */
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { CommitmentSummary } from '../abacus-commitment'
import { PrintCommitmentCard } from '../PrintCommitmentCard'

const base: CommitmentSummary = {
  pieces: { value: 'One piece' },
  filaments: { value: '9 filaments loaded · prints true' },
  supports: { value: 'on' },
  feet: { value: 'printed TPU feet · always solid' },
  infill: { value: 'Standard — frame and beads' },
  jobs: { value: 'one job' },
  time: { value: 'Baseline print time.' },
}

const row = (c: HTMLElement, key: string) =>
  c.querySelector(`[data-line="${key}"] dd`) as HTMLElement

describe('PrintCommitmentCard', () => {
  it('stacks every face a row can come to show in one cell', () => {
    const twoJobs =
      'two jobs · feet first from the external spool, then the body after a spool swap'
    const { container } = render(
      <PrintCommitmentCard
        summary={{
          ...base,
          jobs: { value: 'one job', heldAs: [{ value: twoJobs }] },
          pieces: {
            value: '13 modules on one plate',
            heldAs: [
              { value: '13 modules · more than one plate', note: 'The preview says which.' },
            ],
          },
        }}
      />
    )
    const slot = row(container, 'jobs').querySelector(
      '[data-component="studio-held-slot"]'
    ) as HTMLElement
    expect(slot.style.display).toBe('grid')
    const faces = [...slot.children] as HTMLElement[]
    expect(faces.map((f) => f.textContent)).toEqual(['one job', twoJobs])
    // one cell: the browser sizes it to the tallest
    expect(faces.map((f) => f.style.gridArea)).toEqual(['1 / 1', '1 / 1'])
    // only what shows is seen or heard
    expect(faces.map((f) => f.style.visibility)).toEqual(['visible', 'hidden'])
    expect(faces.map((f) => f.getAttribute('aria-hidden'))).toEqual([null, 'true'])
    // a held face carries its note with it
    const pieces = row(container, 'pieces').querySelector(
      '[data-component="studio-held-slot"]'
    ) as HTMLElement
    expect(
      pieces.children[1].querySelector('[data-element="print-commitment-note"]')
    ).not.toBeNull()
    expect(pieces.children[0].querySelector('[data-element="print-commitment-note"]')).toBeNull()
  })

  it('swapping which face shows mounts nothing and removes nothing', () => {
    const twoJobs =
      'two jobs · feet first from the external spool, then the body after a spool swap'
    const off = { ...base, jobs: { value: 'one job', heldAs: [{ value: twoJobs }] } }
    const on = { ...base, jobs: { value: twoJobs, heldAs: [{ value: 'one job' }] } }
    const { container, rerender } = render(<PrintCommitmentCard summary={off} />)
    const texts = () =>
      [...row(container, 'jobs').querySelectorAll('[data-component="studio-held-slot"] > *')]
        .map((el) => el.textContent)
        .sort()
    const before = texts()
    rerender(<PrintCommitmentCard summary={on} />)
    expect(texts()).toEqual(before)
  })

  it('draws a row nobody but the user changes plainly', () => {
    const { container } = render(
      <PrintCommitmentCard
        summary={{ ...base, infill: { value: 'frame Standard', note: 'One filament, one body.' } }}
      />
    )
    expect(container.querySelector('[data-component="studio-held-slot"]')).toBeNull()
    expect(row(container, 'infill').textContent).toBe('frame StandardOne filament, one body.')
  })
})
