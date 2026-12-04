/**
 * The problem fills the screen the answer pad leaves (input step 3, plan of
 * record A42): an Abacus column of eight 3-digit numbers shows every row
 * with no scroll, its digits as large as the sheet's packed column (about
 * 30px on a phone home-screen icon, 21px in phone Safari, 32px on an iPad
 * upright, a few px of slack each), the purpose tag in the card's corner off
 * the column, and the column clear of the floating abacus button.
 * Photographs each size to PROBLEM_FILLS_SHOTS (default /tmp/problem-fills-shots).
 *
 *   PORT=3041 npx playwright test e2e/problem-fills.spec.ts --reporter=line
 */
import { mkdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'

const SHOTS = process.env.PROBLEM_FILLS_SHOTS ?? '/tmp/problem-fills-shots'
const TERMS = [234, 567, 890, 345, 678, 901, 234, 567]

const SIZES = [
  { width: 390, height: 844, digits: 30 },
  { width: 390, height: 664, digits: 21 },
  { width: 820, height: 1180, digits: 32 },
]
/** Sizes below the sheet's: their digits are measured and reported, not held to a size */
const REPORTED = [
  { width: 375, height: 548 },
  { width: 667, height: 375 },
]
/** The slack under the sheet's sizes, px */
const SLACK = 3

test.describe('The problem fills the screen (A42)', () => {
  test('an 8 x 3 Abacus column, every row in view, its digits large', async ({ page, request }) => {
    test.setTimeout(120_000)
    mkdirSync(SHOTS, { recursive: true })
    const created = await request.post('/api/debug/practice-session', {
      data: { preset: 'minimal', breaks: false, overrideProblemTerms: TERMS },
    })
    expect(created.ok(), await created.text()).toBeTruthy()
    const { playerId, redirectUrl } = await created.json()
    // The digits' size and whether the card scrolls, in the report's annotations
    const reportDigits = async (label: string) => {
      // The cells' size transitions (0.2s) settled after the resize
      await page.waitForFunction(() =>
        document
          .querySelector('[data-section="problem-area"]')!
          .getAnimations({ subtree: true })
          .every((x) => x.playState !== 'running')
      )
      const r = await page.evaluate(() => {
        const area = document.querySelector<HTMLElement>('[data-section="problem-area"]')!
        const cell = area.querySelector('[data-element="digit-cell"]')!
        return {
          px: Number.parseFloat(getComputedStyle(cell).fontSize),
          scrolls: area.scrollHeight > area.clientHeight + 1,
        }
      })
      test.info().annotations.push({
        type: 'digits',
        description: `${label}: ${r.px.toFixed(1)}px${r.scrolls ? ', the card scrolls' : ''}`,
      })
      console.log(`digits ${label}: ${r.px.toFixed(1)}px${r.scrolls ? ', the card scrolls' : ''}`)
    }
    try {
      await page.setViewportSize(SIZES[0])
      await page.goto(redirectUrl)
      const notice = page.locator('[data-component="abacus-notice-screen"]')
      const session = page.locator('[data-component="active-session"]')
      await expect(notice.or(session).first()).toBeVisible({ timeout: 20_000 })
      if (await notice.isVisible())
        await page.locator('[data-action="continue-abacus-notice"]').click()
      await expect(session).toHaveAttribute('data-phase', 'inputting', { timeout: 20_000 })
      await expect(page.locator('[data-component="answer-pad"]')).toBeVisible()

      for (const size of SIZES) {
        const label = `${size.width}x${size.height}`
        await page.setViewportSize(size)
        await expect(async () => {
          const m = await page.evaluate(() => {
            const box = (el: Element | null) => {
              if (!el) return null
              const r = el.getBoundingClientRect()
              return { x: r.x, y: r.y, w: r.width, h: r.height }
            }
            const area = document.querySelector<HTMLElement>('[data-section="problem-area"]')!
            const problem = area.querySelector('[data-component="vertical-problem"]')!
            const rows = Array.from(problem.querySelectorAll('[data-element="term-row"]'))
            const cell = problem.querySelector('[data-element="digit-cell"]')!
            return {
              rows: rows.map((r) => r.textContent?.replace(/\s/g, '')),
              rowBoxes: rows.map(box),
              answer: box(problem.querySelector('[data-element="answer-row"]')),
              area: box(area),
              scroll: { top: area.scrollTop, height: area.scrollHeight, client: area.clientHeight },
              digitPx: Number.parseFloat(getComputedStyle(cell).fontSize),
              tag: box(area.querySelector('[data-element="purpose-retry-container"]')),
              problem: box(problem),
              fab: box(document.querySelector('[data-component="my-abacus"][data-mode="button"]')),
              pad: box(document.querySelector('[data-component="answer-pad"]')),
            }
          })
          expect(m.rows, `${label}: every number drawn`).toEqual(TERMS.map(String))
          // Every row and the answer's inside the card, with nothing to scroll
          expect(m.scroll.height, `${label}: the card does not scroll`).toBeLessThanOrEqual(
            m.scroll.client + 1
          )
          for (const r of [...m.rowBoxes, m.answer]) {
            expect(r!.y, `${label}: a row below the card's top`).toBeGreaterThanOrEqual(m.area!.y)
            expect(r!.y + r!.h, `${label}: a row above the card's foot`).toBeLessThanOrEqual(
              m.area!.y + m.area!.h + 1
            )
          }
          expect(m.digitPx, `${label}: the digits' size`).toBeGreaterThanOrEqual(
            size.digits - SLACK
          )
          // Above the pad, off the purpose tag and clear of the floating button
          expect(m.problem!.y + m.problem!.h, `${label}: above the pad`).toBeLessThanOrEqual(
            m.pad!.y + 1
          )
          const apart = (
            a: { x: number; y: number; w: number; h: number },
            b: { x: number; y: number; w: number; h: number }
          ) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y
          if (m.tag) expect(apart(m.tag, m.problem!), `${label}: the tag off the column`).toBe(true)
          if (m.fab)
            expect(apart(m.fab, m.problem!), `${label}: the column clear of the button`).toBe(true)
        }).toPass({ timeout: 5_000 })
        await page.screenshot({ path: `${SHOTS}/${label}.png` })
        await reportDigits(label)
      }
      for (const size of REPORTED) {
        const label = `${size.width}x${size.height}`
        await page.setViewportSize(size)
        await expect(page.locator('[data-element="digit-cell"]').first()).toBeVisible()
        await page.screenshot({ path: `${SHOTS}/${label}.png` })
        await reportDigits(label)
      }
    } finally {
      await request.delete(`/api/players/${playerId}`).catch(() => {})
    }
  })
})
