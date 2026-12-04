import type { Page } from '@playwright/test'

/**
 * Browse the problems, or back to the problem: in the slim bar's session
 * controls menu (plan of record A41), not in the bar itself
 */
export async function toggleBrowse(page: Page) {
  await page.locator('[data-element="session-controls"]').click()
  await page
    .locator('[data-component="session-controls-menu"] [data-action="toggle-browse"]')
    .click()
}
