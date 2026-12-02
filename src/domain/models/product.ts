export type ProductStatus = "draft" | "active" | "inactive" | "discontinued";

/**
 * Origen del producto.
 *
 * - "supplier": viene del scrapeo del proveedor (Cappelletti / jotakp).
 * - "manual": lo cargó el admin a mano.
 *
 * Es un dato explícito: antes el origen se deducía de la AUSENCIA de
 * externalId, lo que confundió un documento con supplier + externalId null.
 */
export type ProductOrigin = "manual" | "supplier";

/** Key-value pair for product attributes/specs */
export interface ProductAttribute {
  key: string;
  value: string;
}

export interface Product {
  id: string;
  name: string;
  description?: string;
  price: number;
  costPrice: number; // Precio de costo en USD
  profitMargin: number; // Margen de ganancia en % (0-100)
  currency: string;
  stock: number;
  /** Indica si el producto está disponible para compra */
  inStock: boolean;
  status: ProductStatus;
  categories: string[];
  imageUrls: string[];
  /** URLs de imágenes subidas a Cloudinary */
  cloudinaryUrls?: string[];
  /** Product specifications/characteristics */
  attributes?: ProductAttribute[];
  // Search fields
  brand?: string;
  productType?: string;
  capacity?: string;
  formFactor?: string;
  searchKeywords?: string;
  searchText?: string;
  // Scraper fields
  externalId?: string;
  supplier?: string;
  /** Origen explícito del producto (manual o del proveedor) */
  origin: ProductOrigin;
  /** Última vez que se sincronizó (scrapeo) */
  lastSyncedAt?: Date;
  /** Última vez que se vio el producto en la web */
  lastSeenAt?: Date;
  /** Fecha cuando se marcó como descontinuado */
  discontinuedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

