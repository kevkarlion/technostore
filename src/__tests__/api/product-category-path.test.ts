import { vi, describe, it, expect, beforeEach } from "vitest";

/* -------------------------------------------------------------------------- */
/*  Mocks — base de datos                                                     */
/* -------------------------------------------------------------------------- */

const mockGetDb = vi.hoisted(() => vi.fn());

vi.mock("@/config/db", () => ({
  getDb: mockGetDb,
}));

import { productRepository } from "@/api/repository/product.repository";

/* -------------------------------------------------------------------------- */
/*  Fixtures                                                                  */
/* -------------------------------------------------------------------------- */

/** Categorías de los dos catálogos (path materializado). */
const categoryFixtures = [
  { slug: "capelletti", path: "capelletti", deletedAt: null },
  { slug: "hardware", path: "capelletti/hardware", deletedAt: null },
  { slug: "placas-de-video", path: "capelletti/hardware/placas-de-video", deletedAt: null },
  // Hermano que empieza igual que "hardware" pero NO es descendiente.
  { slug: "hardware-x", path: "capelletti/hardware-x", deletedAt: null },
  { slug: "importados", path: "importados", deletedAt: null },
  { slug: "importados-hardware", path: "importados/hardware", deletedAt: null },
  {
    slug: "importados-placas-de-video",
    path: "importados/hardware/placas-de-video",
    deletedAt: null,
  },
  // Categoría borrada (soft delete): no debe entrar en la resolución.
  { slug: "borrada", path: "capelletti/borrada", deletedAt: new Date("2024-01-01") },
];

const productFixtures = [
  { _id: "p1", name: "Placa de video", categories: ["placas-de-video"], price: 100 },
  { _id: "p2", name: "Placa importada", categories: ["importados-placas-de-video"], price: 200 },
];

let productsFindFilter: Record<string, any> | null = null;
let productsCountFilter: Record<string, any> | null = null;
let aggregatePipeline: any[] | null = null;
let categoriesFindFilter: Record<string, any> | null = null;

function cursor(docs: any[]) {
  const chain: any = {
    project: () => chain,
    sort: () => chain,
    skip: () => chain,
    limit: () => chain,
    toArray: async () => docs,
  };
  return chain;
}

/** Aplica el filtro de path (regex) y de soft delete de la colección de categorías. */
function matchCategory(doc: (typeof categoryFixtures)[number], filter: Record<string, any>) {
  if (filter.path?.$regex && !new RegExp(filter.path.$regex).test(doc.path)) {
    return false;
  }
  if (filter.deletedAt === null && doc.deletedAt) {
    return false;
  }
  return true;
}

beforeEach(() => {
  vi.clearAllMocks();
  productsFindFilter = null;
  productsCountFilter = null;
  aggregatePipeline = null;
  categoriesFindFilter = null;

  mockGetDb.mockResolvedValue({
    collection: vi.fn((name: string) => {
      if (name === "categories") {
        return {
          find: vi.fn((filter: Record<string, any>) => {
            categoriesFindFilter = filter;
            return cursor(categoryFixtures.filter((doc) => matchCategory(doc, filter)));
          }),
        };
      }
      return {
        find: vi.fn((filter: Record<string, any>) => {
          productsFindFilter = filter;
          return cursor(productFixtures);
        }),
        countDocuments: vi.fn(async (filter: Record<string, any>) => {
          productsCountFilter = filter;
          return productFixtures.length;
        }),
        aggregate: vi.fn((pipeline: any[]) => {
          aggregatePipeline = pipeline;
          return cursor([]);
        }),
      };
    }),
  });
});

/* -------------------------------------------------------------------------- */
/*  Repositorio — productos de un nodo y de sus descendientes                */
/* -------------------------------------------------------------------------- */

