/**
 * Admin period report as a PDF.
 *
 * Built with pdf-lib and the standard fonts, same as the contract generator, so
 * no font file ships in the bundle. That choice has one consequence this file
 * has to handle: the standard fonts encode WinAnsi only, and a K-pop catalogue
 * routinely carries Hangul and emoji in product names — pdf-lib throws on the
 * first unencodable character, which would turn "download the report" into a
 * crash. Every string from the database goes through `toPdfText` first.
 */

import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib'
import { LEDGER_KIND_LABEL, LEDGER_STATUS_LABEL, PAYMENT_METHOD_LABEL, type OverviewReport, type OverviewPeriod } from './reports'
import { formatRange, includesCancelled, reportBasename, revenueTotals, type ReportView } from './report-format'
import { COMPANY } from './company'

// Kept importable from here: the PDF tests and older callers read them from this module.
export { formatRange, lastDay, reportBasename, revenueTotals, rioDate } from './report-format'

// Brand (DESIGN.md): Hot Pink primary, Pop Yellow accent.
const PINK = rgb(0xf0 / 255, 0x40 / 255, 0x80 / 255)
const YELLOW = rgb(0xfc / 255, 0xbe / 255, 0x04 / 255)
const INK = rgb(0.11, 0.11, 0.13)
const MUTED = rgb(0.42, 0.44, 0.5)
const RULE = rgb(0.87, 0.88, 0.9)
const POSITIVE = rgb(0.13, 0.6, 0.31)
const NEGATIVE = rgb(0.79, 0.19, 0.19)

const PAGE_WIDTH = 595.28
const PAGE_HEIGHT = 841.89
const MARGIN = 48
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2

/** WinAnsi's 0x80–0x9F block: typographic quotes, dashes, bullet, ellipsis. */
const WIN_ANSI_EXTRAS = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ'

/**
 * Drop anything the standard fonts cannot encode.
 *
 * Losing a Hangul product name to a placeholder is a cosmetic problem; throwing
 * mid-render is a broken feature.
 */
export function toPdfText(value: string): string {
  let out = ''
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0
    const encodable =
      (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || WIN_ANSI_EXTRAS.includes(char)
    if (encodable) out += char
  }
  return out.replace(/\s+/g, ' ').trim()
}

