/**
 * Times tables' line as a screen reader hears it (words in place of the
 * drawn glyphs): the item reads the line and its answer field apart; a card names the whole line with its answer.
 */
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { TimesTablesLine } from '../browser/Line'

describe('TimesTablesLine — its accessible name', () => {
  it('on a card: "3 times 4 equals 12", the glyphs and the box hidden', () => {
    const { container } = render(
      <TimesTablesLine
        fact={{ a: 3, b: 4 }}
        answer="12"
        verdict="correct"
        isDark={false}
        size="card"
      />
    )
    const line = container.querySelector('[data-element="times-tables-line"]')
    const [spoken, ...drawn] = Array.from(line?.children ?? [])
    expect(spoken.getAttribute('data-element')).toBe('times-tables-spoken')
    expect(spoken.textContent).toBe('3 times 4 equals 12')
    for (const child of drawn) expect(child.getAttribute('aria-hidden')).toBe('true')
  })

  it('on the item: "3 times 4", and the box is the answer field', () => {
    const { container } = render(
      <TimesTablesLine
        fact={{ a: 3, b: 4 }}
        answer="1"
        verdict={undefined}
        isDark={false}
        size="item"
      />
    )
    expect(container.querySelector('[data-element="times-tables-spoken"]')?.textContent).toBe(
      '3 times 4'
    )
    const field = container.querySelector('[data-element="times-tables-answer"]')
    expect(field?.getAttribute('role')).toBe('textbox')
    expect(field?.textContent).toBe('1')
  })
})
