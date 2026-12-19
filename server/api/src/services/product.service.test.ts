import { describe, it, expect, vi, beforeEach } from 'vitest';

// env.ts calls process.exit(1) outside a configured container, and database.ts
// opens a pool at import time; both must be replaced before the service loads.
vi.mock('../config/env.js', () => ({
  env: { API_URL: 'https://api.test', NODE_ENV: 'test' },
}));

const query = vi.fn();
const clientQuery = vi.fn();
const release = vi.fn();
vi.mock('../config/database.js', () => ({
  query: (...args: unknown[]) => query(...args),
  getClient: async () => ({ query: clientQuery, release }),
}));

const {
  listProducts,
  addProductImages,
  deleteProductPermanently,
  addProductVideo,
  bulkSetProductCategories,
  bulkSetProductsActive,
  createCategory,
  updateCategory,
  buildProductShareHtml,
  buildStoreShareHtml,
  buildCategoryShareHtml,
  buildProductSitemapXml,
  listCategories,
  CATEGORY_LISTED_SQL,
  MAX_PRODUCT_IMAGES,
  MAX_PRODUCT_VIDEOS,
} = await import('./product.service.js');

function productRow(images: string[]) {
  return {
    id: 'p1',
    name: 'Camiseta BTS',
    slug: 'camiseta-bts',
    description: null,
    price: '79.90',
    compare_at_price: null,
    category_id: null,
    images,
    stock: 5,
    sku: null,
    active: true,
    featured: false,
    has_variants: false,
    variant_axes: [],
    videos: [],
    created_at: '2026-08-14',
    updated_at: '2026-08-14',
  };
}

function urls(n: number, prefix = 'nova'): string[] {
  return Array.from({ length: n }, (_, i) => `https://api.test/uploads/${prefix}-${i}.jpg`);
}

