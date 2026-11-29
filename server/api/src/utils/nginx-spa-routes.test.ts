import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

// nginx answers 404 for any path that is neither a file nor a route of the
// SPA (maps $club_spa_route / $shop_spa_route in nginx.conf). Family check:
// every <Route path> of src/App.tsx, per host, must pass the map, or a new
// route would ship as a 404.
const root = process.cwd();
const read = (p: string) => readFileSync(resolve(root, p), 'utf-8');
const nginxConf = read('server/nginx/nginx.conf');
const appTsx = read('src/App.tsx');

/** Entries of `map $uri $<name>` as matchers: exact strings and ~regexes. */
function mapMatcher(name: string): (uri: string) => boolean {
  const block = nginxConf.match(new RegExp(`map \\$uri \\$${name} \\{([\\s\\S]*?)\\n\\s*\\}`));
  expect(block, name).toBeTruthy();
  const entries = [...block![1].matchAll(/^\s*"([^"]+)"\s+1;/gm)].map((m) => m[1]);
  expect(entries.length, name).toBeGreaterThan(1);
  const tests = entries.map((e) =>
    e.startsWith('~') ? (u: string) => new RegExp(e.slice(1)).test(u) : (u: string) => u === e
  );
  return (uri) => tests.some((t) => t(uri));
}

