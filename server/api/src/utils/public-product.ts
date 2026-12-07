import type { Product, ProductVariant } from '../types/index.js';

export type PublicVariant = Omit<ProductVariant, 'costPrice'>;
export type PublicProduct = Omit<Product, 'costPrice' | 'variants'> & {
  variants?: PublicVariant[];
};

/** Storefront copy of a variant: cost is admin-only. */
export function toPublicVariant(v: ProductVariant): PublicVariant {
  const { costPrice: _cost, ...rest } = v;
  return rest;
}

/** Storefront copy of a product (and its variants): cost is admin-only. */
export function toPublicProduct(p: Product): PublicProduct {
  const { costPrice: _cost, variants, ...rest } = p;
  return variants ? { ...rest, variants: variants.map(toPublicVariant) } : rest;
}
