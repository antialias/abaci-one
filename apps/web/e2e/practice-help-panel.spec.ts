/**
 * The coach's panel in an Abacus problem's help (Gitea #50): every word of it
 * readable, nothing of it cut by the item card, and the problem where it was.
 *
 * Help opens when the kid types the first prefix sum. The panel goes beside
 * the problem where the card has room on both sides of the centred problem,
 * and under it where it has not; either way the problem does not move, so
 * the bead tooltip keeps its place on the problem's left.
 */
import { type APIRequestContext, expect, test } from '@playwright/test'

interface Box {
  x: number
  y: number
  width: number
  height: number
}

const meets = (a: Box | null, b: Box | null) =>
  !!a &&
  !!b &&
  a.x < b.x + b.width - 0.5 &&
  b.x < a.x + a.width - 0.5 &&
  a.y < b.y + b.height - 0.5 &&
  b.y < a.y + a.height - 0.5

async function debugSession(request: APIRequestContext, data: Record<string, unknown>) {
  const created = await request.post('/api/debug/practice-session', { data })
  expect(created.ok(), await created.text()).toBeTruthy()
  return (await created.json()) as { playerId: string; sessionId: string; redirectUrl: string }
}

const SIZES = [
  { width: 390, height: 844, touch: true },
  { width: 667, height: 375, touch: true },
  { width: 768, height: 1024, touch: true },
  { width: 1180, height: 820, touch: false },
] as const

test.describe('The coach panel in an Abacus problem’s help', () => {
  for (const { width, height, touch } of SIZES) {
    test(`at ${width}x${height}: the panel is whole, inside the card, and the problem stays put`, async ({
      browser,
      request,
      baseURL,
    }) => {
      test.setTimeout(120_000)
      const context = await browser.newContext({
        viewport: { width, height },
        hasTouch: touch,
        isMobile: touch,
        storageState: 'e2e/.auth/admin.json',
        baseURL,
      })
      const page = await context.newPage()
      try {
        // A 3-digit item, the widest the panel sits beside (a 4-digit answer)
        const session = await debugSession(request, {
          preset: 'number-size',
          sizeLevel: 2,
          overrideProblemTerms: [345, 678, 912],
        })
        await page.goto(session.redirectUrl)
        await page.waitForLoadState('networkidle')
        await expect(page.locator('[data-component="active-session"]')).toHaveAttribute(
          'data-phase',
          'inputting',
          { timeout: 30000 }
        )
        await expect(page.locator('[data-element="outgoing-problem"]')).toHaveCount(0)
        const problem = page.locator('[data-component="vertical-problem"]')

        // The first prefix sum asks for help
        for (const d of '345') {
          if (touch)
            await page
              .locator(`[data-component="numeric-keypad"]:visible [data-skbtn="${d}"]`)
              .tap()
          else await page.keyboard.press(d)
        }
        const panel = page.locator('[data-element="help-panel"]')
        await expect(panel).toBeVisible({ timeout: 15000 })
        await expect(page.locator('[data-element="help-area"]')).toHaveCSS('opacity', '1', {
          timeout: 10000,
        })

        // (1) The problem is centred in the card, where it is without the
        // panel: the panel never pushes it aside, so the bead tooltip keeps
        // its room on the problem's left. (Help itself takes the dock's slot
        // away, so the card, and the problem with it, re-centre as help
        // opens; that is the shell's, before and after this panel.)
        await expect
          .poll(async () => {
            const p = (await problem.boundingBox())!
            const c = (await page.locator('[data-section="problem-area"]').boundingBox())!
            return Math.round(Math.abs(p.x + p.width / 2 - (c.x + c.width / 2)))
          })
          .toBeLessThanOrEqual(1)

        const layout = () =>
          page.evaluate(() => {
            const box = (e: Element | null) => {
              if (!e) return null
              const r = e.getBoundingClientRect()
              return { x: r.x, y: r.y, width: r.width, height: r.height }
            }
            const card = document.querySelector('[data-section="problem-area"]') as HTMLElement
            const panel = document.querySelector('[data-element="help-panel"]') as HTMLElement
            const blocks = Array.from(
              panel.querySelectorAll(
                '[data-element="coach-hint"], [data-element="decomposition-section"]'
              )
            )
            const clipped: string[] = []
            for (const block of blocks)
              for (const e of [block, ...Array.from(block.querySelectorAll('*'))] as HTMLElement[])
                if (
                  !e.closest('[aria-hidden="true"]') &&
                  e.clientWidth > 0 &&
                  e.scrollWidth > e.clientWidth + 1
                )
                  clipped.push(`${e.getAttribute('data-element') ?? e.className}`)
            return {
              card: box(card)!,
              cardScrolls: card.scrollWidth > card.clientWidth,
              panel: box(panel)!,
              blocks: blocks.map(box),
              clipped,
              answerRow: box(document.querySelector('[data-element="answer-row"]')),
              helpAbacus: box(document.querySelector('[data-component="help-abacus"]')),
              terms: Array.from(document.querySelectorAll('[data-element="term-row"]')).map(box),
            }
          })
        const l = await layout()
        // (2) Inside the card, left and right
        expect(l.panel.x, 'the panel starts inside the card').toBeGreaterThanOrEqual(l.card.x - 1)
        expect(l.panel.x + l.panel.width, 'the panel ends inside the card').toBeLessThanOrEqual(
          l.card.x + l.card.width + 1
        )
        // (3) Nothing runs past the card or the panel's own text blocks
        expect(l.cardScrolls, 'the card has no horizontal overflow').toBe(false)
        expect(l.clipped, 'the panel’s text is whole').toEqual([])
        // (4) Clear of the answer row, the help abacus and the terms
        expect(meets(l.panel, l.answerRow), 'panel over the answer row').toBe(false)
        expect(meets(l.panel, l.helpAbacus), 'panel over the help abacus').toBe(false)
        for (const t of l.terms) expect(meets(l.panel, t), 'panel over a term').toBe(false)

        // (5) The bead tooltip, when it shows, keeps off the panel
        await expect(page.locator('[data-component="practice-help-overlay"]')).toHaveAttribute(
          'data-phase',
          'bead-tooltip',
          { timeout: 30000 }
        )
        const tooltip = page.locator('[data-radix-popper-content-wrapper]').first()
        if (await tooltip.isVisible()) {
          expect(
            meets(await tooltip.boundingBox(), await panel.boundingBox()),
            'tooltip over the panel'
          ).toBe(false)
        }

        // (6) An upright phone, scrolled to the end: the floating abacus
        // button is clear of the panel's text
        if (width === 390) {
          await page
            .locator('[data-section="problem-area"]')
            .evaluate((el) => el.scrollTo({ top: el.scrollHeight }))
          const fab = page.locator('[data-component="my-abacus"]')
          await expect
            .poll(async () => {
              const f = await fab.boundingBox()
              const blocks = (await layout()).blocks
              return blocks.some((b) => meets(f, b))
            })
            .toBe(false)
        }
      } finally {
        await context.close()
      }
    })
  }
})