describe('addProductImages — teto da galeria do listing', () => {
  beforeEach(() => {
    query.mockReset();
  });

  it('appends everything when it fits under the cap', async () => {
    const novas = urls(3);
    query
      .mockResolvedValueOnce({ rows: [{ images: ['ja-existia.jpg'] }] })
      .mockResolvedValueOnce({ rows: [productRow(['ja-existia.jpg', ...novas])] });

    const result = await addProductImages('p1', novas);

    expect(result.accepted).toEqual(novas);
    expect(result.rejected).toEqual([]);
    expect(result.product.images).toHaveLength(4);
  });

  it('accepts only what fits and returns the excess for the caller to delete', async () => {
    const existentes = urls(MAX_PRODUCT_IMAGES - 2, 'velha');
    const novas = urls(5);
    query
      .mockResolvedValueOnce({ rows: [{ images: existentes }] })
      .mockResolvedValueOnce({ rows: [productRow([...existentes, ...novas.slice(0, 2)])] });

    const result = await addProductImages('p1', novas);

    expect(result.accepted).toEqual(novas.slice(0, 2));
    expect(result.rejected).toEqual(novas.slice(2));
    // The UPDATE writes only what fitted.
    const updateArgs = query.mock.calls[1];
    expect(JSON.parse(updateArgs[1][1] as string)).toEqual(novas.slice(0, 2));
  });

  it('refuses the upload when the gallery is already full, with no UPDATE', async () => {
    query.mockResolvedValueOnce({ rows: [{ images: urls(MAX_PRODUCT_IMAGES, 'velha') }] });

    await expect(addProductImages('p1', urls(1))).rejects.toMatchObject({
      statusCode: 400,
      code: 'IMAGE_LIMIT_REACHED',
    });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('404 when the product does not exist', async () => {
    query.mockResolvedValueOnce({ rows: [] });

    await expect(addProductImages('sumiu', urls(1))).rejects.toMatchObject({
      statusCode: 404,
      code: 'PRODUCT_NOT_FOUND',
    });
  });

  it('treats null or legacy images as an empty gallery', async () => {
    const novas = urls(2);
    query
      .mockResolvedValueOnce({ rows: [{ images: null }] })
      .mockResolvedValueOnce({ rows: [productRow(novas)] });

    const result = await addProductImages('p1', novas);

    expect(result.accepted).toEqual(novas);
    expect(result.rejected).toEqual([]);
  });
});

describe('addProductVideo', () => {
  beforeEach(() => {
    query.mockReset();
  });

  const video = { kind: 'file' as const, url: 'https://api.test/uploads/demo.mp4' };

  it('appends the video when there is room', async () => {
    query
      .mockResolvedValueOnce({ rows: [{ videos: [] }] })
      .mockResolvedValueOnce({ rows: [{ ...productRow([]), videos: [video] }] });

    const product = await addProductVideo('p1', video);

    expect(product.videos).toEqual([video]);
  });

  it('refuses above the cap, with no UPDATE', async () => {
    const cheio = Array.from({ length: MAX_PRODUCT_VIDEOS }, (_, i) => ({
      kind: 'youtube' as const,
      url: `https://youtu.be/abcdefghij${i}`,
    }));
    query.mockResolvedValueOnce({ rows: [{ videos: cheio }] });

    await expect(addProductVideo('p1', video)).rejects.toMatchObject({
      statusCode: 400,
      code: 'VIDEO_LIMIT_REACHED',
    });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('refuses the same video twice', async () => {
    query.mockResolvedValueOnce({ rows: [{ videos: [video] }] });

    await expect(addProductVideo('p1', video)).rejects.toMatchObject({
      statusCode: 400,
      code: 'VIDEO_DUPLICATE',
    });
  });

  it('404 when the product does not exist', async () => {
    query.mockResolvedValueOnce({ rows: [] });

    await expect(addProductVideo('sumiu', video)).rejects.toMatchObject({
      statusCode: 404,
      code: 'PRODUCT_NOT_FOUND',
    });
  });

  it('descarta entrada JSONB fora do formato conhecido', async () => {
    query
      .mockResolvedValueOnce({ rows: [{ videos: ['lixo', { semUrl: true }, null] }] })
      .mockResolvedValueOnce({ rows: [{ ...productRow([]), videos: [video] }] });

    const product = await addProductVideo('p1', video);

    expect(product.videos).toEqual([video]);
  });
});

/**
 * Moving a shelf of products between categories used to be one product at a
 * time. What these tests hold: the batch is all-or-nothing, `add`/`remove`
 * respect the categories a product already had, and an id nobody recognises
 * fails loudly instead of reporting a move that did not happen.
 */
describe('bulkSetProductsActive', () => {
  beforeEach(() => query.mockReset());

  it('deactivates in one UPDATE, counting only the rows that changed', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: 'p1' }] });

    const result = await bulkSetProductsActive(['p1', 'p2', 'p1'], false);

    expect(result).toEqual({ updated: 1, noPrice: 0, ids: ['p1'] });
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('UPDATE products p SET active = $2::boolean');
    expect(sql).toContain('p.active IS DISTINCT FROM $2::boolean');
    // Soft delete only: nothing leaves the table.
    expect(sql).not.toMatch(/DELETE/i);
    expect(params).toEqual([['p1', 'p2'], false]);
  });

  it('activates only sellable products and reports the ones left off for price', async () => {
    query
      .mockResolvedValueOnce({ rows: [{ id: 'p1' }, { id: 'p2' }] })
      .mockResolvedValueOnce({ rows: [{ n: 1 }] });

    const result = await bulkSetProductsActive(['p1', 'p2', 'p3'], true);

    expect(result).toEqual({ updated: 2, noPrice: 1, ids: ['p1', 'p2'] });
    const [update, count] = query.mock.calls.map((c) => String(c[0]));
    expect(update).toContain('NOT $2::boolean OR (CASE WHEN');
    // Only an active variant sells: the shelf ignores inactive ones.
    expect(update).toContain('v.active = TRUE AND v.price > 0');
    expect(update).toContain('ELSE p.price > 0 END');
    expect(count).toContain('p.active IS NOT TRUE AND NOT (CASE WHEN');
  });

  it('does not touch the database for an empty selection', async () => {
    expect(await bulkSetProductsActive([], true)).toEqual({ updated: 0, noPrice: 0, ids: [] });
    expect(query).not.toHaveBeenCalled();
  });
});

