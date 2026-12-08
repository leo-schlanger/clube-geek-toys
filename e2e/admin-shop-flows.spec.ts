import { test, expect, type BrowserContext, type Page } from '@playwright/test'

/**
 * Core production flows: admin product create + shop purchase funnel.
 *
 * Credentials come from env (E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD) — never
 * in this file. The product is named "ZZZ E2E ..." and removed through the
 * panel (Desativar → Excluir) at the end, also when a step fails.
 *
 * The funnel stops at the payment step — it must not click "Continuar para
 * o pagamento", which would create a live Pagar.me charge.
 */

const SHOP = 'https://shop.geeketoys.com.br'
// Canonical host: admin.* answers 301 here, one more hop per page.
const ADMIN = 'https://adm.geeketoys.com.br'

const EMAIL = process.env.E2E_ADMIN_EMAIL ?? ''
const PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? ''

// One product name reused across serial steps.
// The afterAll removes every row with this name, also after a failed step.
const STAMP = process.env.E2E_STAMP ?? String(Date.now()).slice(-8)
const PRODUCT_NAME = `ZZZ E2E ${STAMP}`
// Set when test 4 has removed the product; the afterAll only cleans up after a failure.
let productRemoved = false
const PRODUCT_PRICE = '99.90'
const PRODUCT_STOCK = '7'
const IMAGE_URL = 'https://placehold.co/600x600.png'
const VIDEO_URL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'

// No retries: a failed serial attempt tears the worker down and runs the
// afterAll, which removes the product the retry would need. Re-run instead.
test.describe.configure({ mode: 'serial', retries: 0, timeout: 120_000 })

// Seed cookie consent so the banner (fixed bottom, z-9998) cannot intercept
// clicks on footer buttons (e.g. "Criar Produto").
// nginx allows 20 req/s per IP (burst 120). A cold Playwright context asks for
// ~180 JS chunks at once, so a run from one machine got 429s on chunks and the
// SPA fell into «Atualizando a página…» (only this IP shows 429s on /assets in
// the logs; real visitors do not). Chunks are paced to ~16/s and product
// thumbnails, not under test here, are skipped.
let nextAssetSlot = 0
async function paceRequests(target: BrowserContext) {
  await target.route(/\/uploads\/products\//, (route) => route.abort())
  await target.route(/geek(e|pop)toys\.com\.br\/assets\//, async (route) => {
    const now = Date.now()
    const slot = Math.max(now, nextAssetSlot)
    nextAssetSlot = slot + 60
    if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now))
    await route.continue()
  })
}

async function preConsent(target: BrowserContext | Page) {
  await target.addInitScript(() => {
    try {
      localStorage.setItem(
        'clube_geek_cookie_consent',
        JSON.stringify({ essential: true, analytics: false, acceptedAll: false, date: '2026-01-01' })
      )
    } catch { /* ignore */ }
  })
}

/**
 * Run from a home connection against production, two things break a page that
 * is not under test: nginx's per-IP limit (20 req/s, burst 120) answering 429
 * when another session shares the IP, and a chunk that fails to load (e.g.
 * net::ERR_NETWORK_CHANGED, or a 429 on a JS chunk), which the app shows as
 * «Versão desatualizada» or «Atualizando a página…».
 * Both clear on a reload a few seconds later.
 */
async function settle(page: Page) {
  for (let attempt = 0; attempt < 4; attempt++) {
    await page.waitForLoadState('load').catch(() => {})
    const broken =
      (await page.getByRole('heading', { name: /429 Too Many Requests/i }).isVisible().catch(() => false)) ||
      (await page.getByText(/Versão desatualizada|Atualizando a página/i).first().isVisible().catch(() => false))
    if (!broken) return
    await page.waitForTimeout(5_000 * (attempt + 1))
    await page.reload({ waitUntil: 'load' }).catch(() => {})
  }
}

async function gotoSettled(page: Page, url: string, waitUntil: 'domcontentloaded' | 'networkidle') {
  for (let attempt = 0; ; attempt++) {
    try {
      await page.goto(url, { waitUntil })
      break
    } catch (error) {
      if (attempt >= 2 || !/ERR_NETWORK_CHANGED|ERR_CONNECTION_RESET/.test(String(error))) throw error
      await page.waitForTimeout(3_000)
    }
  }
  await settle(page)
}

