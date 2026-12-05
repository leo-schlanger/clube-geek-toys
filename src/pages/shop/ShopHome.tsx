import { useState, useEffect } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Sparkles, Search as SearchIcon, Ticket } from 'lucide-react'
import type { Product, Category } from '../../types'
import { listProducts, listCategories, type ProductListResult } from '../../lib/products'
import { peekBootData } from '../../lib/boot-data'
import {
  parseProductSort,
  parseCatalogPage,
  catalogPageCount,
  SHOP_CATALOG_PAGE_SIZE,
  type ProductSort,
} from '../../lib/product-sort'
import { ShopHeader } from '../../components/store/ShopHeader'
import { ProductGrid } from '../../components/store/ProductGrid'
import { CategoryNav } from '../../components/store/CategoryNav'
import { ProductSortSelect } from '../../components/store/ProductSortSelect'
import { CatalogPager } from '../../components/store/CatalogPager'
import { EventPromoCard } from '../../components/store/EventPromoCard'
import { useShopMember } from '../../components/store/useShopMember'
import { SeoHead, SHOP_DEFAULT_SEO } from '../../components/store/SeoHead'
import { getCanonicalOrigin } from '../../lib/subdomain'
import { breadcrumbJsonLd, collectionPageJsonLd } from '../../lib/structured-data'
import { categoryIntro, categoryTitle, clip } from '../../lib/shop-seo-text'
import { PaymentTrustBadges } from '../../components/store/PaymentTrustBadges'
import { CreatorCredit } from '../../components/CreatorCredit'
import { COMPANY } from '../../lib/company'
import { Button } from '../../components/ui/button'
import { useActiveEvent } from '../../hooks/useActiveEvent'
import { ClubHomePitch } from '../../components/store/ClubPitch'
import { ClubHeroCall } from '../../components/store/ClubHeroCall'

/**
 * Main storefront, serving both "/" and "/categoria/:slug", and reading
 * ?search= from the query string.
 */
