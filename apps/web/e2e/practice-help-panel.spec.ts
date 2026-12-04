/**
 * The coach's panel in an arithmetic problem's help (Gitea #50): every word of
 * it readable, nothing of it cut by the item card, the problem centred.
 *
 * Help opens when the kid types the first prefix sum. The panel goes beside
 * the problem where the card has room on both sides of the centred problem,
 * and under it where it has not. On a card too short for the help, the card
 * scrolls once to the row being worked on; the bead bubble keeps inside the
 * card and hides while its bead is scrolled out of it.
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
}

const UPRIGHT_PHONE = (s: Size) => s.touch && s.width < 600 && s.height > s.width

const SIZES: Size[] = [
  { width: 390, height: 844, touch: true },
  { width: 375, height: 548, touch: true },
  { width: 667, height: 375, touch: true },
  { width: 568, height: 320, touch: true },
  { width: 768, height: 1024, touch: true },
  { width: 1180, height: 820, touch: false },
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
 * The bubble, its bead and the panel now (A41): whether the bubble is shown,
 * whether its bead (Radix's anchor) is in the card, and whether the bubble,
 * where Radix has placed it (hidden ones keep their place), meets the panel
 * or the ✕ standing 8px out over its top right corner
 */
const bubbleState = (page: Page) =>
  page.evaluate(() => {
    const card = document.querySelector('[data-section="problem-area"]') as HTMLElement
    const el = document.querySelector('[data-radix-popper-content-wrapper] > *') as HTMLElement
    const bead = document.querySelector(
      '[data-component="practice-help-overlay"] [data-state$="open"]'
    )
    const panel = document.querySelector('[data-element="help-panel"]')
    const c = card.getBoundingClientRect()
    const b = el.getBoundingClientRect()
    const a = bead!.getBoundingClientRect()
    const p = panel!.getBoundingClientRect()
    const shown = (e: Element) => getComputedStyle(e).visibility !== 'hidden'
    return {
      scrollTop: card.scrollTop,
      maxScroll: card.scrollHeight - card.clientHeight,
      visible: shown(el) && shown(el.parentElement!),
      beadInCard: a.top >= c.top - 0.5 && a.bottom <= c.bottom + 0.5,
      meetsPanel:
        b.left < p.right + 8 && b.right > p.left && b.top < p.bottom && b.bottom > p.top - 8,
    }
  })

/** The bubble shows exactly while its bead is in the card and it is clear of the panel */
async function expectBubbleRule(page: Page, where: string) {
  await expect
    .poll(
      async () => {
        const s = await bubbleState(page)
        return s.visible === (s.beadInCard && !s.meetsPanel) ? 'holds' : JSON.stringify(s)
      },
      { message: `${where}: the bubble shows while its bead is in view and clear of the panel` }
    )
    .toBe('holds')
  return bubbleState(page)
}

