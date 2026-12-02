import { generateProductSlug } from "@/domain/mappers/product-to-presentation";
import type { ProductOrigin } from "@/domain/models/product";

export type Catalog = "capelletti" | "importados";

export const CAPELLETTI_ROOT_SLUG = "capelletti" as const;
export const IMPORTADOS_ROOT_SLUG = "importados" as const;

export const CATALOG_ROOT_SLUGS: Record<Catalog, string> = {
  capelletti: CAPELLETTI_ROOT_SLUG,
  importados: IMPORTADOS_ROOT_SLUG,
};

/** Returns the catalog that owns products with the given origin. */
export function catalogForProductOrigin(origin: ProductOrigin): Catalog {
  return origin === "supplier" ? "capelletti" : "importados";
}

/**
 * Resolves the catalog a set of category slugs belongs to.
 *
 * The imported catalog namespaces its slugs with the root prefix
 * ("importados-placas-de-video"), so a product whose categories carry that
 * prefix belongs to the imported catalog; anything else belongs to
 * Capelletti. Returns null when there is nothing to resolve.
 */
export function catalogForCategories(slugs: string[] = []): Catalog | null {
  if (slugs.length === 0) return null;

  const imported = slugs.filter((slug) =>
    slug.startsWith(`${IMPORTADOS_ROOT_SLUG}-`)
  );

  if (imported.length === slugs.length) return "importados";
  if (imported.length === 0) return "capelletti";

  // Mixed categories: the supplier tree wins, because it holds the legacy
  // products and the imported tree is not published on the storefront yet.
  return "capelletti";
}

/**
 * Creates a catalog-scoped, URL-safe slug. Numeric suffixes are appended until
 * the slug no longer collides with an existing slug.
 */
export function createNamespacedSlug(
  name: string,
  rootSlug: string,
  existingSlugs: Iterable<string> = []
): string {
  const existing = new Set(existingSlugs);
  const baseSlug = generateProductSlug(name) || "categoria";
  const namespacedSlug = `${rootSlug}-${baseSlug}`;

  if (!existing.has(namespacedSlug)) return namespacedSlug;

  let suffix = 2;
  while (existing.has(`${namespacedSlug}-${suffix}`)) suffix += 1;
  return `${namespacedSlug}-${suffix}`;
}
