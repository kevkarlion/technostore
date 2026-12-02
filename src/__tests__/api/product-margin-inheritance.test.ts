import { afterEach, describe, expect, it, vi } from "vitest";
import { productService } from "@/api/services/product.service";
import { productRepository } from "@/api/repository/product.repository";
import { categoryRepository } from "@/api/repository/category.repository";
import type { Category } from "@/domain/models/category";
import type { CreateProductDTO } from "@/domain/dto/product.dto";

function category(overrides: Partial<Category>): Category {
  return {
    id: "category",
    name: "Categoría",
    slug: "categoria",
    path: "importados/categoria",
    depth: 2,
    source: "manual",
    position: 0,
    isVisible: true,
    ...overrides,
  };
}

describe("productService margin inheritance", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("inherits the margin from the nearest ancestor that defines one", async () => {
    const leaf = category({
      id: "leaf",
      slug: "importados-placa",
      parentId: "parent",
      path: "importados/hardware/placa",
      depth: 3,
    });
    const parent = category({
      id: "parent",
      name: "Hardware",
      slug: "importados-hardware",
      parentId: "root",
      path: "importados/hardware",
      depth: 2,
      defaultProfitMargin: 18,
    });
    const root = category({
      id: "root",
      name: "Importados",
      slug: "importados",
      parentId: null,
      path: "importados",
      depth: 1,
      defaultProfitMargin: 25,
    });

    vi.spyOn(categoryRepository, "findBySlug").mockResolvedValue(leaf);
    vi.spyOn(categoryRepository, "findById").mockImplementation(async (id) => {
      if (id === "parent") return parent;
      if (id === "root") return root;
      return null;
    });
    const create = vi.spyOn(productRepository, "create").mockResolvedValue({} as never);

    await productService.createProduct({
      name: "Producto manual",
      costPrice: 100,
      categories: ["importados-placa"],
    } as CreateProductDTO);

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ profitMargin: 18 })
    );
  });

  it("does not inherit a margin when no selected ancestor defines one", async () => {
    const leaf = category({
      id: "leaf",
      slug: "sin-margen",
      parentId: null,
      path: "importados/sin-margen",
    });

    vi.spyOn(categoryRepository, "findBySlug").mockResolvedValue(leaf);
    vi.spyOn(categoryRepository, "findById").mockResolvedValue(null);
    const create = vi.spyOn(productRepository, "create").mockResolvedValue({} as never);

    await productService.createProduct({
      name: "Producto manual",
      costPrice: 100,
      categories: ["sin-margen"],
    } as CreateProductDTO);

    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0]).not.toHaveProperty("profitMargin");
  });
});
