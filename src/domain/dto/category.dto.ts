import { z } from "zod";

export const createCategorySchema = z.object({
  name: z.string().trim().min(1),
  parentId: z.string().trim().min(1).optional(),
  slug: z.string().trim().min(1).optional(),
  description: z.string().optional(),
  defaultProfitMargin: z.number().nonnegative().optional(),
  isVisible: z.boolean().optional(),
});

export const updateCategorySchema = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().optional(),
  defaultProfitMargin: z.number().nonnegative().optional(),
  isVisible: z.boolean().optional(),
});

export const moveCategorySchema = z.object({
  parentId: z.string().trim().min(1),
});

export const reorderCategoriesSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().trim().min(1),
        position: z.number().int().nonnegative(),
      })
    )
    .min(1),
});

export type CreateCategoryDTO = z.infer<typeof createCategorySchema>;
export type UpdateCategoryDTO = z.infer<typeof updateCategorySchema>;
export type MoveCategoryDTO = z.infer<typeof moveCategorySchema>;
export type ReorderCategoriesDTO = z.infer<typeof reorderCategoriesSchema>;
