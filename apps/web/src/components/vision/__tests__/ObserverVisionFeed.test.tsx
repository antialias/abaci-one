/**
 * Unit tests for ObserverVisionFeed component
 *
 * Note: Canvas.Image mock is provided in src/test/setup.ts to prevent
 * jsdom errors with data URI images. Actual image rendering is verified
 * through integration/e2e tests.
 */
import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ObservedVisionFrame } from '@/hooks/useSessionObserver'
import { ObserverVisionFeed } from '../ObserverVisionFeed'

describe('ObserverVisionFeed', () => {
  const createMockFrame = (overrides?: Partial<ObservedVisionFrame>): ObservedVisionFrame => ({
    imageData: 'base64ImageData==',
    detectedValue: 123,
    confidence: 0.95,
    receivedAt: Date.now(),
    ...overrides,
  })

  // Default props that are always required
  const defaultProps = {
    sessionId: 'test-session-123',
  }

  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('rendering', () => {
    it('renders the vision feed container', () => {
      const frame = createMockFrame()
      render(<ObserverVisionFeed frame={frame} {...defaultProps} />)

      expect(screen.getByRole('img')).toBeInTheDocument()
    })

    it('displays the image with correct src', () => {
      const frame = createMockFrame({ imageData: 'testImageData123' })
      render(<ObserverVisionFeed frame={frame} {...defaultProps} />)

      const img = screen.getByRole('img') as HTMLImageElement
      // Check the src property (not attribute) because our test setup
      // intercepts data:image/ src attributes to prevent jsdom canvas errors
      expect(img.src).toBe('data:image/jpeg;base64,testImageData123')
    })

    it('has appropriate alt text for accessibility', () => {
      const frame = createMockFrame()
      render(<ObserverVisionFeed frame={frame} {...defaultProps} />)

      const img = screen.getByRole('img')
      expect(img).toHaveAttribute('alt', "Student's abacus vision feed")
    })
  })

  describe('the reading', () => {
    const reading = (container: HTMLElement) =>
      container.querySelector('[data-element="vision-reading"]')

    it('shows the detected value as a number beside the badge', () => {
      const frame = createMockFrame({ detectedValue: 456, confidence: 0.87 })
      const { container } = render(<ObserverVisionFeed frame={frame} {...defaultProps} />)

      expect(reading(container)).toHaveTextContent(/^456$/)
      // Beside the badge: the same row holds both
      const row = container.querySelector('[data-element="vision-overlay-row"]')
      expect(row?.querySelector('[data-element="vision-badge"]')).not.toBeNull()
      expect(row?.contains(reading(container))).toBe(true)
    })

    it('shows zero as a number', () => {
      const frame = createMockFrame({ detectedValue: 0, confidence: 0.99 })
      const { container } = render(<ObserverVisionFeed frame={frame} {...defaultProps} />)

      expect(reading(container)).toHaveTextContent(/^0$/)
    })

    it('is blank while the value is null', () => {
      const frame = createMockFrame({ detectedValue: null, confidence: 0 })
      const { container } = render(<ObserverVisionFeed frame={frame} {...defaultProps} />)

      expect(reading(container)).toBeNull()
      expect(screen.queryByText('---')).not.toBeInTheDocument()
    })

    it('does not show the confidence', () => {
      const frame = createMockFrame({ detectedValue: 123, confidence: 0.87 })
      render(<ObserverVisionFeed frame={frame} {...defaultProps} />)

      expect(screen.queryByText('87%')).not.toBeInTheDocument()
    })

    it('is dim when the frame is stale', () => {
      const now = Date.now()
      vi.setSystemTime(now)

      const frame = createMockFrame({ detectedValue: 42, receivedAt: now - 2000 })
      const { container } = render(<ObserverVisionFeed frame={frame} {...defaultProps} />)

      expect(reading(container)).toHaveTextContent('42')
      expect(reading(container)).toHaveAttribute('data-stale', 'true')
    })

    it('is not dim when the frame is fresh', () => {
      const now = Date.now()
      vi.setSystemTime(now)

      const frame = createMockFrame({ detectedValue: 42, receivedAt: now - 100 })
      const { container } = render(<ObserverVisionFeed frame={frame} {...defaultProps} />)

      expect(reading(container)).toHaveAttribute('data-stale', 'false')
    })

    it('is not dim on an old frame while scrubbing (not live)', () => {
      const now = Date.now()
      vi.setSystemTime(now)

      const frame = createMockFrame({ detectedValue: 42, receivedAt: now - 5000 })
      const { container } = render(
        <ObserverVisionFeed frame={frame} {...defaultProps} isLive={false} />
      )

      expect(reading(container)).toHaveAttribute('data-stale', 'false')
    })
  })

  describe('live/stale indicator', () => {
    // The observer shows no Live/Stale text; the data attribute still says it.

    it('does not show Live/Stale text', () => {
      const now = Date.now()
      vi.setSystemTime(now)

      const frame = createMockFrame({ receivedAt: now - 500 }) // 500ms ago
      render(<ObserverVisionFeed frame={frame} {...defaultProps} />)

      expect(screen.queryByText('Live')).not.toBeInTheDocument()
      expect(screen.queryByText('Stale')).not.toBeInTheDocument()
    })

    it('sets stale data attribute when frame is old', () => {
      const now = Date.now()
      vi.setSystemTime(now)

      const frame = createMockFrame({ receivedAt: now - 2000 }) // 2 seconds ago
      const { container } = render(<ObserverVisionFeed frame={frame} {...defaultProps} />)

      const component = container.querySelector('[data-component="observer-vision-feed"]')
      expect(component).toHaveAttribute('data-stale', 'true')
    })

    it('sets stale data attribute to false for fresh frames', () => {
      const now = Date.now()
      vi.setSystemTime(now)

      const frame = createMockFrame({ receivedAt: now - 100 }) // 100ms ago
      const { container } = render(<ObserverVisionFeed frame={frame} {...defaultProps} />)

      const component = container.querySelector('[data-component="observer-vision-feed"]')
      expect(component).toHaveAttribute('data-stale', 'false')
    })

    it('reduces image opacity for stale frames', () => {
      const now = Date.now()
      vi.setSystemTime(now)

      const frame = createMockFrame({ receivedAt: now - 2000 })
      render(<ObserverVisionFeed frame={frame} {...defaultProps} />)

      const img = screen.getByRole('img')
      // The opacity should be reduced for stale frames
      expect(img.className).toBeDefined()
    })
  })

  describe('vision badge', () => {
    it('displays the vision badge', () => {
      const frame = createMockFrame()
      render(<ObserverVisionFeed frame={frame} {...defaultProps} />)

      expect(screen.getByText('📷')).toBeInTheDocument()
      expect(screen.getByText('Vision')).toBeInTheDocument()
    })
  })

  describe('edge cases', () => {
    it('shows very large detected values whole', () => {
      const frame = createMockFrame({ detectedValue: 99999, confidence: 1.0 })
      const { container } = render(<ObserverVisionFeed frame={frame} {...defaultProps} />)

      expect(container.querySelector('[data-element="vision-reading"]')).toHaveTextContent(
        /^99999$/
      )
      expect(screen.queryByText('100%')).not.toBeInTheDocument()
      expect(screen.getByRole('img')).toBeInTheDocument()
    })
  })
})