/** <Route path> inside `function <fn>() { … }` of App.tsx, comments removed. */
function routesOf(fn: string): string[] {
  const start = appTsx.indexOf(`function ${fn}()`);
  expect(start, fn).toBeGreaterThan(-1);
  const body = appTsx.slice(start, appTsx.indexOf('\n}\n', start));
  return [...body.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').matchAll(/<Route\b[^>]*?\bpath="([^"]+)"/g)]
    .map((m) => m[1])
    .filter((p) => p !== '*');
}

const sample = (path: string) => path.replace(/:[a-zA-Z]+/g, 'x-1');
const withSlash = (p: string) => (p === '/' ? [p] : [p, `${p}/`]);

const club = mapMatcher('club_spa_route');
const shopMap = mapMatcher('shop_spa_route');
// shop.* locations of their own in default.conf: = /, /categoria/<slug>,
// /produto/<slug>, /atacado/produto/<slug>, = /evento (deeper paths: 404).
const shop = (u: string) =>
  shopMap(u) || u === '/' || /^\/(categoria|produto|atacado\/produto)\/[^/]+\/?$/.test(u) || u === '/evento';

describe('SPA routes vs nginx 404 (family: every route of App.tsx)', () => {
  const memberRoutes = routesOf('MemberRoutes');
  const shopRoutes = routesOf('ShopRoutes');

  it('reads the route lists', () => {
    expect(memberRoutes.length).toBeGreaterThanOrEqual(15);
    expect(shopRoutes.length).toBeGreaterThanOrEqual(20);
  });

  it('club.*: every member route passes $club_spa_route', () => {
    const missing = memberRoutes.flatMap((p) => withSlash(sample(p))).filter((u) => !club(u));
    expect(missing).toEqual([]);
  });

  it('shop.*: every shop route passes $shop_spa_route or its own location', () => {
    const missing = shopRoutes.flatMap((p) => withSlash(sample(p))).filter((u) => !shop(u));
    expect(missing).toEqual([]);
  });

  it('links the API sends (e-mails, returns) are routes', () => {
    for (const u of ['/membro', '/recuperar-senha', '/verificar-email', '/assinar', '/verificar/abc', '/login']) {
      expect(club(u), u).toBe(true);
    }
    for (const u of ['/pedido/1', '/minhas-compras', '/minhas-compras/1', '/ingressos/R-1', '/evento', '/produto/x']) {
      expect(shop(u), u).toBe(true);
    }
  });

  it('unknown paths are not routes (they answer 404)', () => {
    for (const u of ['/nao-existe', '/carrinho/x', '/a/b', '/membro/x', '/verificar', '/pagamento/outro', '/wp-login.php', '/produto/a/b', '/categoria/']) {
      expect(club(u), `club ${u}`).toBe(false);
      expect(shop(u), `shop ${u}`).toBe(false);
    }
  });

  // Catalogue pages exist only while the API has the slug: a gone product
  // must answer 404, not a 200 «não encontrado» (GSC, 26/11/2026).
  it('shop catalogue routes with a slug go through the existence check', () => {
    const conf = read('server/nginx/conf.d/default.conf');
    const gated: Record<string, string> = {
      '/categoria/:slug': '/products/categories/$seo_raw_slug/exists',
      '/produto/:slug': '/products/$seo_raw_slug/exists',
      '/atacado/produto/:slug': '/products/$seo_raw_slug/exists?channel=wholesale',
    };
    for (const [route, check] of Object.entries(gated)) {
      expect(routesOf('ShopRoutes'), route).toContain(route);
      const prefix = route.replace('/:slug', '').replace(/\//g, '\\/');
      const block = conf.match(new RegExp(`location ~ \\^${prefix}\\/\\(\\?<seo_slug>\\[\\^/\\]\\+\\)\\/\\?\\$ \\{([\\s\\S]*?)\\n    \\}`));
      expect(block, route).toBeTruthy();
      expect(block![1]).toContain(`set $seo_exists ${check};`);
      expect(block![1]).toContain('auth_request /__seo_exists;');
      expect(block![1]).toContain('error_page 403 =404 /shop.html;');
    }
    // Only a clean 404 from the API hides the page; anything else serves it.
    const gate = conf.match(/location = \/__seo_exists \{([\s\S]*?)\n {4}\}/)![1];
    expect(gate).toContain('error_page 404 = @seo_gone;');
    expect(gate).toMatch(/error_page( \d{3})* 500 502 503 504 = @seo_unknown;/);
    expect(conf).toMatch(/location @seo_gone \{\s*return 403;/);
    expect(conf).toMatch(/location @seo_unknown \{\s*return 204;/);
  });

  // The slug goes to the API still percent-encoded: the decoded one (space,
  // «%») made a bad URL, the API said 400 and the gate failed open (qa 27/11).
  it('the existence check gets the raw slug of every gated route (family: encodings)', () => {
    const block = nginxConf.match(/map \$request_uri \$seo_raw_slug \{([\s\S]*?)\n\s*\}/);
    expect(block).toBeTruthy();
    const entry = block![1].match(/"~([^"]+)"\s+\$seo_raw;/);
    expect(entry).toBeTruthy();
    const re = new RegExp(entry![1].replace('(?<seo_raw>', '(?<s>'));
    const slugs = ['lamen-coreano-aespa', 'nao-existe-xyz%20x', 'nao-existe-%C3%A1', 'nao%25existe', 'a%2Fb'];
    for (const prefix of ['/produto/', '/categoria/', '/atacado/produto/']) {
      for (const slug of slugs) {
        for (const tail of ['', '/', '?page=2', '/?v=2#x']) {
          expect(`${prefix}${slug}${tail}`.match(re)?.groups?.s, `${prefix}${slug}${tail}`).toBe(slug);
        }
      }
    }
    for (const u of ['/', '/carrinho', '/evento', '/produtos/x', '/pedido/x']) {
      expect(re.test(u), u).toBe(false);
    }
  });

  it('both server blocks answer 404 with their shell and fall to the map', () => {
    const conf = read('server/nginx/conf.d/default.conf');
    expect(conf).toMatch(/error_page 404 \/index\.html;[\s\S]*?location @club_spa \{\s*if \(\$club_spa_route = 0\)/);
    expect(conf).toMatch(/error_page 404 \/shop\.html;[\s\S]*?location @shop_spa \{\s*if \(\$shop_spa_route = 0\)/);
  });
});

// Every internal link a host's pages can render (<Link to>, href, navigate())
// must hit a route of that host's router AND its nginx map, or the visitor
// gets the 404 page (the shop linked /termos before it had the route).
const listTsx = (dir: string): string[] =>
  readdirSync(resolve(root, dir), { recursive: true, encoding: 'utf-8' })
    .filter((f) => f.endsWith('.tsx') && !f.includes('.test.'))
    .map((f) => `${dir}/${f}`);

const LINK_RE = /(?:\bto=\{?|\bhref=\{?|navigate\(\s*)(["'`])(\/[^"'`]*)\1/g;

/** Internal paths a file links to; `${…}` becomes a sample segment. */
function linksIn(file: string): string[] {
  return [...read(file).matchAll(LINK_RE)]
    .map((m) => m[2].replace(/\$\{[^}]*\}/g, 'x-1').split(/[?#]/)[0])
    .filter((p) => !p.startsWith('//') && !/\.[a-z0-9]+$/i.test(p));
}

/** Path matches a <Route path> (with :params) of the router. */
// Routes are caseSensitive (App.tsx): /Termos is not /termos, as in nginx.
const routerHas = (routes: string[], p: string) =>
  routes.some((r) => new RegExp(`^${r.replace(/:[a-zA-Z]+/g, '[^/]+')}/?$`).test(p));

describe('internal links resolve on their host (family: every page and component)', () => {
  const memberRoutes = routesOf('MemberRoutes');
  const shopRoutes = routesOf('ShopRoutes');
  const adminOnly = /components\/admin\/|pages\/(Admin|PDV)/;
  const shopFiles = [...listTsx('src/pages/shop'), ...listTsx('src/components/store')];
  const clubFiles = listTsx('src/pages').filter((f) => !f.startsWith('src/pages/shop/') && !adminOnly.test(f))
    .concat(listTsx('src/components/member'), listTsx('src/components/registration'));
  const shared = listTsx('src/components').filter(
    (f) => !/components\/(store|member|registration|admin)\//.test(f)
  );

  const broken = (files: string[], routes: string[], nginx: (u: string) => boolean) =>
    files.flatMap((f) => linksIn(f).filter((p) => !routerHas(routes, p) || !nginx(p)).map((p) => `${f}: ${p}`));

  it('finds the links (the scan is not empty)', () => {
    expect(shopFiles.flatMap(linksIn).length).toBeGreaterThan(30);
    expect(clubFiles.flatMap(linksIn).length).toBeGreaterThan(10);
    expect(linksIn('src/components/CookieConsent.tsx')).toContain('/privacidade');
  });

  it('shop.*: every link of the shop pages and components', () => {
    expect(broken(shopFiles, shopRoutes, shop)).toEqual([]);
  });

  it('club.*: every link of the club pages and components', () => {
    expect(broken(clubFiles, memberRoutes, club)).toEqual([]);
  });

  it('shared components resolve on both hosts', () => {
    expect([...broken(shared, shopRoutes, shop), ...broken(shared, memberRoutes, club)]).toEqual([]);
  });
});

describe('router is case-sensitive like nginx (family: every route of App.tsx)', () => {
  it('every <Route> with a path carries caseSensitive', () => {
    const routes = [...appTsx.matchAll(/<Route\b([^>]*?)\bpath="([^"]+)"/g)].filter((m) => m[2] !== '*');
    expect(routes.length).toBeGreaterThan(40);
    expect(routes.filter((m) => !/\bcaseSensitive\b/.test(m[1])).map((m) => m[2])).toEqual([]);
  });
});

// Soft 404 report (GSC, 28/11/2026): odd URLs (accents, %, spaces, emoji,
// quotes, "..", "//") must 404 too. nginx tests the decoded $uri with slashes
// merged; a raw "//" is 404'd first ($dup_slash_404), since the SPA reads the
// raw pathname (qa 28/11: //carrinho was a 200). Family: on every mutation of
// every route, nginx and the router agree — only a real route answers 200.
const dupSlashEntry = nginxConf.match(/map \$request_uri \$dup_slash_404 \{[\s\S]*?"~([^"]+)"\s+1;/);
const dupSlash = (raw: string) => new RegExp(dupSlashEntry![1]).test(raw);
/** What nginx serves (200) for a raw path: no "//", then the map on the merged $uri. */
const served = (map: (u: string) => boolean) => (raw: string) =>
  !dupSlash(raw) && map(raw.replace(/\/{2,}/g, '/'));

describe('odd paths answer 404 unless they are a route (family: route × mutation)', () => {
  const hosts = [
    { name: 'club', routes: routesOf('MemberRoutes'), nginx: served(club) },
    { name: 'shop', routes: [...routesOf('ShopRoutes'), '/'], nginx: served(shop) },
  ];

  it('both server blocks 404 a raw "//" with their shell as body', () => {
    expect(dupSlashEntry).toBeTruthy();
    for (const u of ['//carrinho', '/atacado//carrinho', '///assinar', '//pedido/abc?x=1']) expect(dupSlash(u), u).toBe(true);
    for (const u of ['/carrinho', '/carrinho?next=a//b', '/', '/produto/x/']) expect(dupSlash(u), u).toBe(false);
    const conf = read('server/nginx/conf.d/default.conf');
    for (const shell of ['index.html', 'shop.html']) {
      expect(conf).toMatch(
        new RegExp(
          `if \\(\\$dup_slash_404\\) \\{\\s*rewrite \\^ /__dup_slash last;[\\s\\S]*?location @dup_slash_shell \\{\\s*rewrite \\^ /${shell.replace('.', '\\.')} break;`
        )
      );
    }
  });

  const bits = ['é', 'ção', ' ', '%', '"', "'", '😀', '​', ';', '..', '.', '~', 'x', 'X'];
  const mutate = (p: string): string[] => {
    const base = p === '/' ? '' : p;
    return [
      ...bits.flatMap((b) => [`${base}${b}`, `${base}/${b}`, `${base}/${b}/`, `/${b}${base}`]),
      `${base}/x/y`,
      base.toUpperCase() || '/X',
      base.replace(/^\/./, (c) => c.toUpperCase()) || '/Y',
      `${base}/index.html`,
      `/${base}`,
      `${base}//x`,
      `${base}//`,
      `/${base.replace(/\//g, '//')}`,
    ];
  };

  for (const { name, routes, nginx } of hosts) {
    it(`${name}.*: nginx map and router agree on every mutated route`, () => {
      const samples = routes.map(sample);
      expect(samples.length).toBeGreaterThan(10);
      // No route has "//" (its pattern's trailing "/?" would take "//" for "/").
      expect(routes.filter((r) => r.includes('//'))).toEqual([]);
      const isRoute = (u: string) => !u.includes('//') && routerHas(routes, u);
      const wrong = samples
        .flatMap(mutate)
        .filter((u) => nginx(u) !== isRoute(u))
        .map((u) => `${u} nginx=${nginx(u)}`);
      expect(wrong).toEqual([]);
    });

    it(`${name}.*: odd paths from the GSC report are not routes`, () => {
      const odd = ['/página-inexistente', '/a b', '/teste%', '/"aspas"', '/😀', '/../x', '/x/..', '/produto/x/y',
        '/categoria/x/y', '/atacado/xyz', '/assinar/xyz', '/termos/x', '/privacidade ', '/ASSINAR', '/Produto/x',
        '/index.html/x', '/shop.html/x', '/a;b', '/​', '/membro/xyz', '//carrinho',
        '//termos', '/atacado//carrinho', '//pedido/abc', '//ingresso/abc', '//login', '//assinar', '///assinar'];
      expect(odd.filter((u) => nginx(u))).toEqual([]);
    });
  }
});
