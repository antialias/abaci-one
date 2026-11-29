/**
 * The start dialog starts a session from the plan it shows (practice-kinds
 * A28.10 K6b): its body carries `plan`, the server builds the session from it,
 * both parts run with a game after the first, and the plan's trace says it
 * came from the body. (An older tab's `enabledParts` body is K6a-1's route
 * test.)
 */
import { type APIRequestContext, expect, type Page, test } from '@playwright/test'

async function createSetupOnlyPlayer(page: Page): Promise<string> {
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  // Abacus and visualization at weight 1 each, breaks on; no session yet
  const response = await page.request.post('/api/debug/practice-session', {
    data: { preset: 'game-break', setupOnly: true },
  })
  expect(response.ok(), `Debug API failed: ${await response.text()}`).toBeTruthy()
  const { playerId } = await response.json()
  return String(playerId)
}

async function cleanupPlayer(request: APIRequestContext, playerId: string) {
  await request.delete(`/api/players/${playerId}`).catch(() => {})
}

test.describe('the start dialog on the plan server', () => {
  test.setTimeout(90_000)

  test('Start builds both parts from the plan it shows, a game after the first', async ({
    page,
  }) => {
    const playerId = await createSetupOnlyPlayer(page)
    try {
      await page.goto(`/practice/${playerId}/dashboard?startPractice=true`)
      await page.waitForLoadState('networkidle')
      await expect(page.locator('[data-component="start-practice-modal"]')).toBeVisible({
        timeout: 15_000,
      })
      const expand = page.locator('[data-action="expand-config"]')
      if (await expand.isVisible()) await expand.click()
      await page.locator('[data-option="duration-5"]').click()
      await expect(page.locator('[data-option="duration-5"]')).toHaveAttribute(
        'data-selected',
        'true'
      )

      await page.locator('[data-action="start-practice"]').click()
      // A new student may be offered a skill tutorial first
      const skip = page.getByRole('button', { name: 'Skip for now' })
      if (await skip.isVisible({ timeout: 5_000 }).catch(() => false)) await skip.click()
      await page.waitForURL(new RegExp(`/practice/${playerId}(\\?|$)`), { timeout: 45_000 })
      await expect(page.locator('[data-component="vertical-problem"]')).toBeVisible({
        timeout: 20_000,
      })

      const res = await page.request.get(`/api/curriculum/${playerId}/sessions/plans`)
      expect(res.ok()).toBeTruthy()
      const { plan } = (await res.json()) as {
        plan: {
          parts: { type: string; gameAfter?: boolean }[]
          summary: { composition?: { source: string; floorMinutes: number } }
        }
      }
      expect(plan.parts.map((p) => p.type)).toEqual(['abacus', 'visualization'])
      expect(plan.parts.map((p) => p.gameAfter)).toEqual([true, true])
      expect(plan.summary.composition).toMatchObject({ source: 'body', floorMinutes: 2 })
    } finally {
      await cleanupPlayer(page.request, playerId)
    }
  })
})
