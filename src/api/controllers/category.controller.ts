import { NextRequest } from "next/server";
import { z } from "zod";
import {
  createCategorySchema,
  moveCategorySchema,
  reorderCategoriesSchema,
  updateCategorySchema,
} from "@/domain/dto/category.dto";
import { badRequest } from "@/api/errors/http-error";
import { categoryService } from "@/api/services/category.service";

const listQuerySchema = z.object({
  source: z.enum(["supplier", "manual"]).optional(),
  parentId: z.string().trim().min(1).optional(),
  includeDeleted: z.coerce.boolean().optional(),
  tree: z.coerce.boolean().optional(),
});

const deleteBodySchema = z.object({
  cascade: z.boolean().optional(),
});

export async function parseJsonBody(req: NextRequest): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw badRequest("Invalid JSON body");
  }
}

export const categoryController = {
  async list(req: NextRequest) {
    const url = new URL(req.url);
    const parsed = listQuerySchema.safeParse({
      source: url.searchParams.get("source") ?? undefined,
      parentId: url.searchParams.get("parentId") ?? undefined,
      includeDeleted: url.searchParams.get("includeDeleted") ?? undefined,
      tree: url.searchParams.get("tree") ?? undefined,
    });
    if (!parsed.success) {
      throw badRequest("Invalid query params", parsed.error.flatten());
    }

    const items = await categoryService.list(parsed.data);
    return { items, total: items.length };
  },

  async create(req: NextRequest) {
    const parsed = createCategorySchema.safeParse(await parseJsonBody(req));
    if (!parsed.success) {
      throw badRequest("Invalid category data", parsed.error.flatten());
    }
    return categoryService.create(parsed.data);
  },

  async getById(id: string) {
    return categoryService.getById(id);
  },

  async update(id: string, body: unknown) {
    const parsed = updateCategorySchema.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Invalid category data", parsed.error.flatten());
    }
    return categoryService.update(id, parsed.data);
  },

  async move(id: string, body: unknown) {
    const parsed = moveCategorySchema.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Invalid category data", parsed.error.flatten());
    }
    return categoryService.move(id, parsed.data);
  },

  async reorder(body: unknown) {
    const parsed = reorderCategoriesSchema.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Invalid category data", parsed.error.flatten());
    }
    return categoryService.reorder(parsed.data);
  },

  async softDelete(id: string, body: unknown = {}) {
    const parsed = deleteBodySchema.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Invalid category data", parsed.error.flatten());
    }
    return categoryService.softDelete(id);
  },

  async restore(id: string) {
    return categoryService.restore(id);
  },

  async impact(id: string) {
    return categoryService.impact(id);
  },
};