describe("productRepository.findByCategoryPath()", () => {
  it("resuelve el nodo y sus descendientes con el path materializado", async () => {
    await productRepository.findByCategoryPath("capelletti/hardware", { page: 1, limit: 20 });

    expect(categoriesFindFilter).toEqual({
      path: { $regex: "^capelletti/hardware(/|$)" },
      deletedAt: null,
    });
  });

  it("lista los productos del nodo y de sus descendientes", async () => {
    await productRepository.findByCategoryPath("capelletti/hardware", { page: 1, limit: 20 });

    expect(productsFindFilter).toEqual({
      categories: { $in: ["hardware", "placas-de-video"] },
      status: "active",
    });
  });

  it("no incluye hermanos que comparten el prefijo del path", async () => {
    await productRepository.findByCategoryPath("capelletti/hardware", { page: 1, limit: 20 });

    expect(productsFindFilter?.categories.$in).not.toContain("hardware-x");
  });

  it("excluye las categorías con soft delete", async () => {
    await productRepository.findByCategoryPath("capelletti", { page: 1, limit: 20 });

    expect(productsFindFilter?.categories.$in).not.toContain("borrada");
  });

  it("mantiene la paginación", async () => {
    await productRepository.findByCategoryPath("capelletti/hardware", { page: 3, limit: 5 });

    const result = await productRepository.findByCategoryPath("capelletti/hardware", {
      page: 3,
      limit: 5,
    });
    expect(result.page).toBe(3);
    expect(result.limit).toBe(5);
  });

  it("aplica el filtro de precio y de marca sobre el mismo subárbol", async () => {
    await productRepository.findByCategoryPath("capelletti/hardware", {
      page: 1,
      limit: 20,
      filters: { priceMin: 10, priceMax: 500, brands: ["Asus"] },
    });

    expect(productsFindFilter).toEqual({
      categories: { $in: ["hardware", "placas-de-video"] },
      status: "active",
      price: { $gte: 10, $lte: 500 },
      $or: [{ name: /Asus/i }],
    });
  });

  it("devuelve vacío cuando la categoría no existe", async () => {
    const result = await productRepository.findByCategoryPath("capelletti/no-existe", {
      page: 1,
      limit: 20,
    });

    expect(result.items).toEqual([]);
    expect(result.total).toBe(0);
    expect(productsFindFilter).toBeNull();
  });
});

describe("productRepository — los catálogos no se mezclan", () => {
  it("el subárbol de Capelletti no incluye slugs importados", async () => {
    await productRepository.findByCategoryPath("capelletti/hardware", { page: 1, limit: 20 });

    const slugs: string[] = productsFindFilter?.categories.$in ?? [];
    expect(slugs).toEqual(["hardware", "placas-de-video"]);
    expect(slugs).not.toContain("importados-hardware");
    expect(slugs).not.toContain("importados-placas-de-video");
  });

  it("el subárbol de Importados no incluye slugs de Capelletti", async () => {
    await productRepository.findByCategoryPath("importados/hardware", { page: 1, limit: 20 });

    const slugs: string[] = productsFindFilter?.categories.$in ?? [];
    expect(slugs).toEqual(["importados-hardware", "importados-placas-de-video"]);
    expect(slugs).not.toContain("hardware");
    expect(slugs).not.toContain("placas-de-video");
  });

  it("la raíz de un catálogo sólo alcanza a su propio catálogo", async () => {
    await productRepository.findByCategoryPath("importados", { page: 1, limit: 20 });

    const slugs: string[] = productsFindFilter?.categories.$in ?? [];
    expect(slugs).toContain("importados-placas-de-video");
    expect(slugs).not.toContain("placas-de-video");
  });
});

describe("productRepository — precio y marcas del subárbol", () => {
  it("el rango de precio cubre el nodo y sus descendientes", async () => {
    await productRepository.getPriceRangeByCategoryPath("capelletti/hardware");

    expect(aggregatePipeline?.[0]).toEqual({
      $match: {
        categories: { $in: ["hardware", "placas-de-video"] },
        status: "active",
      },
    });
  });

  it("las marcas cubren el nodo y sus descendientes", async () => {
    await productRepository.getBrandsByCategoryPath("importados/hardware");

    expect(aggregatePipeline?.[0]).toEqual({
      $match: {
        categories: { $in: ["importados-hardware", "importados-placas-de-video"] },
        status: "active",
        brand: { $exists: true, $ne: null },
      },
    });
  });
});

/* -------------------------------------------------------------------------- */
/*  Comportamiento existente preservado                                        */
/* -------------------------------------------------------------------------- */

describe("productRepository — los métodos por slug exacto no cambian", () => {
  it("findByCategorySlugFiltered sigue filtrando por el slug exacto", async () => {
    await productRepository.findByCategorySlugFiltered("placas-de-video", 1, 20, {
      priceMin: 10,
      priceMax: 500,
      brands: ["Asus"],
    });

    expect(productsFindFilter).toEqual({
      categories: "placas-de-video",
      status: "active",
      price: { $gte: 10, $lte: 500 },
      $or: [{ name: /Asus/i }],
    });
  });

  it("getPriceRangeByCategory sigue usando el slug exacto", async () => {
    await productRepository.getPriceRangeByCategory("placas-de-video");

    expect(aggregatePipeline?.[0]).toEqual({
      $match: { categories: "placas-de-video", status: "active" },
    });
  });

  it("getBrandsByCategory sigue usando el slug exacto", async () => {
    await productRepository.getBrandsByCategory("placas-de-video");

    expect(aggregatePipeline?.[0]).toEqual({
      $match: {
        categories: "placas-de-video",
        status: "active",
        brand: { $exists: true, $ne: null },
      },
    });
  });
});

/* -------------------------------------------------------------------------- */
/*  Página de categoría                                                       */
/* -------------------------------------------------------------------------- */

