/**
 * A decorative chunk that fails to load must not take the page down
 * (qa 07/12/2026: NatalLights-*.js 404 showed «Versão desatualizada» on the shop).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { ErrorBoundary } from '../../ErrorBoundary'
import { NatalBannerSlot, NatalLightsSlot } from '.'

// vi.mock is hoisted: the factory must not close over a module-level const.
vi.mock('./NatalLights', () => {
  throw new TypeError('Failed to fetch dynamically imported module: /assets/NatalLights-abc.js')
})
vi.mock('./NatalBanner', () => {
  throw new TypeError('Failed to fetch dynamically imported module: /assets/NatalBanner-abc.js')
})

afterEach(() => window.history.replaceState({}, '', '/'))

describe('Natal chunks that fail to load', () => {
  it('render nothing and keep the page', async () => {
    window.history.replaceState({}, '', '/?season=natal')
    render(
      <ErrorBoundary>
        <NatalBannerSlot variant="shop" />
        <NatalLightsSlot />
        <p>Conteúdo da loja</p>
      </ErrorBoundary>
    )
    // Let the rejected imports settle before asserting the page survived.
    await new Promise((r) => setTimeout(r, 300))
    await waitFor(() => expect(screen.getByTestId('natal-lights')).toBeEmptyDOMElement())
    expect(screen.getByText('Conteúdo da loja')).toBeInTheDocument()
    expect(screen.queryByText(/Versão desatualizada|Algo deu errado|Atualizando/)).toBeNull()
  })
})
