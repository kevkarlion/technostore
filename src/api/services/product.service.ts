import type { CreateProductDTO, UpdateProductDTO } from "@/domain/dto/product.dto";
import type { Product, ProductOrigin } from "@/domain/models/product";
import { productRepository } from "../repository/product.repository";
import { categoryRepository } from "../repository/category.repository";
import { notFound } from "../errors/http-error";

export interface ListProductsInput {
  page?: number;
  limit?: number;
  search?: string;
  allStatuses?: boolean;
  status?: string;
  origin?: ProductOrigin | "all";
}

export const productService = {
  async listProducts(input: ListProductsInput) {
    return productRepository.findPaginated({
      page: input.page,
      limit: input.limit,
      search: input.search,
      allStatuses: input.allStatuses,
      status: input.status,
      origin: input.origin,
    });
  },

  async listFeaturedProducts(limit = 8): Promise<Product[]> {
    return productRepository.findFeatured(limit);
  },

  async listFeaturedBySearchTerms(
    terms: string[],
    options: { perTerm?: number; maxTotal?: number } = {}
  ): Promise<Product[]> {
    return productRepository.findFeaturedBySearchTerms(terms, options);
  },

  async getProductById(id: string): Promise<Product> {
    const product = await productRepository.findById(id);
    if (!product) {
      throw notFound("Product not found");
    }
    return product;
  },

  async createProduct(dto: CreateProductDTO): Promise<Product> {
    let productData = { ...dto };

    // Inherit profitMargin from the nearest selected category ancestor that
    // defines one. The parent chain mirrors the materialized path and avoids
    // guessing namespaced slugs from logical path segments.
    if (dto.profitMargin === undefined && dto.costPrice !== undefined && dto.categories && dto.categories.length > 0) {
      try {
        let category = await categoryRepository.findBySlug(dto.categories[0]);
        const visited = new Set<string>();

        while (category && !visited.has(category.id)) {
          visited.add(category.id);
          if (category.defaultProfitMargin != null) {
            productData.profitMargin = category.defaultProfitMargin;
            break;
          }
          category = category.parentId
            ? await categoryRepository.findById(category.parentId)
            : null;
        }
      } catch (err) {
        console.warn("[ProductService] Could not resolve category margin:", err);
      }
    }

    // Price is ALWAYS computed server-side: costPrice * (1 + profitMargin / 100)
    const margin = productData.profitMargin ?? 0;
    if (dto.costPrice !== undefined) {
      productData.price = Math.round(dto.costPrice * (1 + margin / 100) * 100) / 100;
    }

    return productRepository.create(productData);
  },

  async updateProduct(id: string, dto: UpdateProductDTO): Promise<Product> {
    // Price is recomputed server-side in the repository — never send it from client
    const updateData = { ...dto };

    const updated = await productRepository.update(id, updateData);
    if (!updated) {
      throw notFound("Product not found");
    }
    return updated;
  },

  async deleteProduct(id: string): Promise<void> {
    // Se podría comprobar si el producto está referenciado en pedidos, etc.
    await productRepository.delete(id);
  },
};