function money(value: number): string {
  return `R$ ${value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function integer(value: number): string {
  return value.toLocaleString('pt-BR')
}

/** The "Não realizado" block. Cancelled lines appear only when the admin asked for them. */
export function unrealizedPdfBlock(
  sales: OverviewReport['sales'],
  club: OverviewReport['club'],
  showCancelled: boolean,
): { rows: [string, string][]; note: string } {
  const rows: [string, string][] = [
    ['Aguardando pagamento', `${integer(sales.pendingOrders)} - ${money(sales.pendingRevenue ?? 0)}`],
  ]
  if (showCancelled) {
    rows.push([
      'Cancelados',
      `${integer(sales.cancelledCustomers)} cliente(s), ${integer(sales.cancelledOrders)} tentativa(s) - ${money(sales.cancelledCartsValue)}`,
    ])
  }
  rows.push(
    ['Estornados no período (loja)', `${integer(sales.refundedOrders)} - ${money(sales.refundedRevenue ?? 0)}`],
    ['Estornados no período (clube)', `${integer(club.refundedPayments ?? 0)} - ${money(club.refunded ?? 0)}`],
  )
  return {
    rows,
    note: showCancelled
      ? 'Cancelado inclui PIX vencido e cartão recusado ou abandonado, e conta o maior carrinho de cada cliente: ' +
          `somando todas as tentativas daria ${money(sales.cancelledRevenue)}. Estorno de venda de período anterior ` +
          'é descontado da receita; o resto deste bloco nunca entrou nela.'
      : 'Estorno de venda de período anterior é descontado da receita; o resto deste bloco nunca entrou nela.',
  }
}

/** Growth vs the same window one period back. */
function growth(current: number, previous: number): { text: string; positive: boolean } | null {
  if (previous <= 0) return current > 0 ? { text: 'primeiro período com movimento', positive: true } : null
  const pct = ((current - previous) / previous) * 100
  const rounded = Math.round(pct * 10) / 10
  return {
    text: `${rounded >= 0 ? '+' : ''}${rounded.toLocaleString('pt-BR')}% vs período anterior`,
    positive: rounded >= 0,
  }
}

const PERIOD_LABEL: Record<OverviewPeriod, string> = {
  day: 'Relatório diário',
  month: 'Relatório mensal',
  year: 'Relatório anual',
  range: 'Relatório do período',
}

/** Most sales listed in the PDF; the spreadsheet carries the full list. */
export const PDF_LEDGER_LIMIT = 300

const COLUMN_GAP = 12

export interface TableColumn {
  label: string
  width: number
  align?: 'right'
}

/**
 * Where each column's text may go. Every column but the last keeps a gap on
 * its right, so a right-aligned value never touches the next column's text
 * ("R$ 79,90nunca", 11/12/2026).
 */
export function tableBoxes(columns: TableColumn[]): { x: number; width: number }[] {
  let x = MARGIN
  return columns.map((col, i) => {
    const full = CONTENT_WIDTH * col.width
    const box = { x, width: full - (i < columns.length - 1 ? COLUMN_GAP : 0) }
    x += full
    return box
  })
}

/** Greedy word wrap on measured width; a word longer than the line is cut. */
export function wrapText(text: string, measure: (t: string) => number, maxWidth: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word
    if (measure(next) <= maxWidth) {
      line = next
      continue
    }
    if (line) lines.push(line)
    let rest = word
    while (measure(rest) > maxWidth && rest.length > 1) {
      let cut = rest.length - 1
      while (cut > 1 && measure(rest.slice(0, cut)) > maxWidth) cut--
      lines.push(rest.slice(0, cut))
      rest = rest.slice(cut)
    }
    line = rest
  }
  if (line) lines.push(line)
  return lines
}

/** Cursor-based layout: every writer moves `y` down and asks for a page break. */
class Layout {
  private page: PDFPage
  private y = PAGE_HEIGHT - MARGIN
  readonly pages: PDFPage[] = []

  // Explicit fields, not constructor parameter properties: the project builds
  // with `erasableSyntaxOnly`.
  private doc: PDFDocument
  private font: PDFFont
  private bold: PDFFont

  constructor(doc: PDFDocument, font: PDFFont, bold: PDFFont) {
    this.doc = doc
    this.font = font
    this.bold = bold
    this.page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT])
    this.pages.push(this.page)
  }

  private ensure(space: number) {
    if (this.y - space >= MARGIN + 30) return
    this.page = this.doc.addPage([PAGE_WIDTH, PAGE_HEIGHT])
    this.pages.push(this.page)
    this.y = PAGE_HEIGHT - MARGIN
  }

  header(title: string, subtitle: string, generatedAt: string) {
    this.page.drawRectangle({ x: 0, y: PAGE_HEIGHT - 96, width: PAGE_WIDTH, height: 96, color: INK })
    this.page.drawRectangle({ x: 0, y: PAGE_HEIGHT - 100, width: PAGE_WIDTH, height: 4, color: YELLOW })
    this.page.drawText('GeekPop & Toys', {
      x: MARGIN,
      y: PAGE_HEIGHT - 44,
      size: 18,
      font: this.bold,
      color: PINK,
    })
    this.page.drawText(toPdfText(title), {
      x: MARGIN,
      y: PAGE_HEIGHT - 64,
      size: 12,
      font: this.bold,
      color: rgb(1, 1, 1),
    })
    this.page.drawText(toPdfText(subtitle), {
      x: MARGIN,
      y: PAGE_HEIGHT - 80,
      size: 9,
      font: this.font,
      color: rgb(0.75, 0.76, 0.8),
    })
    const stamp = toPdfText(`Emitido em ${generatedAt}`)
    this.page.drawText(stamp, {
      x: PAGE_WIDTH - MARGIN - this.font.widthOfTextAtSize(stamp, 8),
      y: PAGE_HEIGHT - 80,
      size: 8,
      font: this.font,
      color: rgb(0.6, 0.62, 0.66),
    })
    this.y = PAGE_HEIGHT - 130
  }

  section(title: string) {
    // Room for the title and its first rows: a heading alone at the foot of a page reads as a mistake.
    this.ensure(110)
    this.page.drawText(toPdfText(title.toUpperCase()), {
      x: MARGIN,
      y: this.y,
      size: 10,
      font: this.bold,
      color: PINK,
    })
    this.y -= 6
    this.page.drawLine({
      start: { x: MARGIN, y: this.y },
      end: { x: PAGE_WIDTH - MARGIN, y: this.y },
      thickness: 1,
      color: PINK,
    })
    this.y -= 16
  }

  /** Big number with an optional growth line — the one figure per section that matters. */
  highlight(label: string, value: string, delta: { text: string; positive: boolean } | null) {
    this.ensure(52)
    this.page.drawText(toPdfText(label), { x: MARGIN, y: this.y, size: 9, font: this.font, color: MUTED })
    this.y -= 22
    this.page.drawText(toPdfText(value), { x: MARGIN, y: this.y, size: 20, font: this.bold, color: INK })
    if (delta) {
      this.page.drawText(toPdfText(delta.text), {
        x: MARGIN + this.bold.widthOfTextAtSize(toPdfText(value), 20) + 10,
        y: this.y + 4,
        size: 9,
        font: this.font,
        color: delta.positive ? POSITIVE : NEGATIVE,
      })
    }
    this.y -= 20
  }

  /** Label on the left, value right-aligned, one hairline per row. */
  rows(rows: [string, string][]) {
    for (const [label, value] of rows) {
      this.ensure(20)
      const text = toPdfText(value)
      this.page.drawText(toPdfText(label), { x: MARGIN, y: this.y, size: 9.5, font: this.font, color: INK })
      this.page.drawText(text, {
        x: PAGE_WIDTH - MARGIN - this.bold.widthOfTextAtSize(text, 9.5),
        y: this.y,
        size: 9.5,
        font: this.bold,
        color: INK,
      })
      this.y -= 6
      this.page.drawLine({
        start: { x: MARGIN, y: this.y },
        end: { x: PAGE_WIDTH - MARGIN, y: this.y },
        thickness: 0.5,
        color: RULE,
      })
      this.y -= 12
    }
    this.y -= 4
  }

  /** Ranked table: position, name, units, revenue. */
  ranking(entries: { name: string; quantity: number; revenue: number }[]) {
    const unitsX = MARGIN + CONTENT_WIDTH * 0.62
    const revenueRight = PAGE_WIDTH - MARGIN

    this.ensure(24)
    this.page.drawText('PRODUTO', { x: MARGIN, y: this.y, size: 7.5, font: this.bold, color: MUTED })
    this.page.drawText('UNID.', { x: unitsX, y: this.y, size: 7.5, font: this.bold, color: MUTED })
    const head = 'RECEITA'
    this.page.drawText(head, {
      x: revenueRight - this.bold.widthOfTextAtSize(head, 7.5),
      y: this.y,
      size: 7.5,
      font: this.bold,
      color: MUTED,
    })
    this.y -= 14

    entries.forEach((entry, index) => {
      this.ensure(20)
      const safeName = toPdfText(entry.name) || '(nome não suportado no PDF)'
      const label = `${index + 1}. ${safeName}`
      // Truncate on width, not character count: proportional font.
      let shown = label
      const maxWidth = unitsX - MARGIN - 12
      while (shown.length > 4 && this.font.widthOfTextAtSize(shown, 9.5) > maxWidth) {
        shown = `${shown.slice(0, -2)}…`
      }
      this.page.drawText(shown, { x: MARGIN, y: this.y, size: 9.5, font: this.font, color: INK })
      this.page.drawText(integer(entry.quantity), {
        x: unitsX,
        y: this.y,
        size: 9.5,
        font: this.font,
        color: INK,
      })
      const revenue = money(entry.revenue)
      this.page.drawText(revenue, {
        x: revenueRight - this.bold.widthOfTextAtSize(revenue, 9.5),
        y: this.y,
        size: 9.5,
        font: this.bold,
        color: INK,
      })
      this.y -= 6
      this.page.drawLine({
        start: { x: MARGIN, y: this.y },
        end: { x: PAGE_WIDTH - MARGIN, y: this.y },
        thickness: 0.5,
        color: RULE,
      })
      this.y -= 12
    })
    this.y -= 4
  }

  /** Column table for the sales list; long text is cut on width, not length. */
  table(columns: TableColumn[], rows: string[][]) {
    const size = 8
    const boxes = tableBoxes(columns)
    const head = () => {
      columns.forEach((col, i) => {
        const { x, width } = boxes[i]
        const label = toPdfText(col.label.toUpperCase())
        const lx = col.align === 'right' ? x + width - this.bold.widthOfTextAtSize(label, 7) : x
        this.page.drawText(label, { x: lx, y: this.y, size: 7, font: this.bold, color: MUTED })
      })
      this.y -= 13
    }
    this.ensure(30)
    head()
    for (const row of rows) {
      const before = this.pages.length
      this.ensure(16)
      if (this.pages.length !== before) head()
      columns.forEach((col, i) => {
        const { x, width } = boxes[i]
        let text = toPdfText(row[i] ?? '')
        while (text.length > 2 && this.font.widthOfTextAtSize(text, size) > width) text = `${text.slice(0, -2)}…`
        const tx = col.align === 'right' ? x + width - this.font.widthOfTextAtSize(text, size) : x
        this.page.drawText(text, { x: tx, y: this.y, size, font: this.font, color: INK })
      })
      this.y -= 5
      this.page.drawLine({
        start: { x: MARGIN, y: this.y },
        end: { x: PAGE_WIDTH - MARGIN, y: this.y },
        thickness: 0.4,
        color: RULE,
      })
      this.y -= 10
    }
    this.y -= 6
  }

  /** Muted footnote, wrapped to the content width (long ones ran off the page). */
  note(text: string) {
    const size = 8.5
    const lines = wrapText(toPdfText(text), (t) => this.font.widthOfTextAtSize(t, size), CONTENT_WIDTH)
    this.ensure(12 * lines.length + 12)
    for (const line of lines) {
      this.page.drawText(line, { x: MARGIN, y: this.y, size, font: this.font, color: MUTED })
      this.y -= 12
    }
    this.y -= 8
  }

  /** Page numbers last, when the total is finally known. */
  finish() {
    this.pages.forEach((page, index) => {
      const label = `${COMPANY.legalName} - CNPJ ${COMPANY.cnpj}`
      page.drawText(label, { x: MARGIN, y: 28, size: 7.5, font: this.font, color: MUTED })
      const pageLabel = `${index + 1} / ${this.pages.length}`
      page.drawText(pageLabel, {
        x: PAGE_WIDTH - MARGIN - this.font.widthOfTextAtSize(pageLabel, 7.5),
        y: 28,
        size: 7.5,
        font: this.font,
        color: MUTED,
      })
    })
  }
}

export function reportFilename(report: OverviewReport): string {
  return `${reportBasename(report)}.pdf`
}

/**
 * Render the consolidated period report.
 *
 * Ordered the way a manager reads it: total first, then where it came from
 * (shop vs club), then what sold, then what the shelf looks like right now.
 */
export async function generateReportPDF(report: OverviewReport, view?: ReportView): Promise<Uint8Array> {
  const showCancelled = includesCancelled(view)
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const layout = new Layout(doc, font, bold)

  const { sales, club, tickets, products, margin, period } = report
  const { current: totalRevenue, previous: previousTotal } = revenueTotals(report)

  doc.setTitle(`${PERIOD_LABEL[period.type]} - GeekPop & Toys`)
  doc.setProducer('Clube GeekPop & Toys')

  layout.header(
    PERIOD_LABEL[period.type],
    formatRange(period.type, period.start, period.end),
    new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })
  )

  layout.section('Resumo')
  layout.highlight('Receita total (loja + ingressos + clube)', money(totalRevenue), growth(totalRevenue, previousTotal))
  layout.rows([
    ['Receita da loja (inclui frete)', money(sales.revenue)],
    ['Receita de ingressos', money(tickets.revenue)],
    ['Receita do clube', money(club.revenue)],
    ['Pedidos pagos', integer(sales.orders)],
    ['Ticket médio da loja', money(sales.averageTicket)],
    ['Ticket médio só de produtos', money(sales.averageProductTicket)],
    ['Novos membros', integer(club.newMembers)],
    ['Membros ativos (hoje)', integer(club.activeMembers)],
  ])
  const priorRefunds = sales.priorRefunds + club.priorRefunds
  if (priorRefunds > 0) {
    layout.note(
      `A receita já desconta ${money(priorRefunds)} de estornos feitos no período de vendas de períodos anteriores ` +
        `(${integer(sales.priorRefundsCount + club.priorRefundsCount)}). A venda continua no período em que foi paga.`
    )
  }

  layout.section('Loja')
  layout.rows([
    ['Subtotal dos produtos', money(sales.subtotal)],
    ['Descontos concedidos', money(sales.discount)],
    ['Frete cobrado', money(sales.shipping)],
    ['Envios pela transportadora', integer(sales.shippedOrders)],
    [
      'Custo das etiquetas',
      sales.labelsWithCost > 0
        ? `${money(sales.labelCost)} em ${integer(sales.labelsWithCost)} pedido(s) que cobraram ${money(sales.shippingWithLabel)}`
        : 'ainda não registrado',
    ],
    ['Crédito de loja usado', money(sales.storeCredit)],
    ['Pedidos varejo', `${integer(sales.retailOrders)} - ${money(sales.retailRevenue)}`],
    ['Pedidos atacado', `${integer(sales.wholesaleOrders)} - ${money(sales.wholesaleRevenue)}`],
    ['Pagos por PIX', `${integer(sales.pixOrders)} - ${money(sales.pixRevenue ?? 0)}`],
    ['Pagos por cartão', `${integer(sales.cardOrders)} - ${money(sales.cardRevenue ?? 0)}`],
  ])
  layout.note('Receita conta apenas pedidos pagos, em separação, enviados ou entregues.')

  layout.section('Não realizado')
  const unrealized = unrealizedPdfBlock(sales, club, showCancelled)
  layout.rows(unrealized.rows)
  layout.note(unrealized.note)

  const byMethod = report.byMethod ?? []
  if (byMethod.length > 0) {
    layout.section('Formas de pagamento (loja + ingressos + clube)')
    layout.rows(
      byMethod.map((m) => [PAYMENT_METHOD_LABEL[m.method] ?? m.method, `${integer(m.count)} - ${money(m.revenue)}`])
    )
    layout.note('Valores brutos, antes das taxas da operadora de pagamento.')
  }

  layout.section('Resultado')
  layout.highlight('Lucro bruto da loja', money(margin.grossProfit), null)
  layout.rows([
    ['Receita com custo conhecido', money(margin.revenueWithCost)],
    ['CMV (custo dos produtos vendidos)', money(margin.cogs)],
    ['Margem bruta', `${margin.marginPct.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`],
    ['Valor imobilizado em estoque', money(margin.inventoryValue)],
  ])
  if (margin.revenueWithCost <= 0) {
    layout.note(
      'Nenhuma venda do período tem custo cadastrado, então não há margem a calcular. ' +
        'Preencha o custo dos produtos para este bloco deixar de ficar vazio.'
    )
  } else if (margin.revenueWithoutCost > 0) {
    // The footnote exists so the figure is not mistaken for a complete total:
    // readers need to know how much revenue was excluded before trusting the margin.
    layout.note(
      `Calculado sobre ${margin.costCoveragePct.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}% da receita. ` +
        `${money(margin.revenueWithoutCost)} em vendas (${integer(margin.unitsWithoutCost)} unidades) ` +
        'ficaram de fora por não terem custo cadastrado.'
    )
  } else {
    layout.note('Todas as vendas do período têm custo cadastrado.')
  }
  if (margin.productsWithoutCost > 0) {
    layout.note(
      `${integer(margin.productsWithoutCost)} SKU(s) ativos ainda estão sem custo e ficam de fora ` +
        'do valor imobilizado.'
    )
  }

  layout.section('Ingressos')
  layout.rows([
    ['Reservas pagas', integer(tickets.reservations)],
    ['Receita de ingressos', money(tickets.revenue)],
  ])
  const byEvent = report.ticketsByEvent ?? []
  if (byEvent.length > 0) {
    layout.table(
      [
        { label: 'Evento', width: 0.4 },
        { label: 'Data', width: 0.12 },
        { label: 'Ingressos', width: 0.14, align: 'right' },
        { label: 'Portaria', width: 0.14, align: 'right' },
        { label: 'Receita', width: 0.2, align: 'right' },
      ],
      byEvent.map((ev) => [
        ev.title,
        ev.startsAt ? new Date(ev.startsAt).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '-',
        integer(ev.tickets),
        integer(ev.checkedIn),
        money(ev.revenue),
      ])
    )
    layout.note('Ingressos pagos no período, por evento; Portaria é quantos já foram usados na entrada.')
  }

  layout.section('Clube')
  layout.rows([
    ['Pagamentos confirmados', integer(club.payments)],
    ['Receita do clube', money(club.revenue)],
    ['Novos membros no período', integer(club.newMembers)],
    ['Cadastros no período', integer(club.signups)],
    [
      'Cadastros que pagaram',
      club.signups > 0
        ? `${integer(club.signupsPaid)} (${club.conversionPct.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}%)`
        : '-',
    ],
    ['Membros que expiraram no período', integer(club.expiredInPeriod)],
    ['Membros ativos agora', integer(club.activeMembers)],
  ])

  layout.section('Produtos mais vendidos')
  if (products.top.length === 0) {
    layout.note('Nenhum produto vendido neste período.')
  } else {
    layout.ranking(products.top)
    layout.note('Receita por produto já com o desconto do pedido (promoção, membro, cupom) abatido.')
    layout.rows([
      ['Unidades vendidas no período', integer(products.unitsSold)],
      ['Produtos distintos vendidos', integer(products.distinctProducts)],
    ])
  }

  const byCategory = report.byCategory ?? []
  if (byCategory.length > 0) {
    layout.section('Vendas por categoria')
    layout.ranking(byCategory)
  }

  layout.section('Estoque hoje')
  layout.rows([
    ['SKUs ativos', integer(products.activeSkus)],
    ['Esgotados', integer(products.outOfStock)],
    ['No estoque mínimo', integer(products.lowStock)],
  ])
  layout.note('Estoque é uma fotografia do momento da emissão, não um acumulado do período.')

  const stale = report.stale
  if (stale && stale.count > 0) {
    layout.section(`Produtos parados (${integer(stale.count)})`)
    layout.rows([
      ['Unidades em estoque', integer(stale.units)],
      ['Valor a preço de venda', money(stale.shelfValue)],
    ])
    layout.table(
      [
        { label: 'Produto', width: 0.5 },
        { label: 'Estoque', width: 0.15, align: 'right' },
        { label: 'Preço', width: 0.15, align: 'right' },
        { label: 'Última venda', width: 0.2 },
      ],
      stale.items.slice(0, 20).map((item) => [
        item.name,
        integer(item.stock),
        money(item.price),
        item.lastSoldAt
          ? new Date(item.lastSoldAt).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })
          : 'nunca',
      ])
    )
    layout.note(
      `Ativos, com estoque e sem venda há ${integer(stale.days)} dias ou mais, na data da emissão. ` +
        (stale.count > 20 ? 'A lista completa está na planilha Excel.' : '')
    )
  }

  // Only what entered the revenue: the list is the proof of the total above.
  const sold = (report.ledger?.entries ?? []).filter((entry) => entry.counted)
  if (sold.length > 0) {
    layout.section(`Vendas do período (${integer(sold.length)})`)
    const dateTime = (value: string) =>
      new Date(value).toLocaleString('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        day: '2-digit',
        month: '2-digit',
        year: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    layout.table(
      [
        { label: 'Data', width: 0.17 },
        { label: 'Origem', width: 0.1 },
        { label: 'Ref.', width: 0.13 },
        { label: 'Cliente', width: 0.3 },
        { label: 'Pagamento', width: 0.15 },
        { label: 'Valor', width: 0.15, align: 'right' },
      ],
      sold.slice(0, PDF_LEDGER_LIMIT).map((entry) => [
        dateTime(entry.at),
        LEDGER_KIND_LABEL[entry.kind] ?? entry.kind,
        entry.reference,
        entry.customer,
        PAYMENT_METHOD_LABEL[entry.method] ?? entry.method,
        money(entry.total),
      ])
    )
    if (sold.length > PDF_LEDGER_LIMIT || report.ledger?.truncated) {
      layout.note(`Lista cortada no PDF. A planilha Excel do mesmo período traz todas as vendas.`)
    }
    const status = new Set(sold.map((e) => LEDGER_STATUS_LABEL[e.status] ?? e.status))
    layout.note(`Situações incluídas: ${[...status].join(', ')}.`)
  }

  layout.finish()
  return doc.save()
}