test.describe('Admin and shop flows (production)', () => {
  // Always --project=desktop or the product is created twice (mobile).
  test.beforeEach(async ({ page }) => {
    test.skip(!EMAIL || !PASSWORD, 'defina E2E_ADMIN_EMAIL/E2E_ADMIN_PASSWORD')
    await preConsent(page.context())
    await paceRequests(page.context())
  })

  async function dismissCookies(page: Page) {
    const btn = page.getByRole('button', { name: /Aceitar todos/i })
    if (await btn.isVisible().catch(() => false)) await btn.click()
  }

  async function adminLogin(page: Page) {
    await gotoSettled(page, `${ADMIN}/login`, 'domcontentloaded')
    await dismissCookies(page)
    // Chunks are paced (paceRequests), so a cold login page can take a while.
    await page.locator('#email').waitFor({ timeout: 45_000 })
    await page.locator('#email').fill(EMAIL)
    await page.locator('#password').fill(PASSWORD)
    await page.getByRole('button', { name: /Acessar Painel/i }).click()
    await expect(page).toHaveURL(/\/admin/, { timeout: 20_000 })
    // A chunk lost after login leaves «Atualizando a página…» up; the panel
    // is ready once its sidebar is.
    for (let attempt = 0; attempt < 3; attempt++) {
      await settle(page)
      const ready = await page
        .getByRole('button', { name: 'Produtos' })
        .first()
        .waitFor({ timeout: 20_000 })
        .then(() => true)
        .catch(() => false)
      if (ready) return
      await page.reload({ waitUntil: 'load' }).catch(() => {})
    }
    throw new Error('O painel não carregou depois do login')
  }

  /**
   * Product form became tabs on 16/08/2026 (the modal was ~1100 lines of
   * fields in one scroll and the video block sat hidden at the end).
   * Inactive panels are `display:none`, so Playwright must open the tab
   * before touching a field — same as a human operator.
   */
  /**
   * The catalogue is paged (25, A–Z): "ZZZ E2E" sits on the last page, so the
   * row is only reachable through the search box.
   */
  async function abrirProdutoNaLista(page: Page) {
    await page.getByRole('button', { name: 'Produtos' }).first().click()
    await expect(page.getByRole('button', { name: /Novo Produto/i })).toBeVisible({ timeout: 15_000 })
    await page.getByPlaceholder(/Buscar por nome/i).fill(PRODUCT_NAME)
  }

  async function abaDoProduto(page: Page, nome: RegExp) {
    await page.getByRole('tab', { name: nome }).click()
  }

  test('1) admin cadastra um produto ativo com imagem', async ({ page }) => {
    await adminLogin(page)
    // Sidebar nav is client-side — preserves the session.
    await page.getByRole('button', { name: 'Produtos' }).first().click()
    await expect(page.getByRole('button', { name: /Novo Produto/i })).toBeVisible({ timeout: 15_000 })

    await page.getByRole('button', { name: /Novo Produto/i }).click()
    await expect(page.getByText('Novo Produto').first()).toBeVisible()

    await page.locator('#product-name').fill(PRODUCT_NAME)
    await page.locator('#product-description').fill('Produto de teste automatizado E2E — pode apagar.')
    await page.locator('#product-price').fill(PRODUCT_PRICE)
    await page.locator('#product-stock').fill(PRODUCT_STOCK)

    await abaDoProduto(page, /Fotos e vídeos/)
    await page.getByPlaceholder(/Colar URL de imagem externa/i).fill(IMAGE_URL)
    await page.getByRole('button', { name: 'Adicionar imagem por URL' }).click()

    await page.getByRole('button', { name: /Criar Produto/i }).click()

    await expect(page.getByText(/Produto criado!/i)).toBeVisible({ timeout: 15_000 })
    await page.getByPlaceholder(/Buscar por nome/i).fill(PRODUCT_NAME)
    await expect(page.getByRole('cell', { name: PRODUCT_NAME }).first()).toBeVisible({ timeout: 15_000 })
    await page.screenshot({ path: 'e2e/screenshots/flow-1-admin-created.png', fullPage: true })
  })

  test('2) produto aparece na loja e vai ao carrinho', async ({ page }) => {
    await gotoSettled(page, `${SHOP}/?search=${encodeURIComponent('ZZZ E2E')}`, 'networkidle')
    await dismissCookies(page)

    const card = page.getByText(PRODUCT_NAME).first()
    await expect(card, 'produto ativo deve aparecer na loja').toBeVisible({ timeout: 15_000 })
    await card.click()

    await expect(page).toHaveURL(/\/produto\//)
    await expect(page.getByRole('heading', { name: PRODUCT_NAME }).first()).toBeVisible()
    await page.getByRole('button', { name: /Adicionar ao carrinho/i }).click()
    await expect(page.getByText(/adicionado ao carrinho/i)).toBeVisible({ timeout: 10_000 })

    await gotoSettled(page, `${SHOP}/carrinho`, 'networkidle')
    await expect(page.getByText(PRODUCT_NAME).first()).toBeVisible()
    await expect(page.getByText(/R\$\s*99,90/).first()).toBeVisible()
    await page.screenshot({ path: 'e2e/screenshots/flow-2-cart.png', fullPage: true })

    // Persist cart localStorage for the next serial test.
    const storage = await page.context().storageState()
    process.env.__CART_STORAGE = JSON.stringify(storage)
  })

  test('3) checkout up to the payment step, without charging', async ({ browser }) => {
    const state = process.env.__CART_STORAGE ? JSON.parse(process.env.__CART_STORAGE) : undefined
    const ctx = await browser.newContext({ storageState: state })
    await paceRequests(ctx)
    await preConsent(ctx)
    const page = await ctx.newPage()
    try {
      await gotoSettled(page, `${SHOP}/checkout`, 'networkidle')
      await dismissCookies(page)
      await expect(page.getByRole('heading', { name: /Finalizar compra/i })).toBeVisible()

      await page.locator('#name').fill('Cliente Teste E2E')
      await page.locator('#email').fill('e2e-buyer@example.com')

      await expect(page.getByText('PIX', { exact: true })).toBeVisible()
      await expect(page.getByText('Cartão de crédito')).toBeVisible()
      await page.getByText('Cartão de crédito').click()
      await page.getByText('PIX', { exact: true }).click()

      // The CTA stays disabled until a delivery is chosen; pickup needs no CEP.
      await page.getByRole('button', { name: /Retirar na loja/ }).click()

      // Assert the CTA is enabled, but do not click — that creates a live order.
      await expect(page.getByText(/Resumo do pedido/i)).toBeVisible()
      await expect(page.getByRole('button', { name: /^Continuar · R\$/ })).toBeEnabled()
      await page.screenshot({ path: 'e2e/screenshots/flow-3-checkout.png', fullPage: true })
    } finally {
      await ctx.close()
    }
  })

  /**
   * Regression 15/08/2026 — variant and video save dropped on the floor.
   *
   * Walk the path of someone who did not read the hint: fill the axes and
   * save without clicking "Gerar combinações", paste the video URL without
   * clicking "Adicionar". That is exactly how the panel stored a product
   * with no SKU and no video while toasting "Produto atualizado!".
   *
   * Clicking those buttons first would make the test pass with the bug
   * back — so they stay out.
   */
  test('3b) admin saves variants and a video without pressing generate or add', async ({ page }) => {
    await adminLogin(page)
    await abrirProdutoNaLista(page)

    const row = page.getByRole('row', { name: new RegExp(PRODUCT_NAME) })
    await expect(row.first()).toBeVisible({ timeout: 15_000 })
    await row.first().getByRole('button', { name: /Editar produto/i }).click()
    await expect(page.getByText('Editar Produto').first()).toBeVisible()

    await abaDoProduto(page, /Variações/)
    await page.getByLabel(/Ativar variações/i).check()
    await page.getByPlaceholder('Cor', { exact: true }).fill('Cor')
    await page.getByPlaceholder(/Ou cole várias/i).fill('Rosa, Preto')

    // Paste the video URL on another tab and leave it. Saving from
    // Variações is the break-test that the hidden tab's draft is in the save.
    await abaDoProduto(page, /Fotos e vídeos/)
    await page.getByPlaceholder(/Colar link do YouTube/i).fill(VIDEO_URL)
    await abaDoProduto(page, /Variações/)

    await page.getByRole('button', { name: /Salvar Alterações/i }).click()
    await expect(page.getByText(/Produto atualizado!/i)).toBeVisible({ timeout: 20_000 })

    // Reopen: what was stored, not what the screen showed before close.
    await row.first().getByRole('button', { name: /Editar produto/i }).click()
    await expect(page.getByText('Editar Produto').first()).toBeVisible()

    // Tab badge proves the tab did not hide the work.
    await expect(page.getByRole('tab', { name: /Variações/ })).toContainText('2')

    await abaDoProduto(page, /Variações/)
    await expect(
      page.getByText(/2 SKU\(s\)/),
      'as duas variações precisam ter sido gravadas'
    ).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText('Rosa', { exact: true }).first()).toBeVisible()
    await expect(page.getByText('Preto', { exact: true }).first()).toBeVisible()

    await abaDoProduto(page, /Fotos e vídeos/)
    await expect(
      page.getByText(VIDEO_URL, { exact: false }).first(),
      'o link de vídeo colado precisa ter sido gravado'
    ).toBeVisible()

    await page.screenshot({ path: 'e2e/screenshots/flow-3b-variants-video.png', fullPage: true })
    await page.getByRole('button', { name: /Cancelar/i }).first().click().catch(() => {})
  })

  test('4) admin edita o produto e desativa; some da loja', async ({ page }) => {
    await adminLogin(page)
    await abrirProdutoNaLista(page)

    const row = page.getByRole('row', { name: new RegExp(PRODUCT_NAME) })
    await expect(row.first()).toBeVisible({ timeout: 15_000 })
    await row.first().getByRole('button', { name: /Editar produto/i }).click()

    await expect(page.getByText('Editar Produto').first()).toBeVisible()
    await page.locator('#product-price').fill('79.90')
    await page.getByRole('button', { name: /Salvar Alterações/i }).click()
    await expect(page.getByText(/Produto atualizado!/i)).toBeVisible({ timeout: 15_000 })

    // Deactivate fires window.confirm.
    page.once('dialog', (d) => d.accept())
    await row.first().getByRole('button', { name: /Desativar produto/i }).click()
    await expect(page.getByText(/Produto desativado/i)).toBeVisible({ timeout: 15_000 })
    await page.screenshot({ path: 'e2e/screenshots/flow-4-deactivated.png', fullPage: true })

    const shop = await page.context().newPage()
    await gotoSettled(shop, `${SHOP}/?search=${encodeURIComponent('ZZZ E2E')}`, 'networkidle')
    await expect(shop.getByText(PRODUCT_NAME)).toHaveCount(0)
    await shop.close()

    // Deactivated rows stay in the panel; "Excluir" removes it for good (and
    // cleans the e2e product). It was never sold, so the API accepts.
    page.once('dialog', (d) => d.accept())
    await row.first().getByRole('button', { name: /Excluir produto/i }).click()
    await expect(page.getByText(/Produto excluído/i)).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('row', { name: new RegExp(PRODUCT_NAME) })).toHaveCount(0)
    productRemoved = true
  })

  // A step that fails half-way must not leave the test product in the shop.
  test.afterAll(async ({ browser }) => {
    if (!EMAIL || !PASSWORD || productRemoved) return
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 } })
    await preConsent(context)
    await paceRequests(context)
    const page = await context.newPage()
    try {
      await adminLogin(page)
      await abrirProdutoNaLista(page)
      const rows = page.getByRole('row', { name: new RegExp(PRODUCT_NAME) })
      // A re-run with the same E2E_STAMP can leave more than one.
      for (let left = 5; left > 0; left--) {
        const row = rows.first()
        const found = await row
          .waitFor({ state: 'visible', timeout: 10_000 })
          .then(() => true)
          .catch(() => false)
        if (!found) return
        const desativar = row.getByRole('button', { name: /Desativar produto/i })
        if (await desativar.isVisible()) {
          page.once('dialog', (d) => d.accept())
          await desativar.click()
          await expect(row.getByRole('button', { name: /Excluir produto/i })).toBeVisible({ timeout: 15_000 })
        }
        const before = await rows.count()
        page.once('dialog', (d) => d.accept())
        await row.getByRole('button', { name: /Excluir produto/i }).click()
        await expect(rows).toHaveCount(before - 1, { timeout: 15_000 })
      }
    } finally {
      await context.close()
    }
  })
})
