import { vi, describe, it, expect, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/* -------------------------------------------------------------------------- */
/*  Mocks                                                                     */
/* -------------------------------------------------------------------------- */

const mockFind = vi.hoisted(() => vi.fn());
const mockCountDocuments = vi.hoisted(() => vi.fn());
const mockToArray = vi.hoisted(() => vi.fn());

vi.mock("@/config/db", () => ({
  getDb: vi.fn().mockResolvedValue({
    collection: vi.fn().mockReturnValue({
      find: mockFind,
      countDocuments: mockCountDocuments,
      sort: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      toArray: mockToArray,
    }),
  }),
}));

const mockListProducts = vi.hoisted(() => vi.fn());

vi.mock("@/api/services/product.service", () => ({
  productService: { listProducts: mockListProducts },
}));

import { productRepository } from "@/api/repository/product.repository";
import { productController } from "@/api/controllers/product.controller";

/* -------------------------------------------------------------------------- */
/*  Repository — filtro por origen                                           */
/* -------------------------------------------------------------------------- */

function lastFindFilter(): Record<string, any> {
  return mockFind.mock.calls[mockFind.mock.calls.length - 1][0];
}

describe("productRepository.findPaginated() — filtro por origen", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFind.mockReturnThis();
    mockToArray.mockResolvedValue([]);
    mockCountDocuments.mockResolvedValue(0);
  });

  it("sin filtro de origen devuelve todos los estados permitidos", async () => {
    await productRepository.findPaginated({ page: 1, limit: 10 });

    const filter = lastFindFilter();
    expect(filter.status).toBe("active");
    expect(filter.$and).toBeUndefined();
  });

  it("filtra por origen 'manual'", async () => {
    await productRepository.findPaginated({ page: 1, limit: 10, origin: "manual" });

    const filter = lastFindFilter();
    expect(filter.$and).toBeDefined();
    expect(JSON.stringify(filter.$and)).toContain("manual");
  });

  it("filtra por origen 'supplier'", async () => {
    await productRepository.findPaginated({ page: 1, limit: 10, origin: "supplier" });

    const filter = lastFindFilter();
    expect(JSON.stringify(filter.$and)).toContain("supplier");
  });

  it("el origen 'all' no agrega condiciones", async () => {
    await productRepository.findPaginated({ page: 1, limit: 10, origin: "all" });

    expect(lastFindFilter().$and).toBeUndefined();
  });

  it("combina la búsqueda con el filtro de origen sin pisarse", async () => {
    await productRepository.findPaginated({
      page: 1,
      limit: 10,
      search: "teclado",
      origin: "manual",
    });

    const filter = lastFindFilter();
    expect(filter.$and).toHaveLength(2);
    const serialized = JSON.stringify(filter.$and);
    expect(serialized).toContain("teclado");
    expect(serialized).toContain("manual");
  });
});

/* -------------------------------------------------------------------------- */
/*  Controller — query param                                                  */
/* -------------------------------------------------------------------------- */

function request(query: string) {
  return new NextRequest(new URL(`http://localhost/api/products?${query}`));
}

describe("productController.list() — param origin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListProducts.mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      limit: 10,
      totalPages: 0,
    });
  });

  it("propaga origin al service", async () => {
    await productController.list(request("origin=manual"));

    expect(mockListProducts).toHaveBeenCalledWith(
      expect.objectContaining({ origin: "manual" })
    );
  });

  it("propaga origin=supplier al service", async () => {
    await productController.list(request("origin=supplier"));

    expect(mockListProducts).toHaveBeenCalledWith(
      expect.objectContaining({ origin: "supplier" })
    );
  });

  it("sin param origin no filtra", async () => {
    await productController.list(request(""));

    expect(mockListProducts).toHaveBeenCalledWith(
      expect.objectContaining({ origin: undefined })
    );
  });

  it("rechaza un origin desconocido", async () => {
    await expect(productController.list(request("origin=otro"))).rejects.toThrow(
      /Invalid query params/i
    );
    expect(mockListProducts).not.toHaveBeenCalled();
  });
});