/** With help open: every check of the panel, the bubble and the card's scroll */
/** `abacus`: the Abacus part's problem, whose bead at 390x844 is still in the card at the end */
async function checkHelp(page: Page, size: Size, abacus = false) {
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
  expect(meets(l.panel, l.helpAbacus), 'panel over the help abacus').toBe(false)
  for (const t of l.terms) expect(meets(l.panel, t), 'panel over a term').toBe(false)

  // On open, without the kid scrolling: the row being worked on is at the
  // top of the card's visible box, the help abacus under it, and where the
  // card is tall enough the panel's first line of hint. From the row's top,
  // the abacus ends 295px down upright (271px sideways) and the panel's first
  // line 395px: a card showing 309px (375x548) holds the abacus but not that
  // line, one showing 229px (568x320) not the whole abacus
  const shows = l.card.height - 8
  expect(withinY(l.currentRow, l.card), 'the worked-on row is in view').toBe(true)
  if (shows >= l.helpAbacus!.y + l.helpAbacus!.height - l.currentRow!.y)
    expect(withinY(l.helpAbacus, l.card), 'the help abacus is in view').toBe(true)
  if (shows >= l.firstLine!.y + l.firstLine!.height - l.currentRow!.y)
    expect(withinY(l.firstLine, l.card), 'the panel’s first line is in view').toBe(true)

  // (5) The bead bubble shows, inside the card and off the panel
  await expect(page.locator('[data-component="practice-help-overlay"]')).toHaveAttribute(
    'data-phase',
    'bead-tooltip',
    { timeout: 30000 }
  )
  await expect(bubble(page)).toBeVisible()
  const tip = (await bubble(page).boundingBox())!
  expect(meets(tip, await panel.boundingBox()), 'bubble over the panel').toBe(false)
  expect(withinY(tip, l.card), 'the bubble is inside the card').toBe(true)

  // The bubble hides with its bead at once: visibility rides no transition
  expect(
    await bubble(page).evaluate((el) => getComputedStyle(el).transitionProperty),
    'the bubble transitions named properties, not visibility'
  ).not.toMatch(/\ball\b|visibility/)

  // Scrolled to the end: the bubble is hidden or inside the card, never over
  // the session bar
  await card.evaluate((el) => el.scrollTo({ top: el.scrollHeight }))
  await expect
    .poll(async () => {
      if (!(await bubble(page).isVisible())) return 'hidden'
      const b = await bubble(page).boundingBox()
      const c = (await card.boundingBox())!
      return withinY(b, c) ? 'inside' : `outside ${JSON.stringify(b)} ${JSON.stringify(c)}`
    })
    .toMatch(/^(hidden|inside)$/)

  // (6) An upright phone, scrolled to the end: the floating abacus button
  // is clear of the panel's text
  if (UPRIGHT_PHONE(size)) {
    const fab = page.locator('[data-component="my-abacus"]')
    await expect(fab).toBeVisible()
    await expect
      .poll(async () => {
        const f = await fab.boundingBox()
        return (await layout(page)).blocks.some((b) => meets(f, b))
      })
      .toBe(false)
  }

  // (7) The bubble keeps off the panel and its ✕ (A41)
  const atEnd = await expectBubbleRule(page, 'scrolled to the end')
  if (abacus && size.width === 390 && size.height === 844) {
    // Its bead still in the card, the bubble slid down by Radix would meet
    // the panel: it hides, and comes back scrolled up to where help opened
    expect(atEnd.visible, 'at the end the bubble hides').toBe(false)
    expect(atEnd.beadInCard, 'at the end its bead is still in the card').toBe(true)
    await card.evaluate((el, top) => el.scrollTo({ top }), l.scrollTop)
    const back = await expectBubbleRule(page, 'scrolled back up')
    expect(back.visible, 'scrolled back up, the bubble shows again').toBe(true)
  }
  if (size.width === 568 && size.height === 320) {
    // Down from where help opened, through the lower beads: shown while its
    // bead is in view and clear of the panel, shown somewhere below the start
    let shownLower = false
    const { maxScroll } = await bubbleState(page)
    for (let top = l.scrollTop; top <= maxScroll; top += 16) {
      await card.evaluate((el, t) => el.scrollTo({ top: t }), top)
      const s = await expectBubbleRule(page, `scrolled to ${top}`)
      if (s.visible && top > l.scrollTop) shownLower = true
    }
    expect(shownLower, 'scrolled down to the lower beads, the bubble still shows').toBe(true)
  }

  // Help closed: the card is back at its top
  await page.locator('[data-action="close-help-panel"]').click()
  // (the bubble can sit over this button: its side is Gitea #55's)
  await page.locator('[data-action="dismiss-help-abacus"]').dispatchEvent('click')
  await expect(panel).toHaveCount(0)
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
      // At 375 x 548 the full-size answer pad leaves the card 184px under
      // the slim bar, and the bead bubble is 237.5px tall. Input step 5
      // (help in the keys' place) brings this size back.
      test.fixme(
        size.width === 375 && size.height === 548,
        'waits for input step 5 (help in the keys’ place)'
      )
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
        await checkHelp(page, size, true)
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
