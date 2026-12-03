import { NextRequest } from "next/server";
import { z } from "zod";
import {
  createProductSchema,
  updateProductSchema,
} from "@/domain/dto/product.dto";
import { productService } from "../services/product.service";
import { productMapper } from "@/domain/mappers/product.mapper";
import { getExchangeRatesServer } from "@/lib/exchange-rate-server";
import { badRequest } from "../errors/http-error";

const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().optional(),
  search: z.string().optional(),
  allStatuses: z.coerce.boolean().optional(),
  status: z.enum(["active", "discontinued"]).optional(),
  origin: z.enum(["all", "manual", "supplier"]).optional(),
});

export const productController = {
  async list(req: NextRequest) {
    const url = new URL(req.url);
    const parsed = listQuerySchema.safeParse({
      page: url.searchParams.get("page") ?? undefined,
      limit: url.searchParams.get("limit") ?? undefined,
      search: url.searchParams.get("search") ?? undefined,
      allStatuses: url.searchParams.get("allStatuses") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
      origin: url.searchParams.get("origin") ?? undefined,
    });
    if (!parsed.success) {
      throw badRequest("Invalid query params", parsed.error.flatten());
    }

    const result = await productService.listProducts(parsed.data);
    // Las dos cotizaciones: cada producto se muestra en USD y, aparte, su
    // equivalencia en pesos con la cotizacion de SU catalogo.
    const rates = await getExchangeRatesServer();
    return {
      items: result.items.map((p) => productMapper.toResponse(p, rates)),
      total: result.total,
      page: result.page,
      limit: result.limit,
      totalPages: result.totalPages,
    };
  },

  async create(req: NextRequest) {
    const json = await req.json();
    const parsed = createProductSchema.safeParse(json);
    if (!parsed.success) {
      throw badRequest("Invalid product data", parsed.error.flatten());
    }

    const created = await productService.createProduct(parsed.data);
    return productMapper.toResponse(created, await getExchangeRatesServer());
  },

  async getById(req: NextRequest, id: string) {
    const product = await productService.getProductById(id);
    if (!product) {
      throw notFound("Product not found");
    }
    return productMapper.toResponse(product, await getExchangeRatesServer());
  },

  async update(req: NextRequest, id: string, body: unknown) {
    const parsed = updateProductSchema.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Invalid product data", parsed.error.flatten());
    }

    const updated = await productService.updateProduct(id, parsed.data);
    return productMapper.toResponse(updated, await getExchangeRatesServer());
  },
};

