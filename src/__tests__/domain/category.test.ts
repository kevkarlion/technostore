import { describe, expect, it } from "vitest";
import { buildCategoryTree, type Category } from "@/domain/models/category";
import {
  CATALOG_ROOT_SLUGS,
  catalogForProductOrigin,
  createNamespacedSlug,
} from "@/domain/catalog";

function category(overrides: Partial<Category>): Category {
  return {
    id: "category-id",
    name: "Category",
    slug: "category",
    path: "importados/category",
    depth: 2,
    source: "manual",
    position: 0,
    isVisible: true,
    ...overrides,
  };
}

describe("category catalog helpers", () => {
  it("maps product origins to their catalog", () => {
    expect(catalogForProductOrigin("manual")).toBe("importados");
    expect(catalogForProductOrigin("supplier")).toBe("capelletti");
  });

  it("namespaces a slug under the catalog root", () => {
    expect(createNamespacedSlug("Placas de Video", "importados")).toBe(
      "importados-placas-de-video"
    );
    expect(CATALOG_ROOT_SLUGS.importados).toBe("importados");
  });

  it("resolves slug collisions with numeric suffixes", () => {
    expect(
      createNamespacedSlug("Placas de Video", "importados", [
        "importados-placas-de-video",
      ])
    ).toBe("importados-placas-de-video-2");
    expect(
      createNamespacedSlug("Placas de Video", "importados", [
        "importados-placas-de-video",
        "importados-placas-de-video-2",
      ])
    ).toBe("importados-placas-de-video-3");
  });
});

describe("buildCategoryTree", () => {
  it("builds a three-level tree and orders siblings by position", () => {
    const categories: Category[] = [
      category({ id: "root", slug: "importados", path: "importados", depth: 1 }),
      category({
        id: "hardware",
        slug: "importados-hardware",
        parentId: "root",
        path: "importados/hardware",
        depth: 2,
        position: 1,
      }),
      category({
        id: "gaming",
        slug: "importados-gaming",
        parentId: "root",
        path: "importados/gaming",
        depth: 2,
        position: 0,
      }),
      category({
        id: "video",
        slug: "importados-placas-de-video",
        parentId: "hardware",
        path: "importados/hardware/placas-de-video",
        depth: 3,
      }),
    ];

    const tree = buildCategoryTree(categories);

    expect(tree).toHaveLength(1);
    expect(tree[0].children.map((child) => child.id)).toEqual([
      "gaming",
      "hardware",
    ]);
    expect(tree[0].children[1].children[0].id).toBe("video");
  });

  it("falls back to a legacy parent slug", () => {
    const tree = buildCategoryTree([
      category({ id: "parent", slug: "hardware", path: "hardware", depth: 1 }),
      category({
        id: "child",
        slug: "placas",
        parentId: "hardware",
        path: "hardware/placas",
        depth: 2,
      }),
    ]);

    expect(tree[0].children[0].id).toBe("child");
  });
});