describe('bulkSetProductCategories', () => {
  beforeEach(() => {
    query.mockReset();
    clientQuery.mockReset();
    release.mockReset();
  });

  it('replaces the categories of every product in one transaction', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: 'c-kpop' }] }); // known categories
    clientQuery
      .mockResolvedValueOnce({ rows: [] })                                  // BEGIN
      .mockResolvedValueOnce({ rows: [{ id: 'p1' }, { id: 'p2' }] })        // products
      .mockResolvedValue({ rows: [] });

    const result = await bulkSetProductCategories(['p1', 'p2'], ['c-kpop'], 'replace');

    expect(result).toEqual({ updated: 2 });
    const statements = clientQuery.mock.calls.map((c) => String(c[0]));
    expect(statements[0]).toBe('BEGIN');
    expect(statements).toContain('COMMIT');
    // One DELETE + one INSERT per product: old categories actually leave.
    expect(statements.filter((sql) => sql.includes('DELETE FROM product_categories'))).toHaveLength(2);
  });

  it('keeps the categories a product already had when adding one', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: 'c-kpop' }] });
    clientQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 'p1' }] })
      .mockResolvedValueOnce({ rows: [{ category_id: 'c-musica' }] }) // atuais
      .mockResolvedValue({ rows: [] });

    await bulkSetProductCategories(['p1'], ['c-kpop'], 'add');

    const insert = clientQuery.mock.calls.find((c) =>
      String(c[0]).includes('INSERT INTO product_categories')
    );
    expect(insert?.[1]).toEqual(['p1', 'c-musica', 0]);
    const second = clientQuery.mock.calls.filter((c) =>
      String(c[0]).includes('INSERT INTO product_categories')
    )[1];
    expect(second?.[1]).toEqual(['p1', 'c-kpop', 1]);
  });

  it('rolls the whole batch back when one product fails', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: 'c-kpop' }] });
    clientQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 'p1' }, { id: 'p2' }] })
      .mockRejectedValueOnce(new Error('deadlock'))
      .mockResolvedValue({ rows: [] });

    await expect(bulkSetProductCategories(['p1', 'p2'], ['c-kpop'], 'replace')).rejects.toThrow(
      'deadlock'
    );
    expect(clientQuery.mock.calls.map((c) => String(c[0]))).toContain('ROLLBACK');
    expect(release).toHaveBeenCalled();
  });

  it('refuses a category that does not exist instead of silently skipping it', async () => {
    query.mockResolvedValueOnce({ rows: [] });

    await expect(bulkSetProductCategories(['p1'], ['c-fantasma'], 'replace')).rejects.toThrow(
      /não encontrada/i
    );
    expect(clientQuery).not.toHaveBeenCalled();
  });

  it('does nothing when the selection is empty', async () => {
    await expect(bulkSetProductCategories([], ['c-kpop'], 'replace')).resolves.toEqual({
      updated: 0,
    });
    expect(query).not.toHaveBeenCalled();
  });
});

describe('listCategories — listed flag (no link to an empty, noindex category page)', () => {
  beforeEach(() => query.mockReset());

  const row = (slug: string, listed?: boolean) => ({
    id: slug, name: slug, slug, description: null, active: true, sort_order: 0,
    parent_id: null, created_at: '', updated_at: '', ...(listed === undefined ? {} : { listed }),
  });

  it('public list carries listed from the same predicate as the sitemap', async () => {
    query.mockResolvedValueOnce({ rows: [row('k-pop', true), row('anime', false)] });
    const cats = await listCategories(false);
    expect(query.mock.calls[0][0]).toContain(CATEGORY_LISTED_SQL);
    expect(cats.map((c) => [c.slug, c.listed])).toEqual([['k-pop', true], ['anime', false]]);

    // The sitemap keeps a category only through the same joins and filters.
    query.mockReset();
    query.mockResolvedValue({ rows: [] });
    await buildProductSitemapXml('https://shop.test');
    const sitemapSql = String(query.mock.calls[1][0]).replace(/\s+/g, ' ');
    for (const part of [
      'JOIN categories cf ON cf.id = c.id OR cf.parent_id = c.id',
      'JOIN product_categories pc ON pc.category_id = cf.id',
      'p.active = TRUE',
      "p.name NOT ILIKE 'checkup%'",
      "p.slug NOT ILIKE 'checkup%'",
    ]) {
      expect(sitemapSql).toContain(part);
      expect(CATEGORY_LISTED_SQL.replace(/\s+/g, ' ')).toContain(part.replace('JOIN categories cf ON cf.id = c.id OR cf.parent_id = c.id', 'cf.id = c.id OR cf.parent_id = c.id'));
    }
  });

  it('admin list (includeInactive) has no listed field', async () => {
    query.mockResolvedValueOnce({ rows: [row('anime')] });
    const [cat] = await listCategories(true);
    expect(cat).not.toHaveProperty('listed');
  });
});

