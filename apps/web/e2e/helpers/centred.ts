import { expect, type Page } from '@playwright/test'

/**
 * The card's in-flow content is centred top to bottom (A42): the room above
 * its first in-flow child and below its last match, within `slack` px. The
 * corner badges (position: absolute) are out of the flow and not counted.
 */
export async function expectCardCentred(page: Page, label: string, slack = 2) {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const card = document.querySelector<HTMLElement>('[data-section="problem-area"]')!
          const cs = getComputedStyle(card)
          const top = card.getBoundingClientRect().top + Number.parseFloat(cs.paddingTop)
          const bottom = card.getBoundingClientRect().bottom - Number.parseFloat(cs.paddingBottom)
          const kids = Array.from(card.children).filter((el) => {
            const s = getComputedStyle(el)
            return s.position !== 'absolute' && s.position !== 'fixed' && s.display !== 'none'
          })
          if (kids.length === 0) return 'no in-flow content'
          const above = kids[0].getBoundingClientRect().top - top
          const below = bottom - kids[kids.length - 1].getBoundingClientRect().bottom
          return Math.round(Math.abs(above - below))
        }),
      { message: `${label}: the card's content centred top to bottom`, timeout: 5000 }
    )
    .toBeLessThanOrEqual(slack)
}
