export type ProductBadge = "new" | "sale" | "featured";

export type CategorySlug =
  | "laptops"
  | "components"
  | "peripherals"
  | "monitors"
  | "networking";

export interface Category {
  id: string;
  name: string;
  slug: CategorySlug;
  description?: string;
  featured?: boolean;
}

import type { ProductOrigin } from "@/domain/models/product";

export interface ProductImage {
  id: string;
  src: string;
  alt: string;
}

export interface Product {
  id: string;
  name: string;
  slug: string;
  category: CategorySlug;
  brand: string;
  price: number;
  priceARS?: number;
  costPrice: number;
  profitMargin: number;
  originalPrice?: number;
  inStock: boolean;
  stockQuantity?: number;
  rating?: number;
  ratingCount?: number;
  badges?: ProductBadge[];
  shortDescription: string;
  specs: Record<string, string | number>;
  images: ProductImage[];
  /**
   * Origen del producto: define el catálogo y la cotización que se le
   * aplica ("manual" -> dólar cripto, "supplier" -> dólar oficial).
   */
  origin?: ProductOrigin;
}

export interface CartItem {
  productId: string;
  quantity: number;
}