describe('category parent (subcategories)', () => {
  beforeEach(() => {
    query.mockReset();
    clientQuery.mockReset();
  });

  it('refuses a parent that is itself a subcategory — the shop draws one level', async () => {
    // resolveParent looks the parent up and finds it already has a parent.
    query.mockResolvedValueOnce({ rows: [{ id: 'c-bts', parent_id: 'c-photocards' }], rowCount: 1 });

    await expect(createCategory({ name: 'BTS Proof', parentId: 'c-bts' })).rejects.toThrow(
      /um nível/i
    );
  });

  it('refuses a parent that does not exist', async () => {
    query.mockResolvedValueOnce({ rows: [], rowCount: 0 });

    await expect(createCategory({ name: 'Nova', parentId: 'c-fantasma' })).rejects.toThrow(
      /não encontrada/i
    );
  });

  it('refuses a category becoming its own subcategory', async () => {
    await expect(updateCategory('c-1', { parentId: 'c-1' })).rejects.toThrow(/dela mesma/i);
    expect(query).not.toHaveBeenCalled();
  });

  it('refuses demoting a category that still has children', async () => {
    query
      .mockResolvedValueOnce({ rows: [{ id: 'c-top', parent_id: null }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ '?column?': 1 }], rowCount: 1 });

    await expect(updateCategory('c-photocards', { parentId: 'c-top' })).rejects.toThrow(
      /subcategorias/i
    );
  });

  it('accepts a top-level parent and writes parent_id', async () => {
    query
      .mockResolvedValueOnce({ rows: [{ id: 'c-photocards', parent_id: null }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'c-bts',
            name: 'BTS',
            slug: 'bts',
            description: null,
            icon: null,
            active: true,
            sort_order: 0,
            parent_id: 'c-photocards',
            created_at: '',
            updated_at: '',
          },
        ],
        rowCount: 1,
      });

    const saved = await updateCategory('c-bts', { parentId: 'c-photocards' });
    expect(saved.parentId).toBe('c-photocards');
    const update = query.mock.calls.map((c) => String(c[0])).find((q) => q.includes('UPDATE categories'));
    expect(update).toContain('parent_id');
  });
});

