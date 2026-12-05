/**
 * The focus light (practice-kinds plan of record A45) in a real arithmetic
 * session: the practice shell's `data-light` steps up on right answers and
 * down on a wrong one; the bar shows a finish time and no mood box; and, on
 * Playwright's clock, a problem left alone past its stall time gets the stall
 * cue (`data-stalled`), which any input clears.
 *
 *   PORT=3041 ~/.local/bin/agent-ops run -- npx playwright test e2e/focus-light.spec.ts --reporter=line
 */
import { type APIRequestContext, expect, type Page, test } from '@playwright/test'
import { answerArithmetic } from './helpers/answerArithmetic'

const shell = (page: Page) => page.locator('[data-component="practice-shell"]')
const session = (page: Page) => page.locator('[data-component="active-session"]')
const activeProblem = (page: Page) =>
  page.locator('[data-component="vertical-problem"][data-status="active"]')

async function openSession(page: Page, request: APIRequestContext) {
  const created = await request.post('/api/debug/practice-session', {
    data: { preset: 'retry-attribution', breaks: false },
  })
  expect(created.ok(), await created.text()).toBeTruthy()
  const { playerId, sessionId, redirectUrl } = await created.json()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(redirectUrl)
  const notice = page.locator('[data-component="abacus-notice-screen"]')
  await expect(notice.or(session(page)).first()).toBeVisible({ timeout: 20_000 })
  if (await notice.isVisible()) await page.locator('[data-action="continue-abacus-notice"]').click()
  await expect(session(page)).toHaveAttribute('data-phase', 'inputting', { timeout: 20_000 })
  return { playerId: String(playerId), sessionId: String(sessionId) }
}

/** A wrong answer by the keyboard: three corrections switch the problem to manual submit */
async function answerWrong(page: Page) {
  const value = Number(await activeProblem(page).getAttribute('data-correct-answer'))
  await expect(page.locator('[data-element="outgoing-problem"]')).toHaveCount(0)
  const cells = activeProblem(page).locator('[data-element="answer-cell"]')
  await expect(async () => {
    if ((await cells.count()) === 0) await page.keyboard.press('0')
    await expect(cells).not.toHaveCount(0, { timeout: 1000 })
  }).toPass({ timeout: 10_000 })
  await page.keyboard.press('Backspace')
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press('0')
    await page.keyboard.press('Backspace')
  }
  await page.keyboard.type(String(value + 1))
  await page.keyboard.press('Enter')
}

test.describe('The focus light (A45)', () => {
  test('steps up on right answers, down on a wrong one; the bar shows a finish time', async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000)
    const { playerId, sessionId } = await openSession(page, request)
    try {
      await expect(shell(page)).toHaveAttribute('data-light', '0')

      // The bar: a finish time where the mood box was, and no mood box
      const eta = page.locator('[data-element="session-eta"]')
      await expect(eta).toBeVisible({ timeout: 20_000 })
      await expect(eta).toHaveText(/^\d{1,2}:\d{2}$/)
      await expect(eta).toHaveAttribute('aria-label', /^Finishes around \d{1,2}:\d{2}$/)
      await expect(page.locator('[data-element="session-mood-indicator"]')).toHaveCount(0)

      // Right answers without a pace yet: one step each
      await answerArithmetic(page, request, playerId, sessionId, { touch: true })
      await expect(shell(page)).toHaveAttribute('data-light', '1', { timeout: 10_000 })
      await answerArithmetic(page, request, playerId, sessionId, { touch: true })
      await expect(shell(page)).toHaveAttribute('data-light', '2', { timeout: 10_000 })

      // A wrong one: a step down
      await expect(session(page)).toHaveAttribute('data-phase', 'inputting', { timeout: 20_000 })
      await answerWrong(page)
      await expect(shell(page)).toHaveAttribute('data-light', '1', { timeout: 10_000 })
    } finally {
      await request.delete(`/api/players/${playerId}`).catch(() => {})
    }
  })

  test("a problem left alone past its stall time gets the cue; an input clears it (Playwright's clock)", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000)
    await page.clock.install()
    const { playerId } = await openSession(page, request)
    try {
      await expect(activeProblem(page)).toBeVisible({ timeout: 15_000 })
      await expect(shell(page)).not.toHaveAttribute('data-stalled')
      // No pace yet: the stall time is 30 s
      await page.clock.runFor(25_000)
      await expect(shell(page)).not.toHaveAttribute('data-stalled')
      await page.clock.runFor(10_000)
      await expect(shell(page)).toHaveAttribute('data-stalled', 'true', { timeout: 5_000 })
      // Any input clears it
      await page.keyboard.press('Shift')
      await expect(shell(page)).not.toHaveAttribute('data-stalled', { timeout: 5_000 })
    } finally {
      await request.delete(`/api/players/${playerId}`).catch(() => {})
    }
  })
})
