import { describe, it, expect } from "vitest";
import { buildCategoryTree } from "@/domain/models/category";
import type { Category } from "@/domain/models/category";

/**
 * Invariants of the category tree.
 *
 * The `path` is the materialized hierarchy and `parentId` is the real
 * foreign key. A migration that computes one without the other produces a
 * flat tree that still LOOKS right in the paths, so these invariants are
 * pinned here.
 */

function makeCategory(overrides: Partial<Category> & { id: string }): Category {
  return {
    name: overrides.name ?? overrides.id,
    slug: overrides.slug ?? overrides.id,
    path: overrides.path ?? overrides.id,
    depth: overrides.depth ?? 1,
    source: overrides.source ?? "supplier",
    position: overrides.position ?? 0,
    isVisible: overrides.isVisible ?? true,
    deletedAt: overrides.deletedAt ?? null,
    ...overrides,
  } as Category;
}

/** The logical segment of a slug inside its catalog ("importados-x" -> "x"). */
function logicalSegment(slug: string, rootSlug: string): string {
  const prefix = `${rootSlug}-`;
  return slug.startsWith(prefix) ? slug.slice(prefix.length) : slug;
}

const tree: Category[] = [
  makeCategory({ id: "1", slug: "capelletti", path: "capelletti", depth: 1, source: "supplier" }),
  makeCategory({
    id: "2",
    slug: "hardware",
    path: "capelletti/hardware",
    depth: 2,
    parentId: "1",
    source: "supplier",
  }),
  makeCategory({
    id: "3",
    slug: "placas-de-video",
    path: "capelletti/hardware/placas-de-video",
    depth: 3,
    parentId: "2",
    source: "supplier",
  }),
  makeCategory({
    id: "4",
    slug: "importados",
    path: "importados",
    depth: 1,
    source: "manual",
  }),
  makeCategory({
    id: "5",
    slug: "importados-hardware",
    path: "importados/hardware",
    depth: 2,
    parentId: "4",
    source: "manual",
  }),
  makeCategory({
    id: "6",
    slug: "importados-placas-de-video",
    path: "importados/hardware/placas-de-video",
    depth: 3,
    parentId: "5",
    source: "manual",
  }),
];

describe("category tree integrity", () => {
  it("every node points to its real parent", () => {
    const byId = new Map(tree.map((node) => [node.id, node]));

    for (const node of tree) {
      if (!node.parentId) continue;
      const parent = byId.get(node.parentId);
      expect(parent, `${node.slug} has a parent that does not exist`).toBeDefined();
      expect(node.depth).toBe((parent?.depth ?? 0) + 1);
    }
  });

  it("every path is the parent path plus the logical segment", () => {
    const byId = new Map(tree.map((node) => [node.id, node]));

    for (const node of tree) {
      if (!node.parentId) continue;
      const parent = byId.get(node.parentId)!;
      const rootSlug = parent.path.split("/")[0];
      expect(node.path).toBe(
        `${parent.path}/${logicalSegment(node.slug, rootSlug)}`
      );
    }
  });

  it("the depth matches the number of path segments", () => {
    for (const node of tree) {
      expect(node.depth).toBe(node.path.split("/").length);
    }
  });

  it("buildCategoryTree returns the multilevel shape, not a flat one", () => {
    const roots = buildCategoryTree(tree);

    expect(roots).toHaveLength(2);

    const capelletti = roots.find((node) => node.slug === "capelletti")!;
    expect(capelletti.children).toHaveLength(1);
    expect(capelletti.children[0].slug).toBe("hardware");
    expect(capelletti.children[0].children[0].slug).toBe("placas-de-video");

    const importados = roots.find((node) => node.slug === "importados")!;
    expect(importados.children[0].children[0].slug).toBe(
      "importados-placas-de-video"
    );
  });

  it("orders the siblings by position", () => {
    const ordered = buildCategoryTree([
      ...tree,
      makeCategory({
        id: "7",
        slug: "audio",
        path: "capelletti/audio",
        depth: 2,
        parentId: "1",
        source: "supplier",
        position: 1,
      }),
    ]);

    const capelletti = ordered.find((node) => node.slug === "capelletti")!;
    expect(capelletti.children.map((child) => child.slug)).toEqual([
      "hardware",
      "audio",
    ]);
  });

  it("keeps the two catalogs apart", () => {
    const roots = buildCategoryTree(tree);
    const capellettiSlugs = collect(roots.find((node) => node.slug === "capelletti")!);
    const importedSlugs = collect(roots.find((node) => node.slug === "importados")!);

    expect(capellettiSlugs.every((slug) => !slug.startsWith("importados-"))).toBe(true);
    expect(
      importedSlugs.every(
        (slug) => slug === "importados" || slug.startsWith("importados-")
      )
    ).toBe(true);
    expect(capellettiSlugs.filter((slug) => importedSlugs.includes(slug))).toEqual(
      []
    );
  });
});

function collect(node: Category): string[] {
  const slugs = [node.slug];
  for (const child of (node as { children?: Category[] }).children ?? []) {
    slugs.push(...collect(child));
  }
  return slugs;
}