describe('listProducts — o que a vitrine esconde e o que o painel precisa ver', () => {
  beforeEach(() => {
    query.mockReset();
    // [linhas, contagem] — a service dispara as duas em paralelo.
    query.mockResolvedValue({ rows: [{ total: 0 }], rowCount: 1 });
  });

  /** SQL da primeira chamada: a que traz as linhas. */
  async function whereOf(opts: Parameters<typeof listProducts>[0]) {
    await listProducts(opts);
    return String(query.mock.calls[0][0]);
  }

  it('a vitrine só mostra ativo, e nunca as linhas de QA', async () => {
    const sql = await whereOf({});
    expect(sql).toContain('p.active = TRUE');
    expect(sql).toContain("p.name NOT ILIKE 'checkup%'");
  });

  // O painel precisa do rascunho: um produto salvo com "Ativo" desmarcado sumia
  // da tela que acabou de criá-lo.
  it('o painel enxerga inativo', async () => {
    const sql = await whereOf({ includeInactive: true });
    expect(sql).not.toContain('p.active = TRUE');
  });

  // As duas decisões dividiam a mesma flag: pedir inativo arrastava junto todo
  // produto de checkup, que todo o resto do backend trata como lixo.
  it('mas continua sem as linhas de QA', async () => {
    const sql = await whereOf({ includeInactive: true });
    expect(sql).toContain("p.name NOT ILIKE 'checkup%'");
    expect(sql).toContain("p.slug NOT ILIKE 'checkup%'");
  });

  it('só quem pede explicitamente recebe as linhas de QA', async () => {
    const sql = await whereOf({ includeInactive: true, includeSeed: true });
    expect(sql).not.toContain("checkup%");
  });

  it('com includeInactive, status inactive fica só nos desativados', async () => {
    const sql = await whereOf({ includeInactive: true, status: 'inactive' });
    expect(sql).toContain('p.active = FALSE');
    expect(sql).not.toContain('p.active = TRUE');
  });

  it('com includeInactive, status active fica só nos ativos', async () => {
    const sql = await whereOf({ includeInactive: true, status: 'active' });
    expect(sql).toContain('p.active = TRUE');
    expect(sql).not.toContain('p.active = FALSE');
  });

  it('status na vitrine não solta inativo, e um valor estranho no painel não filtra', async () => {
    const shop = await whereOf({ status: 'inactive' });
    expect(shop).toContain('p.active = TRUE');
    expect(shop).not.toContain('p.active = FALSE');

    query.mockClear();
    const weird = await whereOf({ includeInactive: true, status: 'nope' as 'active' });
    expect(weird).not.toContain('p.active = TRUE');
    expect(weird).not.toContain('p.active = FALSE');
  });
});

describe('link previews — what WhatsApp shows for a shared link', () => {
  const SHOP = 'https://shop.geekpoptoys.com.br';

  /** Answers each query by the table it reads. */
  function routeSql(product: Record<string, unknown> | null, categoryProducts: unknown[] = []) {
    query.mockReset();
    query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM categories') && !sql.includes('FROM products'))
        return {
          rows: [
            { id: 'c1', name: 'Photocards', slug: 'photocards', description: null, active: true, sort_order: 0 },
          ],
        };
      if (sql.includes('COUNT(*)')) return { rows: [{ total: categoryProducts.length }] };
      if (sql.includes('WHERE p.slug = $1')) return { rows: product ? [product] : [] };
      return { rows: categoryProducts };
    });
  }

  function metaOf(html: string, property: string): string | undefined {
    return html.match(new RegExp(`<meta (?:property|name)="${property}" content="([^"]*)"`))?.[1];
  }

  it('a product leads with its own photo and the price', async () => {
    routeSql({
      ...productRow(['https://api.test/uploads/products/p1/foto.jpg']),
      description: 'Camiseta oficial.\n\n- 100% algodão\n- Tamanho único',
    });
    const html = (await buildProductShareHtml('camiseta-bts', SHOP))!;

    expect(metaOf(html, 'og:image')).toBe('https://api.test/uploads/products/p1/foto.jpg');
    expect(metaOf(html, 'og:url')).toBe(`${SHOP}/produto/camiseta-bts`);
    expect(metaOf(html, 'og:type')).toBe('product');
    expect(metaOf(html, 'og:description')).toMatch(/^R\$\s?79,90 · Camiseta oficial\. - 100% algodão/);
    expect(metaOf(html, 'product:price:amount')).toBe('79.90');
    expect(metaOf(html, 'product:availability')).toBe('in stock');
  });

  it('a relative photo becomes absolute, and sold out is said up front', async () => {
    routeSql({ ...productRow(['/uploads/products/p1/foto.jpg']), stock: 0 });
    const html = (await buildProductShareHtml('camiseta-bts', SHOP))!;
    expect(metaOf(html, 'og:image')).toBe(`${SHOP}/uploads/products/p1/foto.jpg`);
    expect(metaOf(html, 'og:description')).toContain('· Esgotado ·');
    expect(metaOf(html, 'product:availability')).toBe('out of stock');
  });

  it('an unknown product returns null so the route can fall back to the store', async () => {
    routeSql(null);
    expect(await buildProductShareHtml('sumiu', SHOP)).toBeNull();
  });

  it('the store card has the 1200x630 image with its size declared', () => {
    const html = buildStoreShareHtml(`${SHOP}/`);
    expect(metaOf(html, 'og:image')).toBe(`${SHOP}/og-image.png`);
    expect(metaOf(html, 'og:image:width')).toBe('1200');
    expect(metaOf(html, 'og:url')).toBe(`${SHOP}/`);
  });

  it('a category previews with the photo of its first product', async () => {
    routeSql(null, [productRow([]), productRow(['https://api.test/uploads/pc.jpg'])]);
    const html = (await buildCategoryShareHtml('photocards', SHOP))!;
    expect(metaOf(html, 'og:title')).toBe('Photocards | Loja GeekPop &amp; Toys');
    expect(metaOf(html, 'og:image')).toBe('https://api.test/uploads/pc.jpg');
    expect(metaOf(html, 'og:description')).toMatch(/^2 produtos · /);
    expect(metaOf(html, 'og:url')).toBe(`${SHOP}/categoria/photocards`);
  });

  it('an unknown category returns null', async () => {
    routeSql(null);
    expect(await buildCategoryShareHtml('nao-existe', SHOP)).toBeNull();
  });
});

