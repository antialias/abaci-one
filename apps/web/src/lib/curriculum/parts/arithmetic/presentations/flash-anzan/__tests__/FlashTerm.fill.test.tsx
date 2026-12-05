import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { FlashTerm } from '../browser/FlashCard'

// Input step 3: the kid's card sizes the number from its room; the
// grown-up's view, with no size container, keeps the fixed sizes
describe('FlashTerm', () => {
  it('fills only when asked', () => {
    const { container, rerender } = render(<FlashTerm term={42} index={0} isDark={false} fill />)
    const el = container.querySelector<HTMLElement>('[data-element="flash-term"]')!
    expect(el.dataset.fill).toBe('true')
    rerender(<FlashTerm term={42} index={0} isDark={false} />)
    expect(el.dataset.fill).toBeUndefined()
  })
})
