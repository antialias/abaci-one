/**
 * The debug practice page's two Read the abacus buttons (A38): each starts,
 * straight away, a session of Read the abacus alone at a level whose picture
 * hides (2 s at level 5, 1 s at level 6), on a debug kid of its own. This is
 * how a grown-up tries the flash and Again without a real kid's tries being
 * counted. (`read-abacus-part.spec.ts` plays the part itself.)
 *
 *   BASE_URL=http://localhost:3040 npx playwright test debug-read-abacus-button --workers=1
 */
import { expect, test } from '@playwright/test'

const CASES = [
  { preset: 'read-abacus-2s', level: 5 },
  { preset: 'read-abacus-1s', level: 6 },
] as const

/** The part is planned only with its kind's flag on; migration 0151 seeds the row, off */
const FLAG = 'practice_kinds.read_abacus'

test.describe('Debug page: the Read the abacus buttons', () => {
  test.setTimeout(120_000)
  const playerIds: string[] = []
  let wasOn = false

  test.beforeAll(async ({ request }) => {
    const list = await request.get('/api/admin/feature-flags')
    expect(list.ok(), await list.text()).toBeTruthy()
    const { flags } = (await list.json()) as { flags: { key: string; enabled: boolean }[] }
    wasOn = flags.find((f) => f.key === FLAG)?.enabled === true
    if (!wasOn) {
      const on = await request.patch(`/api/admin/feature-flags/${FLAG}`, {
        data: { enabled: true },
      })
      expect(on.ok(), await on.text()).toBeTruthy()
    }
  })

  test.afterAll(async ({ request }) => {
    // Back as it was: no practice-kind flag is left on that was not before
    if (!wasOn)
      await request.patch(`/api/admin/feature-flags/${FLAG}`, { data: { enabled: false } })
    for (const id of playerIds) await request.delete(`/api/players/${id}`).catch(() => {})
  })

  for (const { preset, level } of CASES) {
    test(`${preset}: five pictures at level ${level}, hidden after their time, with Again`, async ({
      page,
      request,
    }) => {
      await page.goto('/debug/practice')
      const created = page.waitForResponse(
        (r) => r.url().includes('/api/debug/practice-session') && r.request().method() === 'POST'
      )
      await page.locator(`[data-action="preset-${preset}"]`).click()
      const response = await created
      expect(response.ok(), await response.text()).toBeTruthy()
      // Sent as a real start, whatever the page's "use the start screen" box says
      expect(response.request().postDataJSON()).toMatchObject({ preset, setupOnly: false })
      const body = (await response.json()) as { playerId: string; sessionId: string }
      playerIds.push(body.playerId)

      await page.waitForURL(new RegExp(`/practice/${body.playerId}`))

      const plan = await request.get(
        `/api/curriculum/${body.playerId}/sessions/plans/${body.sessionId}`
      )
      expect(plan.ok()).toBeTruthy()
      // A Read the abacus part keeps its level and its items in `content`
      const { parts } = (await plan.json()).plan as {
        parts: {
          kind?: string
          presentation?: string
          content?: { level: number; items: unknown[] }
        }[]
      }
      expect(parts.map((p) => `${p.kind}:${p.presentation}`)).toEqual(['read_abacus:static'])
      expect(parts[0].content?.level).toBe(level)
      expect(parts[0].content?.items).toHaveLength(5)

      // On the screen: the picture hides after its time, and Again is there
      const session = page.locator('[data-component="active-session"][data-kind="read_abacus"]')
      await expect(session).toHaveAttribute('data-level', String(level), { timeout: 30_000 })
      const frame = session.locator('[data-element="read-abacus-frame"]')
      await expect(frame).toHaveAttribute('data-picture', 'hidden', { timeout: 15_000 })
      await expect(session.locator('[data-action="read-abacus-again"]')).toHaveText('Again')
    })
  }
})