// 08/12/2026: "Desativar" kept an accidental duplicate in the panel list. The
// real delete is only for an inactive product that was never sold and has no
// customer content; every refusal says why, and nothing is deleted.
describe('deleteProductPermanently', () => {
  type Scenario = { found: boolean; active: boolean; sold: boolean; content: boolean };

  function script(s: Scenario) {
    clientQuery.mockReset();
    clientQuery.mockImplementation(async (sql: string) => {
      if (/FOR UPDATE/.test(sql)) return { rows: s.found ? [{ active: s.active }] : [] };
      if (/FROM order_items/.test(sql)) return { rows: s.sold ? [{ '?column?': 1 }] : [] };
      if (/FROM product_reviews/.test(sql)) return { rows: s.content ? [{ '?column?': 1 }] : [] };
      return { rows: [] };
    });
  }

  function deleted(): boolean {
    return clientQuery.mock.calls.some(([sql]) => /DELETE FROM products/.test(sql as string));
  }

  // Every combination of the four facts: only one of the 16 may delete.
  const cases: Scenario[] = [];
  for (const found of [true, false])
    for (const active of [true, false])
      for (const sold of [true, false])
        for (const content of [true, false]) cases.push({ found, active, sold, content });

  it.each(cases)('found=$found active=$active sold=$sold content=$content', async (s) => {
    script(s);
    const run = deleteProductPermanently('p1');
    if (!s.found) {
      await expect(run).rejects.toMatchObject({ statusCode: 404, code: 'PRODUCT_NOT_FOUND' });
    } else if (s.active) {
      await expect(run).rejects.toMatchObject({ statusCode: 409, code: 'PRODUCT_ACTIVE' });
    } else if (s.sold) {
      await expect(run).rejects.toMatchObject({ statusCode: 409, code: 'PRODUCT_HAS_ORDERS' });
    } else if (s.content) {
      await expect(run).rejects.toMatchObject({ statusCode: 409, code: 'PRODUCT_HAS_CUSTOMER_CONTENT' });
    } else {
      await expect(run).resolves.toBeUndefined();
    }
    const shouldDelete = s.found && !s.active && !s.sold && !s.content;
    expect(deleted()).toBe(shouldDelete);
    const sqls = clientQuery.mock.calls.map(([sql]) => sql as string);
    expect(sqls).toContain(shouldDelete ? 'COMMIT' : 'ROLLBACK');
    expect(release).toHaveBeenCalled();
  });

  it('checks sales through the variants too', async () => {
    script({ found: true, active: false, sold: false, content: false });
    await deleteProductPermanently('p1');
    const soldSql = clientQuery.mock.calls.map(([sql]) => sql as string).find((q) => /order_items/.test(q));
    expect(soldSql).toMatch(/variant_id IN \(SELECT id FROM product_variants WHERE product_id = \$1\)/);
  });
});
