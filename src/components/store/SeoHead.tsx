import { useEffect } from 'react'
import { MEMBER_DISCOUNT_PERCENT } from '../../types'
import { getAppMode, getCanonicalOrigin } from '../../lib/subdomain'

export interface SeoHeadProps {
  title: string
  description?: string
  path?: string
  image?: string
  type?: 'website' | 'product'
  noIndex?: boolean
  /**
   * Canonical origin when the page belongs to another host (the shop's copy of
   * the legal pages points at club.*). Defaults to this host's canonical.
   */
  canonicalOrigin?: string
  /** schema.org blocks for this page (Product, Event, BreadcrumbList…). */
  jsonLd?: Record<string, unknown>[]
}

/** Marks the blocks this component owns, so the shell's Store/WebSite stay. */
const JSON_LD_ATTR = 'data-seo-page'

/**
 * Client-side SEO tags for shop/club SPAs.
 * Updates document title + meta/OG. Absolute URLs use the current host
 * so shop previews do not inherit club meta once JS runs.
 * Crawlers that do not run JS are served by shop.html / index.html and the
 * nginx /__share/ route instead.
 */
export function SeoHead({
  title,
  description,
  path = '/',
  image,
  type = 'website',
  noIndex = false,
  canonicalOrigin,
  jsonLd,
}: SeoHeadProps) {
  // Serialised so a new array with the same content does not rewrite the head.
  const jsonLdText = jsonLd?.length ? JSON.stringify(jsonLd) : ''

  useEffect(() => {
    if (!jsonLdText) return
    const blocks = (JSON.parse(jsonLdText) as Record<string, unknown>[]).map((block) => {
      const el = document.createElement('script')
      el.type = 'application/ld+json'
      el.setAttribute(JSON_LD_ATTR, '')
      el.textContent = JSON.stringify(block)
      document.head.appendChild(el)
      return el
    })
    // Leaving a product must not leave its Product block on the next page.
    return () => blocks.forEach((el) => el.remove())
  }, [jsonLdText])

  useEffect(() => {
    // The **canonical** origin, not the one in use. With two mirrors serving
    // the same content, deriving from window.location.origin made each declare
    // itself canonical and split the ranking authority. Images follow the same
    // origin so the file does not gain a second URL.
    const origin = getCanonicalOrigin()
    const mode = getAppMode()
    const siteName = mode === 'shop' ? 'Loja GeekPop & Toys' : 'Clube GeekPop & Toys'
    // OG requires an absolute URL: product photos sometimes arrive relative,
    // and a bare "/uploads/x.jpg" vanishes from the preview.
    const ogImage = absolute(image, origin) ?? `${origin}/og-image.png`
    const url = `${canonicalOrigin ?? origin}${path.startsWith('/') ? path : `/${path}`}`
    const fullTitle = title.includes('GeekPop') ? title : `${title} | ${siteName}`

    document.title = fullTitle

    setMeta('name', 'description', description)
    setMeta('name', 'robots', noIndex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large')
    setLink('canonical', url)

    setMeta('property', 'og:type', type === 'product' ? 'product' : 'website')
    setMeta('property', 'og:url', url)
    setMeta('property', 'og:title', fullTitle)
    setMeta('property', 'og:description', description)
    setMeta('property', 'og:image', ogImage)
    setMeta('property', 'og:image:alt', title)
    setMeta('property', 'og:site_name', siteName)
    setMeta('property', 'og:locale', 'pt_BR')

    setMeta('name', 'twitter:card', 'summary_large_image')
    setMeta('name', 'twitter:title', fullTitle)
    setMeta('name', 'twitter:description', description)
    setMeta('name', 'twitter:image', ogImage)
  }, [title, description, path, image, type, noIndex, canonicalOrigin])

  return null
}

/** Resolves a relative path against the origin. */
function absolute(src: string | undefined, origin: string): string | undefined {
  if (!src) return undefined
  if (/^https?:\/\//i.test(src)) return src
  return `${origin}${src.startsWith('/') ? src : `/${src}`}`
}

/**
 * Writes — or **removes** — the tag.
 *
 * Removal matters: an empty value used to return early, leaving the previous
 * page's tag in the head. Going from a product to the cart kept the product's
 * description.
 */
function setMeta(attr: 'name' | 'property', key: string, content: string | undefined) {
  const el = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null
  if (!content) {
    el?.remove()
    return
  }
  if (el) {
    el.content = content
    return
  }
  const created = document.createElement('meta')
  created.setAttribute(attr, key)
  created.content = content
  document.head.appendChild(created)
}

function setLink(rel: string, href: string) {
  let el = document.head.querySelector(`link[rel="${rel}"]`) as HTMLLinkElement | null
  if (!el) {
    el = document.createElement('link')
    el.rel = rel
    document.head.appendChild(el)
  }
  el.href = href
}

/** Default shop landing SEO — call on ShopHome without filters. */
export const SHOP_DEFAULT_SEO = {
  title: 'Loja GeekPop & Toys | K-pop, Photocards, Colecionáveis no RJ',
  description:
    `Loja de K-pop no Rio de Janeiro. Photocards, merch e colecionáveis com envio pelos Correios. Membros do Clube ganham ${MEMBER_DISCOUNT_PERCENT}% de desconto. PIX e cartão.`,
} as const
