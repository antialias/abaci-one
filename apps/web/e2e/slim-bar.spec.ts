/**
 * The live session's one slim bar (plan of record A41), at the sheet's sizes:
 * no site header, the shell at the top, one row in the sheet's order (the
 * kid's picture, ⏸ ▾, the dots, the mood face, ≡) at the sheet's height (52
 * on a phone upright, 46 sideways, 64 on a tablet), every icon button with an
 * aria-label, the kid's mark in the dots' window; the session controls' menu
 * and the site's menu open with the sheet's entries. Photographs each size and
 * each open menu to SLIM_BAR_SHOTS (default /tmp/slim-bar-shots).
 *
 *   PORT=3041 npx @playwright/test test e2e/slim-bar.spec.ts --reporter=line
 */
import { mkdirSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'
import { answerArithmetic } from './helpers/answerArithmetic'

const SHOTS = process.env.SLIM_BAR_SHOTS ?? '/tmp/slim-bar-shots'

const SIZES = [
  { width: 390, height: 844, bar: 52 },
  { width: 390, height: 664, bar: 52 },
  { width: 375, height: 548, bar: 52 },
  { width: 667, height: 375, bar: 46 },
  { width: 1180, height: 820, bar: 64 },
  { width: 820, height: 1180, bar: 64 },
]

/** The bar's row: its height, its children in order, the shell's top, unlabelled buttons */
function barLayout(page: Page) {
  return page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>('[data-component="practice-sub-nav"]')!
    const row = bar.querySelector<HTMLElement>('[data-element="sub-nav-main-row"]')!
    const shell = document.querySelector('[data-component="practice-shell"]')!
    const strip = bar.querySelector<HTMLElement>('[data-element="sections"]')!
    const mark = strip.querySelector<HTMLElement>('[data-status="current"]')
    const s = strip.getBoundingClientRect()
    const m = mark?.getBoundingClientRect()
    return {
      variant: bar.dataset.variant,
      rowHeight: Math.round(row.getBoundingClientRect().height),
      shellTop: Math.round(shell.getBoundingClientRect().top),
      order: Array.from(row.children)
        .filter((el) => el.tagName !== 'STYLE')
        .map((el) => el.getAttribute('data-element') ?? el.tagName.toLowerCase()),
      unlabelled: Array.from(row.querySelectorAll('button'))
        .filter(
          (b) =>
            b.dataset.element !== 'session-mood-indicator' &&
            !b.closest('[data-component="session-progress-indicator"]')
        )
        .filter((b) => !b.getAttribute('aria-label'))
        .map((b) => b.outerHTML.slice(0, 80)),
      markInWindow: !!m && m.left >= s.left - 1 && m.right <= s.right + 1,
    }
  })
}

test.describe('The slim bar (A41)', () => {
  test('at every size of the sheet, and its two menus', async ({ page, request }) => {
    test.setTimeout(150_000)
    mkdirSync(SHOTS, { recursive: true })
    const created = await request.post('/api/debug/practice-session', {
      data: { preset: 'retry-attribution', breaks: false },
    })
    expect(created.ok(), await created.text()).toBeTruthy()
    const { playerId, sessionId, redirectUrl } = await created.json()
    try {
      await page.setViewportSize(SIZES[0])
      await page.goto(redirectUrl)
      const notice = page.locator('[data-component="abacus-notice-screen"]')
      const session = page.locator('[data-component="active-session"]')
      await expect(notice.or(session).first()).toBeVisible({ timeout: 20_000 })
      if (await notice.isVisible())
        await page.locator('[data-action="continue-abacus-notice"]').click()
      await expect(session).toBeVisible({ timeout: 20_000 })
      // Two answered: the kid's mark is the third, two done before it
      for (let i = 0; i < 2; i++) {
        // by touch, so the answer pad stays shown (a physical key hides it, A40 §4)
        await answerArithmetic(page, request, String(playerId), String(sessionId), {
          touch: true,
        })
      }
      await expect(page.locator('[data-linear-index="2"][data-status="current"]')).toBeVisible({
        timeout: 20_000,
      })
      await expect(session).toHaveAttribute('data-phase', 'inputting', { timeout: 20_000 })
      await expect(page.locator('[data-element="session-mood-indicator"]')).toBeVisible({
        timeout: 20_000,
      })

      for (const size of SIZES) {
        const label = `${size.width}x${size.height}`
        await page.setViewportSize(size)
        await expect(page.locator('[data-component="app-nav-bar"]:visible')).toHaveCount(0)
        await expect(async () => {
          const m = await barLayout(page)
          expect(m.variant, label).toBe('slim')
          expect(m.shellTop, `${label}: the shell starts at the top`).toBe(0)
          expect(m.rowHeight, `${label}: the bar's height`).toBe(size.bar)
          expect(m.order, `${label}: the bar's order`).toEqual([
            'student-avatar',
            'session-controls',
            'progress-indicator',
            'session-mood-indicator',
            'site-menu-trigger',
          ])
          expect(m.unlabelled, `${label}: icon buttons without an aria-label`).toEqual([])
          expect(m.markInWindow, `${label}: the kid's mark is in the dots' window`).toBe(true)
        }).toPass({ timeout: 5_000 })
        await page.screenshot({ path: `${SHOTS}/${label}.png` })
      }

      for (const size of [SIZES[0], SIZES[4]]) {
        const label = `${size.width}x${size.height}`
        await page.setViewportSize(size)

        await page.getByRole('button', { name: 'Session controls' }).click()
        const controls = page.locator('[data-component="session-controls-menu"]')
        await expect(controls.getByRole('menuitem')).toHaveText([
          /Pause/,
          /Browse the problems/,
          /Back to the dashboard/,
          // the admin is a grown-up of the kid's: Observe too
          /Observe the session/,
          /End the session/,
        ])
        await page.screenshot({ path: `${SHOTS}/${label}-session-controls.png` })
        await page.keyboard.press('Escape')
        await expect(controls).toBeHidden()

        // ≡ opens the header's own menu (HamburgerMenu): a full-screen
        // sheet on a phone, a dropdown on a tablet
        await page.getByRole('button', { name: 'Site menu' }).click()
        const site = page.locator('[data-component="site-menu"]')
        await expect(site).toBeVisible()
        for (const label of ['Home', 'Create', 'Practice', 'Games'])
          await expect(site.getByText(label, { exact: true }).first()).toBeVisible()
        await page.screenshot({ path: `${SHOTS}/${label}-site-menu.png` })
        const close = page.getByRole('button', { name: 'Close menu' })
        if (await close.isVisible()) await close.click()
        else await page.keyboard.press('Escape')
        await expect(site).toBeHidden()
      }
    } finally {
      await request.delete(`/api/players/${playerId}`).catch(() => {})
    }
  })
})