const mockFindBySlug = vi.hoisted(() => vi.fn());
const mockFindChildren = vi.hoisted(() => vi.fn());
const mockFindAll = vi.hoisted(() => vi.fn());
const mockFindByCategoryPath = vi.hoisted(() => vi.fn());
const mockGetPriceRangeByCategoryPath = vi.hoisted(() => vi.fn());
const mockGetBrandsByCategoryPath = vi.hoisted(() => vi.fn());

vi.mock("@/api/repository/category.repository", () => ({
  categoryRepository: {
    findBySlug: mockFindBySlug,
    findChildren: mockFindChildren,
    findAll: mockFindAll,
  },
}));

vi.mock("@/lib/exchange-rate-server", () => ({
  getExchangeRateServer: vi.fn().mockResolvedValue({ venta: 1000 }),
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

function dbProduct(id: string, name: string, categories: string[]) {
  return {
    id,
    name,
    categories,
    price: 100,
    costPrice: 80,
    profitMargin: 25,
    inStock: true,
    status: "active",
  };
}

async function renderCategoryPage(slug: string, searchParams: Record<string, string> = {}) {
  const { default: CategoryPage } = await import(
    "../../../app/(main)/categorias/[slug]/page"
  );
  return (await CategoryPage({
    params: Promise.resolve({ slug }),
    searchParams: Promise.resolve(searchParams),
  })) as any;
}

describe("Página de categoría — productos del nodo y de sus descendientes", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // El repositorio de productos se mockea sólo para la página (la página se
    // importa dinámicamente, así que el mock no afecta a los tests del
    // repositorio de más arriba).
    vi.doMock("@/api/repository/product.repository", () => ({
      productRepository: {
        findByCategoryPath: mockFindByCategoryPath,
        getPriceRangeByCategoryPath: mockGetPriceRangeByCategoryPath,
        getBrandsByCategoryPath: mockGetBrandsByCategoryPath,
      },
    }));

    mockFindBySlug.mockResolvedValue({
      id: "c-hardware",
      name: "Hardware",
      slug: "hardware",
      path: "capelletti/hardware",
      depth: 2,
      source: "supplier",
      position: 0,
      isVisible: true,
      deletedAt: null,
    });
    mockFindChildren.mockResolvedValue([]);
    mockFindAll.mockResolvedValue([]);
    mockGetPriceRangeByCategoryPath.mockResolvedValue({ min: 10, max: 500 });
    mockGetBrandsByCategoryPath.mockResolvedValue([]);
    mockFindByCategoryPath.mockResolvedValue({
      items: [
        dbProduct("p1", "Placa de video", ["placas-de-video"]),
        dbProduct("p2", "Notebook", ["notebooks"]),
      ],
      total: 2,
      page: 1,
      limit: 20,
      totalPages: 1,
    });
  });

  it("pide el listado por path (nodo + descendientes), no por slug exacto", async () => {
    await renderCategoryPage("hardware");

    expect(mockFindByCategoryPath).toHaveBeenCalledWith(
      "capelletti/hardware",
      expect.objectContaining({ page: 1, limit: 20 })
    );
  });

  it("lista los productos del nodo y de sus descendientes", async () => {
    const element = await renderCategoryPage("hardware");

    expect(element.props.products).toHaveLength(2);
    expect(element.props.result.total).toBe(2);
  });

  it("muestra también las subcategorías del nodo", async () => {
    mockFindChildren.mockResolvedValue([
      { id: "c-gpu", name: "Placas de Video", slug: "placas-de-video" },
    ]);

    const element = await renderCategoryPage("hardware");

    expect(element.props.subcategories).toEqual([
      { id: "c-gpu", name: "Placas de Video", slug: "placas-de-video" },
    ]);
  });

  it("el precio y las marcas se calculan sobre el subárbol", async () => {
    const element = await renderCategoryPage("hardware");

    expect(mockGetPriceRangeByCategoryPath).toHaveBeenCalledWith("capelletti/hardware");
    expect(mockGetBrandsByCategoryPath).toHaveBeenCalledWith("capelletti/hardware");
    expect(element.props.priceRange).toEqual({ min: 10, max: 500 });
  });

  it("propaga los filtros de la URL al listado", async () => {
    await renderCategoryPage("hardware", { priceMin: "50", brands: "Asus,Logitech" });

    expect(mockFindByCategoryPath).toHaveBeenCalledWith(
      "capelletti/hardware",
      expect.objectContaining({
        filters: { priceMin: 50, priceMax: undefined, brands: ["Asus", "Logitech"] },
      })
    );
  });

  it("devuelve 404 cuando la categoría no existe", async () => {
    mockFindBySlug.mockResolvedValue(null);

    await expect(renderCategoryPage("no-existe")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockFindByCategoryPath).not.toHaveBeenCalled();
  });
});
