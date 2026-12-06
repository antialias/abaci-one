/**
 * The coach's panel in an arithmetic problem's help (Gitea #50): every word of
 * it readable, nothing of it cut by the item card, the problem centred.
 *
 * Help opens when the kid types the first prefix sum. The panel goes beside
 * the problem where the card has room on both sides of the centred problem,
 * and under it where it has not. On a card too short for the help, the card
 * scrolls once to the row being worked on. The help abacus is the answer
 * pad's, in its digit keys' place (A46): off the problem, the pad's size
 * unchanged; the bead bubble hides while it would meet the panel.
 */
import { type APIRequestContext, expect, type Page, test } from '@playwright/test'
import { answerArithmetic } from './helpers/answerArithmetic'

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

/** `inner`'s top and bottom are within `outer`'s, to a pixel */
const withinY = (inner: Box | null, outer: Box) =>
  !!inner && inner.y >= outer.y - 1 && inner.y + inner.height <= outer.y + outer.height + 1

async function debugSession(request: APIRequestContext, data: Record<string, unknown>) {
  const created = await request.post('/api/debug/practice-session', { data })
  expect(created.ok(), await created.text()).toBeTruthy()
  return (await created.json()) as { playerId: string; sessionId: string; redirectUrl: string }
}

interface Size {
  width: number
  height: number
  touch: boolean
  /** Where the bead bubble must be as help opens (A46): beside the help abacus on an iPad, hidden on a phone */
  bubble?: 'shown' | 'hidden'
}

const SIZES: Size[] = [
  { width: 390, height: 844, touch: true, bubble: 'hidden' },
  { width: 375, height: 548, touch: true },
  { width: 667, height: 375, touch: true },
  { width: 568, height: 320, touch: true },
  { width: 768, height: 1024, touch: true },
  { width: 820, height: 1180, touch: true },
  { width: 1180, height: 820, touch: false },
]

/** The five sizes the pad's own checks run at (A46) */
const PAD_SIZES: Size[] = [
  { width: 390, height: 844, touch: true },
  { width: 390, height: 664, touch: true },
  { width: 667, height: 375, touch: true },
  { width: 820, height: 1180, touch: true },
  { width: 1180, height: 820, touch: true },
]

const inputting = (page: Page) =>
  expect(page.locator('[data-component="active-session"]')).toHaveAttribute(
    'data-phase',
    'inputting',
    { timeout: 30000 }
  )

async function typeDigits(page: Page, size: Size, digits: string) {
  for (const d of digits) {
    if (size.touch) await page.locator(`[data-component="answer-pad"] [data-key="${d}"]`).tap()
    else await page.keyboard.press(d)
  }
}

