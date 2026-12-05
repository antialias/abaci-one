/**
 * The phone's URL the kid's screen shows: in the QR and on the copy button
 * alike, with the pairing's phone token in the fragment.
 */
import { render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/components/common/AbacusQRCode', () => ({
  AbacusQRCode: ({ value }: { value: string }) => <div data-testid="qr" data-value={value} />,
}))

import { RemoteCameraQRCode } from '../RemoteCameraQRCode'

describe('RemoteCameraQRCode', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          sessionId: 'pair-1',
          expiresAt: new Date().toISOString(),
          phoneToken: 'tok-1',
        }),
      }))
    )
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('compact, with its copy button: both carry the token in the fragment', async () => {
    const { getByTestId, container } = render(<RemoteCameraQRCode compact showUrl />)

    await waitFor(() =>
      expect(getByTestId('qr').getAttribute('data-value')).toMatch(/\/remote-camera\/pair-1#tok-1$/)
    )
    const copy = container.querySelector('[data-action="copy-phone-url"]')
    expect(copy?.getAttribute('title')).toBe(getByTestId('qr').getAttribute('data-value'))
  })

  it('compact without showUrl: the QR only', async () => {
    const { getByTestId, container } = render(<RemoteCameraQRCode compact />)
    await waitFor(() => expect(getByTestId('qr')).toBeTruthy())
    expect(container.querySelector('[data-action="copy-phone-url"]')).toBeNull()
  })
})
