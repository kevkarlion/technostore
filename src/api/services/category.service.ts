import type {
  CreateCategoryDTO,
  MoveCategoryDTO,
  ReorderCategoriesDTO,
  UpdateCategoryDTO,
} from "@/domain/dto/category.dto";
import type {
  Category,
  CategoryTreeNode,
} from "@/domain/models/category";
import { badRequest, notFound } from "@/api/errors/http-error";
import {
  categoryRepository,
  type FindCategoriesOptions,
} from "@/api/repository/category.repository";

export interface CategoryImpact {
  children: number;
  descendants: number;
  products: number;
}

/** Collects the slugs of a flat list or a tree, for the batch product count. */
function collectSlugs(
  categories: Category[] | CategoryTreeNode[]
): string[] {
  const slugs: string[] = [];

  const walk = (node: Category | CategoryTreeNode) => {
    slugs.push(node.slug);
    if ("children" in node && node.children) {
      for (const child of node.children) walk(child);
    }
  };

  for (const category of categories) walk(category);
  return slugs;
}

export const categoryService = {
  async list(options: FindCategoriesOptions = {}): Promise<
    Category[] | CategoryTreeNode[]
  > {
    const categories = await categoryRepository.findAll(options);

    // One aggregation for every product count, not one query per category.
    const slugs = collectSlugs(categories);
    const counts = await categoryRepository.countProductsBySlugs(slugs);

    const withCounts = (category: Category | CategoryTreeNode): any => ({
      ...category,
      productCount: counts.get(category.slug) ?? 0,
      ...("children" in category
        ? { children: category.children.map((child) => withCounts(child)) }
        : {}),
    });

    return categories.map((category) => withCounts(category)) as Promise<
      Category[] | CategoryTreeNode[]
    >;
  },

  async getById(id: string): Promise<Category> {
    const category = await categoryRepository.findById(id);
    if (!category) throw notFound("Category not found");
    return {
      ...category,
      productCount: await categoryRepository.countProducts(category.id),
    };
  },

  async create(dto: CreateCategoryDTO): Promise<Category> {
    if (!dto.parentId) {
      throw badRequest("A category cannot be created without a parentId");
    }

    const parent = await categoryRepository.findById(dto.parentId);
    if (!parent) throw notFound("Parent category not found");
    if (parent.deletedAt) throw badRequest("Parent category is deleted");

    // The supplier taxonomy belongs to the scraper: adding a node under it
    // would be undone by the next sync.
    if (parent.source === "supplier") {
      throw badRequest(
        "The Capelletti taxonomy is managed by the scraper and cannot be extended from the admin"
      );
    }

    await this.assertNameIsFree(dto.name, parent.id, null);

    return categoryRepository.create({
      name: dto.name,
      parentId: parent.id,
      description: dto.description,
      defaultProfitMargin: dto.defaultProfitMargin,
      isVisible: dto.isVisible,
      source: parent.source,
    });
  },

  /**
   * Rejects a name that is already used by a sibling.
   *
   * Two categories with the same name under the same parent make the admin
   * tree ambiguous (and the slug generator would collide), so the name is
   * unique per parent, case and whitespace insensitive.
   */
  async assertNameIsFree(
    name: string,
    parentId: string,
    excludeId: string | null
  ): Promise<void> {
    const normalized = name.trim().toLowerCase();
    const siblings = await categoryRepository.findChildren(parentId, true);
    const clash = siblings.find(
      (sibling) =>
        sibling.id !== excludeId &&
        sibling.name.trim().toLowerCase() === normalized
    );

    if (clash) {
      throw badRequest(
        `There is already a category named "${name.trim()}" under this parent`
      );
    }
  },

  async update(id: string, dto: UpdateCategoryDTO): Promise<Category> {
    const category = await this.getById(id);

    if (category.source === "supplier") {
      throw badRequest(
        "The Capelletti taxonomy is managed by the scraper and cannot be edited from the admin"
      );
    }

    if (dto.name !== undefined && category.parentId) {
      await this.assertNameIsFree(dto.name, category.parentId, category.id);
    }

    const updated = await categoryRepository.update(id, dto);
    if (!updated) throw notFound("Category not found");
    return updated;
  },

  async move(id: string, dto: MoveCategoryDTO): Promise<Category> {
    const node = await categoryRepository.findById(id);
    if (!node) throw notFound("Category not found");

    const parent = await categoryRepository.findById(dto.parentId);
    if (!parent) throw notFound("Parent category not found");
    if (parent.deletedAt) throw badRequest("Parent category is deleted");

    if (parent.id === node.id) {
      throw badRequest("A category cannot be moved under itself");
    }

    const descendants = await categoryRepository.findDescendants(node.path);
    if (descendants.some((descendant) => descendant.id === parent.id)) {
      throw badRequest("A category cannot be moved under its own descendant");
    }
    if (parent.path === node.path || parent.path.startsWith(`${node.path}/`)) {
      throw badRequest("A category cannot be moved under its own descendant");
    }
    if (parent.source !== node.source) {
      throw badRequest("Categories cannot be moved between catalogs");
    }

    const moved = await categoryRepository.move(node.id, parent.id);
    if (!moved) throw notFound("Category not found");
    return moved;
  },

  async reorder(dto: ReorderCategoriesDTO): Promise<{ updated: number }> {
    await categoryRepository.reorder(dto.items);
    return { updated: dto.items.length };
  },

  async softDelete(id: string): Promise<{ deleted: number }> {
    const category = await categoryRepository.findById(id);
    if (!category) throw notFound("Category not found");
    const deleted = await categoryRepository.softDelete(id);
    return { deleted };
  },

  async restore(id: string): Promise<{ restored: number }> {
    const category = await categoryRepository.findById(id, true);
    if (!category) throw notFound("Category not found");
    const restored = await categoryRepository.restore(id);
    return { restored };
  },

  async impact(id: string): Promise<CategoryImpact> {
    const node = await this.getById(id);
    const [children, descendants, products] = await Promise.all([
      categoryRepository.findChildren(node.id),
      categoryRepository.findDescendants(node.path),
      categoryRepository.countProducts(node.id),
    ]);

    return {
      children: children.length,
      descendants: descendants.length,
      products,
    };
  },
};
