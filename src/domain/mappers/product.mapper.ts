import type { WithId } from "mongodb";
import type { Product, ProductOrigin } from "../models/product";
import { resolveOrigin } from "../product-origin";
import { productRate, type RateBundle } from "../rates";
import type { ProductImage } from "@/types/domain";
import type { ProductResponseDTO } from "../dto/product.dto";

type ProductDocument = WithId<{
  name: string;
  description?: string;
  price: number;
  currency: string;
  stock: number;
  inStock: boolean;
  status: string;
  categories: string[];
  imageUrls: string[];
  cloudinaryUrls?: string[];
  slug?: string;
  brand?: string;
  originalPrice?: number;
  rating?: number;
  ratingCount?: number;
  badges?: string[];
  shortDescription?: string;
  specs?: Record<string, string | number>;
  attributes?: Array<{ key: string; value: string }>;
  externalId?: string;
  supplier?: string;
  origin?: ProductOrigin;
  costPrice: number;
  profitMargin: number;
  lastSyncedAt?: Date;
  productType?: string;
  capacity?: string;
  formFactor?: string;
  createdAt: Date;
  updatedAt: Date;
}>;

/**
 * Convert imageUrls (string[]) to images (ProductImage[])
 * DB stores: string[], UI expects: ProductImage[]
 */
function convertToImages(imageUrls: string[] = []): ProductImage[] {
  return imageUrls.map((url, index) => ({
    id: `img-${index}`,
    src: url,
    alt: `Product image ${index + 1}`,
  }));
}

export const productMapper = {
  /**
   * Resuelve el origen del producto.
   *
   * Delega en la regla de dominio compartida: el campo `origin` explícito
   * manda y, para documentos anteriores al backfill, se deduce del externalId.
   */
  resolveOrigin(doc: { origin?: ProductOrigin; externalId?: string }): ProductOrigin {
    return resolveOrigin(doc);
  },

  toDomain(doc: ProductDocument): Product {
    return {
      id: doc._id.toString(),
      name: doc.name,
      description: doc.description,
      price: doc.price,
      currency: doc.currency,
      stock: doc.stock,
      inStock: doc.inStock ?? false, // Use inStock field directly, default to false
      status: doc.status as Product["status"],
      categories: doc.categories,
      imageUrls: doc.imageUrls,
      cloudinaryUrls: doc.cloudinaryUrls,
      // Include all fields that UI expects
      slug: doc.slug || doc.externalId || "",
      brand: doc.brand || "",
      originalPrice: doc.originalPrice,
      rating: doc.rating || 0,
      ratingCount: doc.ratingCount || 0,
      badges: doc.badges,
      shortDescription: doc.shortDescription || doc.name,
      specs: doc.specs,
      attributes: doc.attributes,
      externalId: doc.externalId,
      supplier: doc.supplier,
      origin: productMapper.resolveOrigin(doc),
      costPrice: doc.costPrice,
      profitMargin: doc.profitMargin,
      lastSyncedAt: doc.lastSyncedAt,
      productType: doc.productType,
      capacity: doc.capacity,
      formFactor: doc.formFactor,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  },

  toResponse(
    product: Product,
    rates?: RateBundle | null
  ): ProductResponseDTO {
    // El precio del producto es SIEMPRE el almacenado (USD, calculado al
    // guardar). La equivalencia en pesos se agrega aparte, con la cotizacion
    // del catalogo del producto: manual -> cripto, supplier -> oficial.
    const applied = productRate(product.origin, rates);
    const priceARS =
      applied.value && applied.value > 0 && product.price > 0
        ? Math.round(product.price * applied.value * 100) / 100
        : undefined;

    const SUPPLIER_BASE = "https://jotakp.dyndns.org";
    const resolveUrls = (urls?: string[]): string[] =>
      (urls || []).map((url) =>
        url.startsWith("http") ? url : `${SUPPLIER_BASE}/${url.replace(/^\//, "")}`
      );

    return {
      id: product.id,
      name: product.name,
      description: product.description,
      price: product.price,
      currency: product.currency,
      priceARS,
      rateApplied: applied.value,
      rateHouse: applied.casa,
      rateFreshness: applied.frescura,
      rateMissing:
        applied.value === null
          ? product.origin === "manual"
            ? "Dólar cripto"
            : "Dólar oficial"
          : null,
      stock: product.stock,
      inStock: product.inStock,
      status: product.status,
      categories: product.categories,
      imageUrls: resolveUrls(product.imageUrls),
      cloudinaryUrls: resolveUrls(product.cloudinaryUrls),
      attributes: product.attributes,
      externalId: product.externalId,
      supplier: product.supplier,
      origin: product.origin,
      costPrice: product.costPrice,
      profitMargin: product.profitMargin,
      lastSyncedAt: product.lastSyncedAt?.toISOString(),
      createdAt: product.createdAt.toISOString(),
      updatedAt: product.updatedAt.toISOString(),
    };
  },
};