const layout = (page: Page) =>
  page.evaluate(() => {
    const box = (e: Element | null) => {
      if (!e) return null
      const r = e.getBoundingClientRect()
      return { x: r.x, y: r.y, width: r.width, height: r.height }
    }
    const card = document.querySelector('[data-section="problem-area"]') as HTMLElement
    const panel = document.querySelector('[data-element="help-panel"]') as HTMLElement
    const blocks = Array.from(
      panel.querySelectorAll('[data-element="coach-hint"], [data-element="decomposition-section"]')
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
    // The panel's first line of hint text
    const hint = panel.querySelector('[data-element="coach-hint"]')
    let firstLine: ReturnType<typeof box> = null
    if (hint) {
      const range = document.createRange()
      range.selectNodeContents(hint)
      const r = range.getClientRects()[0]
      if (r) firstLine = { x: r.x, y: r.y, width: r.width, height: r.height }
    }
    return {
      card: box(card)!,
      cardScrolls: card.scrollWidth > card.clientWidth,
      scrollTop: card.scrollTop,
      panel: box(panel)!,
      firstLine,
      blocks: blocks.map(box),
      clipped,
      answerRow: box(document.querySelector('[data-element="answer-row"]')),
      pad: box(document.querySelector('[data-component="answer-pad"]')),
      slot: box(document.querySelector('[data-element="answer-pad-slot"]')),
      helpAbacus: box(document.querySelector('[data-component="help-abacus"]')),
      currentRow: box(
        document.querySelector('[data-element="problem-container"] [data-term-status="current"]')
      ),
      terms: Array.from(document.querySelectorAll('[data-element="term-row"]')).map(box),
    }
  })

// The bubble's painted box (the wrapper around it is what Radix hides, and a
// box can stay painted after its wrapper is hidden)
const bubble = (page: Page) => page.locator('[data-radix-popper-content-wrapper] > *').first()

/**
 * The bubble now: whether it is shown, and whether, where Radix has placed
 * it (hidden ones keep their place), it meets what it must keep off: the
 * panel or the ✕ standing 8px out over its top right corner (A41), the help
 * abacus's rods, or the pad's ✕ and ✓ (A46). Its bead is the pad's, so the
 * card's scroll moves only the panel
 */
const bubbleState = (page: Page) =>
  page.evaluate(() => {
    const card = document.querySelector('[data-section="problem-area"]') as HTMLElement
    const el = document.querySelector('[data-radix-popper-content-wrapper] > *') as HTMLElement
    const panel = document.querySelector('[data-element="help-panel"]')
    const b = el.getBoundingClientRect()
    const p = panel!.getBoundingClientRect()
    const shown = (e: Element) => getComputedStyle(e).visibility !== 'hidden'
    const over = (e: Element | null) => {
      if (!e) return false
      const r = e.getBoundingClientRect()
      return b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top
    }
    const keys = Array.from(
      document.querySelectorAll(
        '[data-component="answer-pad"] [data-action="close-pad-help"], [data-component="answer-pad"] [data-action="submit"]'
      )
    )
    const meetsPanel =
      b.left < p.right + 8 && b.right > p.left && b.top < p.bottom && b.bottom > p.top - 8
    const meetsAbacus = over(document.querySelector('[data-component="practice-help-overlay"]'))
    const meetsKeys = keys.some(over)
    return {
      scrollTop: card.scrollTop,
      maxScroll: card.scrollHeight - card.clientHeight,
      visible: shown(el) && shown(el.parentElement!),
      meetsPanel,
      meetsAbacus,
      meetsKeys,
      meetsAny: meetsPanel || meetsAbacus || meetsKeys,
    }
  })

/** The bubble shows exactly while it is clear of the panel, the help abacus and the pad's ✕ and ✓ */
async function expectBubbleRule(page: Page, where: string) {
  await expect
    .poll(
      async () => {
        const s = await bubbleState(page)
        return s.visible === !s.meetsAny ? 'holds' : JSON.stringify(s)
      },
      { message: `${where}: the bubble shows while it is clear of what it keeps off` }
    )
    .toBe('holds')
  return bubbleState(page)
}

/** With help open: every check of the panel, the help abacus in the pad, the bubble and the card's scroll */
async function checkHelp(page: Page, size: Size) {
  const problem = page.locator('[data-component="vertical-problem"]').first()
  const card = page.locator('[data-section="problem-area"]')
  const panel = page.locator('[data-element="help-panel"]')
  await expect(panel).toBeVisible({ timeout: 15000 })
  await expect(page.locator('[data-element="help-area"]')).toHaveCSS('opacity', '1', {
    timeout: 10000,
  })

  // (1) The problem is centred in the card (the panel never pushes it aside,
  // so the bead bubble keeps its room on the problem's left)
  await expect
    .poll(async () => {
      const p = (await problem.boundingBox())!
      const c = (await card.boundingBox())!
      return Math.round(Math.abs(p.x + p.width / 2 - (c.x + c.width / 2)))
    })
    .toBeLessThanOrEqual(1)

  const l = await layout(page)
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
  // (the panel as the card shows it: scrolled past its foot it is clipped)
  const shownPanel = {
    ...l.panel,
    height: Math.min(l.panel.y + l.panel.height, l.card.y + l.card.height) - l.panel.y,
  }
  expect(meets(shownPanel, l.helpAbacus), 'panel over the help abacus').toBe(false)
  for (const t of l.terms) expect(meets(l.panel, t), 'panel over a term').toBe(false)

  // The help abacus is the answer pad's (A46): in its slot, in the digit
  // keys' place, never over the problem; ✕ in ⌫'s cell, ✓ beside it
  const pad = page.locator('[data-component="answer-pad"]')
  await expect(pad).toHaveAttribute('data-face', 'help')
  await expect(pad.locator('[data-component="help-abacus"]')).toBeVisible()
  await expect(pad.locator('[data-element="help-area"]')).toHaveCount(1)
  await expect(pad.locator('[data-key="7"]')).toHaveCount(0)
  await expect(pad.locator('[data-action="close-pad-help"]')).toBeVisible()
  await expect(pad.locator('[data-action="submit"]')).toBeVisible()
  expect(l.helpAbacus, 'the help abacus is drawn').not.toBeNull()
  const inSlot =
    l.helpAbacus!.x >= l.slot!.x - 1 &&
    l.helpAbacus!.x + l.helpAbacus!.width <= l.slot!.x + l.slot!.width + 1 &&
    withinY(l.helpAbacus, l.slot!)
  expect(inSlot, 'the help abacus fits in the pad’s slot').toBe(true)
  expect(meets(l.helpAbacus, l.card), 'the help abacus is off the problem’s card').toBe(false)
  for (const t of l.terms) expect(meets(l.helpAbacus, t), 'help abacus over a term').toBe(false)

  // On open, without the kid scrolling: the row being worked on is in the
  // card's visible box, and where the card is tall enough the panel's first
  // line of hint (it no longer shares the card with the help abacus)
  const shows = l.card.height - 8
  expect(withinY(l.currentRow, l.card), 'the worked-on row is in view').toBe(true)
  if (shows >= l.firstLine!.y + l.firstLine!.height - l.currentRow!.y)
    expect(withinY(l.firstLine, l.card), 'the panel’s first line is in view').toBe(true)

  // (5) The bead bubble shows, inside the card and off the panel
  await expect(page.locator('[data-component="practice-help-overlay"]')).toHaveAttribute(
    'data-phase',
    'bead-tooltip',
    { timeout: 30000 }
  )
  // Shown where it is clear of the panel, the help abacus's rods and the
  // pad's ✕ and ✓, hidden where it would meet them (A46). Placed beside its
  // bead it meets the help abacus's own rods at every size measured, so it
  // is hidden on a phone; on an iPad too, for now (where it should go
  // there is open: A46)
  const opened = await expectBubbleRule(page, 'as help opened')
  if (size.bubble)
    expect(opened.visible, `the bubble is ${size.bubble}`).toBe(size.bubble === 'shown')
  if (opened.visible) {
    const tip = (await bubble(page).boundingBox())!
    expect(meets(tip, await panel.boundingBox()), 'bubble over the panel').toBe(false)
    expect(meets(tip, l.helpAbacus), 'bubble over the help abacus').toBe(false)
    expect(tip.y >= -1 && tip.y + tip.height <= size.height + 1, 'the bubble is on screen').toBe(
      true
    )
    // It takes no tap meant for the abacus or the keys: what is under each
    // of their centres is theirs
    const ownTaps = await page.evaluate(() => {
      const els = [
        document.querySelector('[data-component="help-abacus"]'),
        document.querySelector('[data-component="answer-pad"] [data-action="close-pad-help"]'),
        document.querySelector('[data-component="answer-pad"] [data-action="submit"]'),
      ]
      return els.every((el) => {
        if (!el) return false
        const r = el.getBoundingClientRect()
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
        return !!hit && (el === hit || el.contains(hit))
      })
    })
    expect(ownTaps, 'the help abacus and the pad’s ✕ and ✓ take their own taps').toBe(true)
  }

  // The bubble hides with its bead at once: visibility rides no transition
  expect(
    await bubble(page).evaluate((el) => getComputedStyle(el).transitionProperty),
    'the bubble transitions named properties, not visibility'
  ).not.toMatch(/\ball\b|visibility/)

  // (6) No floating abacus button over the panel's text: the session's
  // screen has none (A44: the abacus is the answer pad's)
  await expect(page.locator('[data-component="my-abacus"][data-mode="button"]')).toHaveCount(0)

  // (7) The bubble keeps off the panel and its ✕ (A41), the card scrolled
  // from where help opened to its end
  const { maxScroll } = await bubbleState(page)
  for (let top = l.scrollTop; top <= maxScroll; top += 32) {
    await card.evaluate((el, t) => el.scrollTo({ top: t }), top)
    await expectBubbleRule(page, `scrolled to ${top}`)
  }
  await card.evaluate((el) => el.scrollTo({ top: el.scrollHeight }))
  await expectBubbleRule(page, 'scrolled to the end')

  // Help closed (the pad's ✕, then the panel's ✕): the keys come back in
  // the same pad while the panel stays, no layout hop, and once the panel
  // goes the card is back at its top
  const samePad = async (where: string) => {
    const now = (await pad.boundingBox())!
    expect(
      Math.abs(now.width - l.pad!.width),
      `${where}: the pad's width the same`
    ).toBeLessThanOrEqual(1)
    expect(
      Math.abs(now.height - l.pad!.height),
      `${where}: the pad's height the same`
    ).toBeLessThanOrEqual(1)
  }
  const close = pad.locator('[data-action="close-pad-help"]')
  if (size.touch) await close.tap()
  else await close.click()
  await expect(panel).toBeVisible()
  if (size.touch) {
    await expect(pad).toHaveAttribute('data-face', 'keys')
    await samePad('after ✕, the panel open')
  }
  // (a real click: a hidden bubble over the ✕ must not take it)
  await page.locator('[data-action="close-help-panel"]').click()
  await expect(panel).toHaveCount(0)
  // (with a keyboard, the latch hides the keys again once help goes)
  if (size.touch) {
    await expect(pad).toHaveAttribute('data-face', 'keys')
    await samePad('after help closed')
  }
  await expect.poll(() => card.evaluate((el) => el.scrollTop)).toBe(0)
}

test.describe('The coach panel in an arithmetic problem’s help', () => {
  for (const size of SIZES) {
    test(`Abacus at ${size.width}x${size.height}: the panel is whole, inside the card, the problem centred`, async ({
      browser,
      request,
      baseURL,
    }) => {
      test.setTimeout(120_000)
      const context = await browser.newContext({
        viewport: { width: size.width, height: size.height },
        hasTouch: size.touch,
        isMobile: size.touch,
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
        await inputting(page)
        await expect(page.locator('[data-element="outgoing-problem"]')).toHaveCount(0)
        // The first prefix sum asks for help
        await typeDigits(page, size, '345')
        await checkHelp(page, size)
      } finally {
        await context.close()
      }
    })
  }

  for (const size of SIZES.filter((s) => s.width === 390 || s.width === 1180)) {
    test(`Visualize at ${size.width}x${size.height}: the same`, async ({
      browser,
      request,
      baseURL,
    }) => {
      test.setTimeout(180_000)
      const context = await browser.newContext({
        viewport: { width: size.width, height: size.height },
        hasTouch: size.touch,
        isMobile: size.touch,
        storageState: 'e2e/.auth/admin.json',
        baseURL,
      })
      const page = await context.newPage()
      try {
        // Abacus, then Visualize (a fresh kid has no Linear part)
        const session = await debugSession(request, {
          preset: 'number-size-trio',
          overrideProblemTerms: [27, 48, 19],
        })
        await page.goto(session.redirectUrl)
        await inputting(page)
        await answerArithmetic(page, request, session.playerId, session.sessionId, {
          touch: size.touch,
        })
        const transition = page.locator('[data-component="part-transition-screen"]')
        await expect(transition).toBeVisible({ timeout: 20000 })
        await transition.locator('[data-action="skip-transition"]').click()
        await expect(transition).toHaveCount(0, { timeout: 10000 })
        await inputting(page)
        await expect(page.locator('[data-element="outgoing-problem"]')).toHaveCount(0)
        // The Visualize item's own terms: type its first
        const first = (await page.locator('[data-element="term-row"]').first().innerText()).replace(
          /\D/g,
          ''
        )
        await typeDigits(page, size, first)
        await checkHelp(page, size)
      } finally {
        await context.close()
      }
    })
  }
})

/**
 * The answer pad through every step of help (A46): its outer box the same
 * before help, with help open, after its ✕ with the panel still open, all
 * through the answer's replay once the target is reached, and after help
 * closes; and the help abacus scaled to its slot, centred, inside the pad.
 */
test.describe('The answer pad through help', () => {
  for (const size of PAD_SIZES) {
    test(`at ${size.width}x${size.height}: one size throughout; the help abacus fits its slot, centred`, async ({
      browser,
      request,
      baseURL,
    }) => {
      test.setTimeout(120_000)
      const context = await browser.newContext({
        viewport: { width: size.width, height: size.height },
        hasTouch: true,
        isMobile: true,
        storageState: 'e2e/.auth/admin.json',
        baseURL,
      })
      const page = await context.newPage()
      try {
        // 3 + 4 + 5 + 6: the running total 3 asks for help with + 4, then 7
        // for help with + 5
        const session = await debugSession(request, {
          preset: 'minimal',
          overrideProblemTerms: [3, 4, 5, 6],
        })
        await page.goto(session.redirectUrl)
        await inputting(page)
        await expect(page.locator('[data-element="outgoing-problem"]')).toHaveCount(0)
        const pad = page.locator('[data-component="answer-pad"]')
        await expect(pad).toHaveAttribute('data-face', 'keys')
        const before = (await pad.boundingBox())!
        const same = async (where: string) => {
          const now = (await pad.boundingBox())!
          expect(
            [Math.round(now.width - before.width), Math.round(now.height - before.height)],
            `${where}: the pad's size`
          ).toEqual([0, 0])
        }
        const slotFit = async (where: string) => {
          const f = await page.evaluate(() => {
            const box = (sel: string) => {
              const r = document.querySelector(sel)!.getBoundingClientRect()
              return { l: r.left, t: r.top, r: r.right, b: r.bottom }
            }
            return {
              pad: box('[data-component="answer-pad"]'),
              slot: box('[data-element="answer-pad-slot"]'),
              drawn: box('[data-component="answer-pad"] [data-component="help-abacus"]'),
            }
          })
          const inside = (a: typeof f.pad, b: typeof f.pad) =>
            a.l >= b.l - 1 && a.t >= b.t - 1 && a.r <= b.r + 1 && a.b <= b.b + 1
          expect(inside(f.drawn, f.slot), `${where}: the drawing fits its slot`).toBe(true)
          expect(inside(f.slot, f.pad), `${where}: the slot is inside the pad`).toBe(true)
          expect(
            [
              Math.round(Math.abs((f.drawn.l + f.drawn.r - f.slot.l - f.slot.r) / 2)),
              Math.round(Math.abs((f.drawn.t + f.drawn.b - f.slot.t - f.slot.b) / 2)),
            ],
            `${where}: the drawing is centred in its slot`
          ).toEqual([0, 0])
        }
        const panel = page.locator('[data-element="help-panel"]')
        const openHelp = async (runningTotal: string) => {
          await typeDigits(page, size, runningTotal)
          await expect(pad).toHaveAttribute('data-face', 'help', { timeout: 15000 })
          await expect(page.locator('[data-element="help-area"]')).toHaveCSS('opacity', '1', {
            timeout: 10000,
          })
        }

        await openHelp('3')
        await same('help open')
        await slotFit('help open')
        await page.evaluate(() => {
          const el = document.querySelector('[data-component="answer-pad"]')!
          const w = window as unknown as { padSizes: string[] }
          w.padSizes = []
          new ResizeObserver(() => {
            const r = el.getBoundingClientRect()
            w.padSizes.push(`${Math.round(r.width)}x${Math.round(r.height)}`)
          }).observe(el)
        })
        // Help worked to its target: every size the pad takes from then
        // until the replay of the answer ends is recorded
        const abacus = pad.locator('[data-component="help-abacus"]')
        // 3 → 7: the heaven bead (8), then the third earth bead down (7)
        await abacus.locator('[data-testid="bead-place-0-heaven"]').tap({ timeout: 10_000 })
        await abacus.locator('[data-testid="bead-place-0-earth-pos-2"]').tap({ timeout: 10_000 })
        await expect(page.locator('[data-component="practice-help-overlay"]')).toHaveAttribute(
          'data-at-target',
          'true'
        )
        // The replay ends with help closed and the keys
        await expect(page.locator('[data-component="active-session"]')).toHaveAttribute(
          'data-phase',
          'inputting',
          { timeout: 15000 }
        )
        await expect(pad).toHaveAttribute('data-face', 'keys')
        await same('after the replay')
        const seen = await page.evaluate(
          () => (window as unknown as { padSizes: string[] }).padSizes
        )
        expect([...new Set(seen)], 'every size the pad took through the replay').toEqual([
          `${Math.round(before.width)}x${Math.round(before.height)}`,
        ])
        // Help with + 5; ✕ in ⌫'s cell: the keys, the panel still open
        await openHelp('7')
        await same('help open again')
        await pad.locator('[data-action="close-pad-help"]').tap({ timeout: 10_000 })
        await expect(pad).toHaveAttribute('data-face', 'keys')
        await expect(panel).toBeVisible()
        await same('after ✕, the panel open')
        // The panel's ✕: help closes
        const closePanel = page.locator('[data-action="close-help-panel"]')
        await closePanel.click({ timeout: 10_000 })
        await expect(panel).toHaveCount(0)
        await same('after help closed')
      } finally {
        await context.close()
      }
    })
  }
})
