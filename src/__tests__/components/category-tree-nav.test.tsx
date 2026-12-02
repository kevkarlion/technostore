import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

import type { Category } from "@/domain/models/category";

/* -------------------------------------------------------------------------- */
/*  Mocks                                                                     */
/* -------------------------------------------------------------------------- */

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

import {
  CategoryDropdown,
  buildNavigationTree,
} from "@/components/ui/category-dropdown";
import { SiteHeader } from "@/components/layout/site-header";

/* -------------------------------------------------------------------------- */
/*  Fixtures                                                                  */
/* -------------------------------------------------------------------------- */

function category(overrides: Partial<Category> & Pick<Category, "id" | "name" | "slug" | "path" | "depth">): Category {
  return {
    parentId: null,
    source: "supplier",
    position: 0,
    isVisible: true,
    deletedAt: null,
    ...overrides,
  };
}

/** Árbol mínimo de los dos catálogos: Capelletti (supplier) e Importados (manual). */
const baseCategories: Category[] = [
  category({ id: "c-root", name: "Capelletti", slug: "capelletti", path: "capelletti", depth: 1, position: 0 }),
  category({ id: "c-hardware", name: "Hardware", slug: "hardware", path: "capelletti/hardware", depth: 2, parentId: "c-root" }),
  category({
    id: "c-gpu",
    name: "Placas de Video",
    slug: "placas-de-video",
    path: "capelletti/hardware/placas-de-video",
    depth: 3,
    parentId: "c-hardware",
  }),
  category({ id: "i-root", name: "Importados", slug: "importados", path: "importados", depth: 1, source: "manual", position: 1 }),
  category({
    id: "i-hardware",
    name: "Hardware importado",
    slug: "importados-hardware",
    path: "importados/hardware",
    depth: 2,
    source: "manual",
    parentId: "i-root",
  }),
  category({
    id: "i-gpu",
    name: "Placas de video importadas",
    slug: "importados-placas-de-video",
    path: "importados/hardware/placas-de-video",
    depth: 3,
    source: "manual",
    parentId: "i-hardware",
  }),
];

/* -------------------------------------------------------------------------- */
/*  Tests                                                                     */
/* -------------------------------------------------------------------------- */

describe("buildNavigationTree — árbol desde la base", () => {
  it("arma las dos raíces de catálogo como entradas de primer nivel", () => {
    const tree = buildNavigationTree(baseCategories);

    expect(tree.map((node) => node.slug)).toEqual(["capelletti", "importados"]);
    expect(tree[0].children.map((node) => node.slug)).toEqual(["hardware"]);
    expect(tree[1].children.map((node) => node.slug)).toEqual(["importados-hardware"]);
  });

  it("incluye una categoría agregada en runtime (sin tocar el código)", () => {
    const runtimeCategory = category({
      id: "c-new",
      name: "Categoría nueva",
      slug: "categoria-nueva",
      path: "capelletti/categoria-nueva",
      depth: 2,
      parentId: "c-root",
      position: 9,
    });

    const tree = buildNavigationTree([...baseCategories, runtimeCategory]);

    expect(tree[0].children.map((node) => node.slug)).toContain("categoria-nueva");
  });

  it("excluye las categorías con soft delete", () => {
    const deleted = category({
      id: "c-deleted",
      name: "Categoría borrada",
      slug: "categoria-borrada",
      path: "capelletti/categoria-borrada",
      depth: 2,
      parentId: "c-root",
      deletedAt: new Date("2024-01-01T00:00:00.000Z"),
    });

    const tree = buildNavigationTree([...baseCategories, deleted]);

    expect(tree.flatMap((node) => node.children).map((node) => node.slug)).not.toContain(
      "categoria-borrada"
    );
  });

  it("excluye el subárbol completo de una categoría borrada (borrado en cascada)", () => {
    const deletedParent = category({
      id: "c-deleted-parent",
      name: "Padre borrado",
      slug: "padre-borrado",
      path: "capelletti/padre-borrado",
      depth: 2,
      parentId: "c-root",
      deletedAt: new Date("2024-01-01T00:00:00.000Z"),
    });
    const child = category({
      id: "c-deleted-child",
      name: "Hijo borrado",
      slug: "hijo-borrado",
      path: "capelletti/padre-borrado/hijo-borrado",
      depth: 3,
      parentId: "c-deleted-parent",
      deletedAt: new Date("2024-01-01T00:00:00.000Z"),
    });

    const tree = buildNavigationTree([...baseCategories, deletedParent, child]);

    const slugs = tree.flatMap((node) => node.children).map((node) => node.slug);
    expect(slugs).not.toContain("padre-borrado");
    expect(slugs).not.toContain("hijo-borrado");
  });
});

describe("CategoryDropdown — navegación desde la base", () => {
  it("muestra las dos raíces de catálogo y sus descendientes", () => {
    render(<CategoryDropdown categories={baseCategories} />);

    expect(screen.getByText("Capelletti")).toBeInTheDocument();
    expect(screen.getByText("Importados")).toBeInTheDocument();
    expect(screen.getByText("Hardware")).toBeInTheDocument();
    expect(screen.getByText("Hardware importado")).toBeInTheDocument();
  });

  it("muestra una categoría agregada en runtime", () => {
    const runtimeCategory = category({
      id: "c-new",
      name: "Categoría nueva",
      slug: "categoria-nueva",
      path: "capelletti/categoria-nueva",
      depth: 2,
      parentId: "c-root",
      position: 9,
    });

    render(<CategoryDropdown categories={[...baseCategories, runtimeCategory]} />);

    expect(screen.getByText("Categoría nueva")).toBeInTheDocument();
  });

  it("no muestra una categoría con soft delete", () => {
    const deleted = category({
      id: "c-deleted",
      name: "Categoría borrada",
      slug: "categoria-borrada",
      path: "capelletti/categoria-borrada",
      depth: 2,
      parentId: "c-root",
      deletedAt: new Date("2024-01-01T00:00:00.000Z"),
    });

    render(<CategoryDropdown categories={[...baseCategories, deleted]} />);

    expect(screen.queryByText("Categoría borrada")).not.toBeInTheDocument();
  });

  it("enlaza a la página de la categoría", () => {
    render(<CategoryDropdown categories={baseCategories} />);

    const link = screen.getByRole("link", { name: "Placas de Video" });
    expect(link).toHaveAttribute("href", "/categorias/placas-de-video");
  });
});

describe("SiteHeader — el navbar consume las categorías de la base", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renderiza las raíces de catálogo que llegan por props", () => {
    render(<SiteHeader categories={baseCategories} />);

    expect(screen.getByText("Capelletti")).toBeInTheDocument();
    expect(screen.getByText("Importados")).toBeInTheDocument();
  });

  it("no renderiza una categoría borrada", () => {
    const deleted = category({
      id: "c-deleted",
      name: "Categoría borrada",
      slug: "categoria-borrada",
      path: "capelletti/categoria-borrada",
      depth: 2,
      parentId: "c-root",
      deletedAt: new Date("2024-01-01T00:00:00.000Z"),
    });

    render(<SiteHeader categories={[...baseCategories, deleted]} />);

    expect(screen.queryByText("Categoría borrada")).not.toBeInTheDocument();
  });
});
