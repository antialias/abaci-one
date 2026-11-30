/**
 * The practice page's shell (Gitea #51): one fixed column under the app nav,
 * the session bar at its own height and the session's box in the rest. At a
 * phone held upright, an iPhone SE with Safari's bars in, that phone turned
 * and a tablet, the box starts exactly where the bar ends, the box's top is
 * not under the bar, and the bar spans the screen. For an arithmetic part
 * (Abacus) and a new kind (Divide); then once more with the focus banner in
 * the bar (the session mode answered as a progression with a math sentence,
 * as no debug preset's kid shows it).
 *
 * Turns `practice_kinds.divide` on for the run and puts it back after.
 *
 *   PORT=3038 npx @playwright/test test e2e/practice-shell.spec.ts --reporter=line
 */
import { type APIRequestContext, expect, type Page, test } from '@playwright/test'

const FLAG = 'practice_kinds.divide'
let flagBefore: boolean | null = null

async function setFlag(request: APIRequestContext, enabled: boolean) {
  const list = await request.get('/api/admin/feature-flags')
  expect(list.ok(), await list.text()).toBeTruthy()
  const { flags } = (await list.json()) as { flags: { key: string; enabled: boolean }[] }
  const existing = flags.find((f) => f.key === FLAG)
  const r = existing
    ? await request.patch(`/api/admin/feature-flags/${FLAG}`, { data: { enabled } })
    : await request.post('/api/admin/feature-flags', { data: { key: FLAG, enabled } })
  expect(r.ok(), await r.text()).toBeTruthy()
  return existing?.enabled ?? false
}

const SIZES = [
  { width: 390, height: 844 },
  { width: 375, height: 548 },
  { width: 667, height: 375 },
  { width: 1180, height: 820 },
]

const PARTS = [
  {
    name: 'Abacus',
    body: { preset: 'minimal', breaks: false },
    query: '?kind=arithmetic&presentation=abacus',
  },
  { name: 'Divide', body: { preset: 'divide', breaks: false }, query: '' },
]

/** A debug session of that part, past the abacus notice to its first item */
async function openSession(page: Page, part: (typeof PARTS)[number]) {
  const created = await page.request.post(`/api/debug/practice-session${part.query}`, {
    data: part.body,
  })
  expect(created.ok(), await created.text()).toBeTruthy()
  const { playerId, redirectUrl } = await created.json()
  await page.goto(redirectUrl)
  const notice = page.locator('[data-component="abacus-notice-screen"]')
  const session = page.locator('[data-component="active-session"]')
  await expect(notice.or(session).first()).toBeVisible({ timeout: 20000 })
  if (await notice.isVisible()) await page.locator('[data-action="continue-abacus-notice"]').click()
  await expect(session).toBeVisible({ timeout: 20000 })
  return String(playerId)
}

/** The box starts where the bar ends, its top is not under the bar, and the bar spans the screen */
async function expectBoxUnderBar(page: Page, label: string) {
  await expect(async () => {
    const m = await page.evaluate(() => {
      const bar = document.querySelector('[data-component="practice-sub-nav"]')!
      const box = document.querySelector('[data-component="practice-page"]')!
      const b = bar.getBoundingClientRect()
      const m = box.getBoundingClientRect()
      const hit = document.elementFromPoint(m.left + m.width / 2, m.top + 4)
      return {
        barLeft: b.left,
        barWidth: b.width,
        barBottom: b.bottom,
        boxTop: m.top,
        width: window.innerWidth,
        hitInBar: !!hit && bar.contains(hit),
        hitInBox: !!hit && box.contains(hit),
      }
    })
    expect(
      Math.abs(m.boxTop - m.barBottom),
      `${label}: the box starts where the bar ends`
    ).toBeLessThanOrEqual(1)
    expect(m.hitInBar, `${label}: the box's top is not under the bar`).toBe(false)
    expect(m.hitInBox, `${label}: the box's top is the box`).toBe(true)
    expect(m.barLeft, `${label}: the bar starts at the left edge`).toBeLessThanOrEqual(1)
    expect(
      Math.abs(m.barWidth - m.width),
      `${label}: the bar spans the screen`
    ).toBeLessThanOrEqual(1)
  }).toPass({ timeout: 5000 })
}

test.describe('The practice shell (Gitea #51)', () => {
  test.describe.configure({ mode: 'serial' })
  const made: string[] = []

  test.beforeAll(async ({ request }) => {
    flagBefore = await setFlag(request, true)
  })
  test.afterAll(async ({ request }) => {
    if (flagBefore !== null) await setFlag(request, flagBefore)
    for (const id of made) await request.delete(`/api/players/${id}`).catch(() => {})
  })

  for (const part of PARTS) {
    test(`${part.name}: the box starts where the bar ends at every size`, async ({ page }) => {
      test.setTimeout(60_000)
      await page.setViewportSize(SIZES[0])
      made.push(await openSession(page, part))
      for (const size of SIZES) {
        await page.setViewportSize(size)
        await expectBoxUnderBar(page, `${part.name} ${size.width}x${size.height}`)
      }
    })
  }

  test('with the focus banner in the bar, the box starts below it', async ({ page }) => {
    test.setTimeout(60_000)
    // The session mode answered as a progression whose next skill has a math sentence
    await page.route('**/api/curriculum/*/session-mode', async (route) => {
      const response = await route.fetch()
      const json = await response.json()
      json.sessionMode = {
        ...json.sessionMode,
        type: 'progression',
        nextSkill: {
          skillId: 'fiveComplements.4=5-1',
          displayName: '+4 = +5 - 1',
          description: '',
          hasMathSentence: true,
        },
      }
      await route.fulfill({ response, json })
    })
    await page.setViewportSize(SIZES[0])
    made.push(await openSession(page, PARTS[0]))
    await expect(page.locator('[data-element="focus-skill-banner"]')).toBeVisible()
    for (const size of SIZES) {
      await page.setViewportSize(size)
      await expectBoxUnderBar(page, `banner ${size.width}x${size.height}`)
    }
  })
})
