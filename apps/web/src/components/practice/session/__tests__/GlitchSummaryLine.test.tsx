/**
 * @vitest-environment jsdom
 *
 * The summary's glitch line reads the report as the server that wrote it
 * shaped it (D9): a server before K5a-3c R1 sends no `glitches`, and the
 * summary must not throw on it.
 */
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { GlitchSummaryLine } from '../GlitchSummaryLine'

describe('GlitchSummaryLine (D9)', () => {
  it("a pre-R1 report's missing `glitches` renders nothing and does not throw", () => {
    const { container } = render(<GlitchSummaryLine glitches={undefined} />)
    expect(container.innerHTML).toBe('')
  })

  it('a malformed `glitches` renders nothing; stray refs are dropped', () => {
    expect(
      render(<GlitchSummaryLine glitches={{ count: '2', refs: 'GL-1' }} />).container.innerHTML
    ).toBe('')
    const { container } = render(
      <GlitchSummaryLine glitches={{ count: 1, refs: ['GL-7K2Q', 7] }} />
    )
    const line = container.querySelector('[data-component="glitch-summary-line"]')
    expect(line?.getAttribute('data-count')).toBe('1')
    expect(line?.textContent).toContain('GL-7K2Q')
  })
})