export default function ShopHome() {
  const { slug: categorySlug } = useParams<{ slug: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const search = searchParams.get('search')?.trim() || ''
  const sort = parseProductSort(searchParams.get('sort'))
  const page = parseCatalogPage(searchParams.get('page'))

  const { isMember, loading: memberLoading } = useShopMember()
  const { visible: eventVisible } = useActiveEvent()

  const [bootCategories] = useState(() => peekBootData<Category[]>('/products/categories'))
  const [categories, setCategories] = useState<Category[]>(bootCategories ?? [])
  const [categoriesLoading, setCategoriesLoading] = useState(!bootCategories)
  // A failed fetch is not an empty category: it must not turn the page noindex.
  const [categoriesFailed, setCategoriesFailed] = useState(false)
  const [productsFailed, setProductsFailed] = useState(false)

  const [products, setProducts] = useState<Product[]>([])
  const [total, setTotal] = useState(0)
  // Seeded from boot.js on the home's first mount, so highlights do not push the page down.
  const [featured, setFeatured] = useState<Product[]>(() =>
    categorySlug || search
      ? []
      : (peekBootData<ProductListResult>('/products?featured=true&limit=8')?.products ?? [])
  )
  const [loading, setLoading] = useState(true)

  // Categories, loaded once.
  useEffect(() => {
    let active = true
    listCategories({ strict: true })
      .then((cats) => {
        if (active) setCategories(cats)
      })
      .catch(() => {
        // Keep the boot copy, if any: it is the same list from a moment ago.
        if (active && !bootCategories) setCategoriesFailed(true)
      })
      .finally(() => {
        if (active) setCategoriesLoading(false)
      })
    return () => {
      active = false
    }
  }, [bootCategories])

  // Featured only on the unfiltered home.
  useEffect(() => {
    let active = true

    async function loadFeatured() {
      if (categorySlug || search) {
        setFeatured([])
        return
      }
      try {
        const res = await listProducts({ featured: true, limit: 8 })
        if (active) setFeatured(res.products)
      } catch {
        if (active) setFeatured([])
      }
    }

    loadFeatured()

    return () => {
      active = false
    }
  }, [categorySlug, search])

  useEffect(() => {
    let active = true

    async function loadProducts() {
      setLoading(true)
      setProductsFailed(false)
      try {
        const res = await listProducts({
          category: categorySlug || undefined,
          search: search || undefined,
          sort,
          page,
          limit: SHOP_CATALOG_PAGE_SIZE,
        }, { strict: true })
        if (active) {
          setProducts(res.products)
          setTotal(res.total)
          const pages = catalogPageCount(res.total, SHOP_CATALOG_PAGE_SIZE)
          if (res.total > 0 && page > pages) {
            const nextParams = new URLSearchParams(searchParams)
            if (pages <= 1) nextParams.delete('page')
            else nextParams.set('page', String(pages))
            setSearchParams(nextParams, { replace: true })
          }
        }
      } catch {
        if (active) {
          setProducts([])
          setTotal(0)
          setProductsFailed(true)
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    loadProducts()

    return () => {
      active = false
    }
  }, [categorySlug, search, sort, page, searchParams, setSearchParams])

  function setSort(next: ProductSort) {
    const nextParams = new URLSearchParams(searchParams)
    if (next === 'newest') nextParams.delete('sort')
    else nextParams.set('sort', next)
    nextParams.delete('page')
    setSearchParams(nextParams, { replace: true })
  }

  function setPage(next: number) {
    const nextParams = new URLSearchParams(searchParams)
    if (next <= 1) nextParams.delete('page')
    else nextParams.set('page', String(next))
    setSearchParams(nextParams)
  }

  const activeCategory = categories.find((c) => c.slug === categorySlug)

  let heading = 'Todos os produtos'
  if (search) heading = `Resultados para "${search}"`
  else if (activeCategory) heading = activeCategory.name

  const categoryPath = activeCategory
    ? `/categoria/${activeCategory.slug}${page > 1 ? `?page=${page}` : ''}`
    : ''
  const intro = activeCategory && !search ? categoryIntro(activeCategory) : ''
  // An empty or unknown category is a thin page: keep it out of the index.
  const emptyCategory =
    !!categorySlug &&
    !search &&
    !categoriesLoading &&
    !categoriesFailed &&
    (!activeCategory || (!loading && !productsFailed && total === 0))

  return (
    <div className="min-h-screen bg-background">
      <SeoHead
        title={
          search
            ? `Busca: ${search}`
            : activeCategory
              ? categoryTitle(activeCategory.name, page)
              : categoryTitle(SHOP_DEFAULT_SEO.title, page)
        }
        description={activeCategory ? clip(categoryIntro(activeCategory)) : SHOP_DEFAULT_SEO.description}
        // Each results page is its own page to Google; page 2 pointing at
        // page 1 would hide every product past the first screen.
        path={`${categorySlug ? `/categoria/${categorySlug}` : '/'}${page > 1 ? `?page=${page}` : ''}`}
        // Search results are endless near-duplicates of the catalogue.
        noIndex={!!search || emptyCategory}
        jsonLd={
          activeCategory && !search
            ? [
                breadcrumbJsonLd(
                  [{ name: activeCategory.name, path: `/categoria/${activeCategory.slug}` }],
                  getCanonicalOrigin()
                ),
                collectionPageJsonLd(
                  {
                    name: categoryTitle(activeCategory.name, page),
                    description: intro,
                    path: categoryPath,
                  },
                  loading ? [] : products,
                  getCanonicalOrigin()
                ),
              ]
            : undefined
        }
      />
      <ShopHeader isMember={isMember} />

      <div className="mx-auto max-w-6xl px-4 py-6">
        {/* Hero — unfiltered home only */}
        {!categorySlug && !search && (
          <section className="mb-8 grid gap-4 overflow-hidden rounded-2xl border border-primary/20 bg-linear-to-br/srgb from-primary/15 via-background to-accent/10 p-4 sm:p-8 md:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] md:items-center md:gap-8 lg:p-10">
            <div className="min-w-0 px-1 sm:px-0">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-3 py-1 text-xs font-semibold text-pink-700 dark:text-primary">
                <Sparkles className="h-3.5 w-3.5" />
                Loja de K-pop no Rio de Janeiro
              </span>
              <h1 className="mt-3 text-2xl font-heading font-bold sm:text-4xl">
                Photocards, Merch e Cultura Geek e Kpop
              </h1>
              <p className="mt-2 text-muted-foreground">Envio pelos Correios para todo o Brasil.</p>
              {eventVisible && (
                <Button asChild className="mt-4 min-h-11 gap-2">
                  <Link to="/evento">
                    <Ticket className="h-4 w-4" />
                    Evento &amp; ingressos
                  </Link>
                </Button>
              )}
            </div>
            {/* The club up front (Norberto, 07/11/2026). One Nono per screen:
                the empty catalogue already shows one. */}
            <ClubHeroCall
              className="min-w-0"
              isMember={isMember}
              loading={memberLoading}
              showMascot={loading || products.length > 0}
            />
          </section>
        )}

        {!categorySlug && !search && <EventPromoCard />}

        <div className="mb-6">
          <CategoryNav
            categories={categories}
            activeSlug={categorySlug}
            loading={categoriesLoading}
          />
        </div>

        {featured.length > 0 && (
          <section className="mb-10">
            <div className="mb-4 flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-primary" />
              <h2 className="text-lg font-heading font-semibold">Destaques</h2>
            </div>
            <ProductGrid products={featured} isMember={isMember} />
          </section>
        )}

        {!categorySlug && !search && !isMember && <ClubHomePitch />}

        <section>
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              {search ? (
                <SearchIcon className="h-5 w-5 text-muted-foreground" />
              ) : null}
              {/* Category and search pages hide the hero, which holds the
                  page's <h1>; the listing title takes its place there. */}
              {categorySlug || search ? (
                <h1 className="text-lg font-heading font-semibold">{heading}</h1>
              ) : (
                <h2 className="text-lg font-heading font-semibold">{heading}</h2>
              )}
            </div>
            <ProductSortSelect value={sort} onChange={setSort} />
          </div>
          {intro && (
            <p className="mb-4 max-w-3xl text-sm text-muted-foreground">{intro}</p>
          )}
          <ProductGrid
            products={products}
            loading={loading}
            isMember={isMember}
            emptyMessage={
              productsFailed
                ? 'Não foi possível carregar os produtos. Recarregue a página.'
                : search
                  ? `Nenhum produto encontrado para "${search}".`
                  : 'Nenhum produto disponível nesta categoria.'
            }
          />
          {!loading && (
            <CatalogPager
              page={page}
              total={total}
              pageSize={SHOP_CATALOG_PAGE_SIZE}
              onPageChange={setPage}
            />
          )}
        </section>
      </div>

      <footer className="mt-12 border-t py-8 text-center text-sm text-muted-foreground space-y-3">
        <p className="font-medium text-foreground">GeekPop &amp; Toys — Loja de K-pop no Rio de Janeiro</p>
        <PaymentTrustBadges className="mx-auto max-w-sm" center />
        <p>
          <a
            href="https://wa.me/5511914662881"
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary hover:underline"
          >
            WhatsApp loja (11) 91466-2881
          </a>
          {' · '}
          <a
            href="https://wa.me/5521985464666"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:underline"
          >
            (21) 98546-4666
          </a>
        </p>
        <p className="text-xs">
          R. Barata Ribeiro, 181 - loja J · Copacabana, RJ · Envio Correios para todo o Brasil
        </p>
        {/* Legal name + CNPJ in a prominent place: Decree 7.962/2013, Art. 2, I and II.
            They used to live only inside the privacy policy, which does not meet
            "local de destaque e de fácil visualização". */}
        <p className="text-xs">
          {COMPANY.legalName} · {COMPANY.tradeName}
          <br />
          CNPJ {COMPANY.cnpj} · IE {COMPANY.ie}
          <br />
          <a href="mailto:contato@geeketoys.com.br" className="hover:underline">
            contato@geeketoys.com.br
          </a>
        </p>
        <p className="text-xs">
          <Link to="/termos" className="hover:underline">Termos de Uso</Link>
          {' · '}
          <Link to="/privacidade" className="hover:underline">Política de Privacidade</Link>
        </p>
        <CreatorCredit />
      </footer>
    </div>
  )
}
