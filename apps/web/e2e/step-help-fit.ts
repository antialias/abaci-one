/**
 * The soroban kinds' item and Show me help on a short screen, shared by
 * their specs (Multiply, Divide): the boxes that decide the help's fit, a
 * control reached as a finger reaches it, and the item's parts drawn apart.
 * Not a spec of its own.
 */
import { expect, type Locator, type Page } from '@playwright/test'

/** The boxes that decide the help's fit, for the log and the checks */
export async function helpLayout(page: Page) {
  return page.evaluate(() => {
    const box = (sel: string) => {
      const el = document.querySelector(sel)
      if (!el) return null
      const r = el.getBoundingClientRect()
      return {
        x: Math.round(r.x),
        y: Math.round(r.y),
        w: Math.round(r.width),
        h: Math.round(r.height),
      }
    }
    const area = document.querySelector<HTMLElement>('[data-section="problem-area"]')
    return {
      viewport: { w: window.innerWidth, h: window.innerHeight },
      bar: box('[data-component="practice-sub-nav"]'),
      page: box('[data-component="practice-page"]'),
      area: box('[data-section="problem-area"]'),
      areaScroll: area ? { scroll: area.scrollHeight, client: area.clientHeight } : null,
      card: box('[data-component="step-help"]'),
      picture: box('[data-element="step-help-picture"]'),
      scale: document.querySelector<HTMLElement>('[data-element="step-help-picture"]')?.dataset
        .scale,
      close: box('[data-action="step-help-close"]'),
      back: box('[data-action="step-help-back"]'),
      next: box('[data-action="step-help-next"]'),
      fab: box('[data-component="my-abacus"][data-mode="button"]'),
      keypad: box('[data-component="numeric-keypad"]'),
    }
  })
}

/**
 * A control of the open help can be reached: scrolled into view if need be,
 * then inside the viewport and the one thing under its centre (no session
 * bar, abacus button or keypad over it)
 */
export async function expectReachable(page: Page, action: string) {
  await expectReachableEl(
    page,
    page.locator(
      `[data-component="active-session"] [data-component="step-help"] [data-action="${action}"]`
    ),
    action
  )
}

/**
 * Anything on the item screen can be reached: scrolled into view if need be,
 * then on screen and the one thing under its centre
 */
export async function expectReachableEl(page: Page, el: Locator, action: string) {
  await el.scrollIntoViewIfNeeded()
  await expect(async () => {
    const { width, height } = page.viewportSize()!
    const b = (await el.boundingBox())!
    expect(b.y, `${action} top on screen`).toBeGreaterThanOrEqual(0)
    expect(b.y + b.height, `${action} bottom on screen`).toBeLessThanOrEqual(height + 1)
    expect(b.x + b.width, `${action} right on screen`).toBeLessThanOrEqual(width + 1)
    // Reached as a finger reaches it: every box scrolled to show it is one a
    // finger can scroll (not a clipped one scrolled by script)
    const clippedScroll = await el.evaluate((node) => {
      for (let p = node.parentElement; p; p = p.parentElement) {
        const y = getComputedStyle(p).overflowY
        if (p.scrollTop > 0 && y !== 'auto' && y !== 'scroll')
          return p.dataset.component ?? p.tagName
      }
      return null
    })
    expect(clippedScroll, `${action} not behind a clipped box`).toBeNull()
    const onTop = await el.evaluate((node) => {
      const r = node.getBoundingClientRect()
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
      const area = node.closest('[data-help]')
      return {
        ok: hit !== null && (hit === node || node.contains(hit)),
        hit: hit?.closest('[data-component]')?.getAttribute('data-component') ?? hit?.tagName,
        y: Math.round(r.y),
        areaTop: area ? Math.round(area.getBoundingClientRect().y) : null,
        scrollTop: area?.scrollTop ?? null,
      }
    })
    expect(onTop.ok, `${action} is not covered: ${JSON.stringify(onTop)}`).toBe(true)
  }).toPass({ timeout: 5000 })
}

/** The named parts of the item drawn apart: no two boxes overlap */
export async function expectDisjoint(parts: Record<string, Locator>) {
  const boxes = await Promise.all(
    Object.entries(parts).map(async ([name, el]) => {
      const b = await el.boundingBox()
      expect(b, `${name} is drawn`).not.toBeNull()
      return { name, b: b! }
    })
  )
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const { name: m, b: a } = boxes[i]
      const { name: n, b } = boxes[j]
      const apart =
        a.x + a.width <= b.x + 0.5 ||
        b.x + b.width <= a.x + 0.5 ||
        a.y + a.height <= b.y + 0.5 ||
        b.y + b.height <= a.y + 0.5
      expect(apart, `${m} ${JSON.stringify(a)} and ${n} ${JSON.stringify(b)} overlap`).toBe(true)
    }
}

/** On screen as it is now, no scroll: inside the viewport and below the session bar */
export async function expectInViewNoScroll(page: Page, el: Locator, name: string) {
  const { height } = page.viewportSize()!
  const bar = (await page.locator('[data-component="practice-sub-nav"]').boundingBox())!
  const b = (await el.boundingBox())!
  expect(b.y, `${name} below the session bar`).toBeGreaterThanOrEqual(bar.y + bar.height - 1)
  expect(b.y + b.height, `${name} on screen`).toBeLessThanOrEqual(height + 1)
  const area = page.locator('[data-section="problem-area"]')
  expect(await area.evaluate((e) => e.scrollTop), `${name} without a scroll`).toBe(0)
  // Inside the area's own box too, not cut off at its foot
  const a = (await area.boundingBox())!
  expect(b.y + b.height, `${name} inside the area`).toBeLessThanOrEqual(a.y + a.height + 1)
}

/** The area scrolled back to its top */
export async function scrollAreaToTop(page: Page) {
  await page.locator('[data-section="problem-area"]').evaluate((e) => {
    e.scrollTop = 0
  })
}
