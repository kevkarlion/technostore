import { vi, describe, it, expect, beforeEach } from "vitest";

/* -------------------------------------------------------------------------- */
/*  Module-level mocks — vi.hoisted is REQUIRED by Vitest                    */
/* -------------------------------------------------------------------------- */

const mockFindOne = vi.hoisted(() => vi.fn());
const mockFind = vi.hoisted(() => vi.fn());
const mockInsertOne = vi.hoisted(() => vi.fn());
const mockUpdateOne = vi.hoisted(() => vi.fn());
const mockUpdateMany = vi.hoisted(() => vi.fn());
const mockCountDocuments = vi.hoisted(() => vi.fn());
const mockToArray = vi.hoisted(() => vi.fn());

vi.mock("@/config/db", () => ({
  getDb: vi.fn().mockResolvedValue({
    collection: vi.fn().mockReturnValue({
      findOne: mockFindOne,
      find: mockFind,
      insertOne: mockInsertOne,
      updateOne: mockUpdateOne,
      updateMany: mockUpdateMany,
      countDocuments: mockCountDocuments,
      sort: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      toArray: mockToArray,
    }),
  }),
}));

import { productMapper } from "@/domain/mappers/product.mapper";
import { productRepository } from "@/api/repository/product.repository";

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                   */
/* -------------------------------------------------------------------------- */

const PRODUCT_ID = "507f1f77bcf86cd799439011";

function makeDoc(overrides: Record<string, unknown> = {}) {
  return {
    _id: PRODUCT_ID,
    name: "Producto",
    description: "Descripción",
    price: 100,
    costPrice: 80,
    profitMargin: 25,
    currency: "USD",
    stock: 3,
    inStock: true,
    status: "active",
    categories: ["perifericos"],
    imageUrls: [],
    createdAt: new Date("2025-01-01T00:00:00Z"),
    updatedAt: new Date("2025-01-02T00:00:00Z"),
    ...overrides,
  };
}

/* -------------------------------------------------------------------------- */
/*  Mapper                                                                    */
/* -------------------------------------------------------------------------- */

describe("productMapper.toDomain() — origin", () => {
  it("derives origin 'supplier' for documents with an externalId and no origin", () => {
    const product = productMapper.toDomain(
      makeDoc({ externalId: "20029", supplier: "jotakp" }) as any
    );

    expect(product.origin).toBe("supplier");
  });

  it("derives origin 'manual' for documents without externalId and no origin", () => {
    const product = productMapper.toDomain(makeDoc() as any);

    expect(product.origin).toBe("manual");
  });

  it("keeps the stored origin even when it contradicts the externalId", () => {
    const product = productMapper.toDomain(
      makeDoc({ origin: "manual", externalId: null, supplier: "jotakp" }) as any
    );

    expect(product.origin).toBe("manual");
  });
});

describe("productMapper.toResponse() — origin", () => {
  it("exposes origin in the API response", () => {
    const product = productMapper.toDomain(
      makeDoc({ origin: "manual" }) as any
    );

    const response = productMapper.toResponse(product);

    expect(response.origin).toBe("manual");
  });
});

/* -------------------------------------------------------------------------- */
/*  create()                                                                  */
/* -------------------------------------------------------------------------- */

describe("productRepository.create() — origin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertOne.mockResolvedValue({ insertedId: PRODUCT_ID });
    mockFindOne.mockImplementation(async () => makeDoc({ origin: "manual" }));
  });

  it("stores the product with origin 'manual'", async () => {
    await productRepository.create({
      name: "Producto manual",
      description: "Cargado a mano",
      price: 0,
      costPrice: 80,
      profitMargin: 25,
      currency: "USD",
      stock: 2,
      inStock: true,
      status: "draft",
      categories: ["perifericos"],
      imageUrls: [],
    });

    expect(mockInsertOne).toHaveBeenCalledTimes(1);
    const inserted = mockInsertOne.mock.calls[0][0];
    expect(inserted.origin).toBe("manual");
  });

  it("never stores an externalId for a manually created product", async () => {
    await productRepository.create({
      name: "Producto manual",
      price: 0,
      costPrice: 80,
      profitMargin: 25,
      currency: "USD",
      stock: 0,
      inStock: false,
      status: "draft",
      categories: [],
      imageUrls: [],
    });

    const inserted = mockInsertOne.mock.calls[0][0];
    expect(inserted.externalId).toBeUndefined();
    expect(inserted.supplier).toBeUndefined();
  });
});

/* -------------------------------------------------------------------------- */
/*  atomicUpsertByExternalId()                                                */
/* -------------------------------------------------------------------------- */

describe("productRepository.atomicUpsertByExternalId() — origin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertOne.mockResolvedValue({ insertedId: PRODUCT_ID });
    mockUpdateOne.mockResolvedValue({ modifiedCount: 1 });
  });

  it("creates scraped products with origin 'supplier'", async () => {
    // 1ª consulta: el producto no existe. 2ª: el doc ya insertado.
    mockFindOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(makeDoc({ origin: "supplier", externalId: "20029", supplier: "jotakp" }));

    await productRepository.atomicUpsertByExternalId({
      externalId: "20029",
      supplier: "jotakp",
      name: "Teclado Genius",
      price: 6.22,
      currency: "USD",
      stock: 1,
      imageUrls: [],
      categories: ["teclados-perifericos"],
      attributes: [],
    });

    const inserted = mockInsertOne.mock.calls[0][0];
    expect(inserted.origin).toBe("supplier");
  });

  it("backfills origin 'supplier' on an existing scraped product", async () => {
    mockFindOne
      .mockResolvedValueOnce(makeDoc({ externalId: "20029", supplier: "jotakp" }))
      .mockResolvedValueOnce(makeDoc({ externalId: "20029", supplier: "jotakp", origin: "supplier" }));

    const result = await productRepository.atomicUpsertByExternalId({
      externalId: "20029",
      supplier: "jotakp",
      name: "Teclado Genius",
      price: 6.22,
      currency: "USD",
      stock: 1,
      imageUrls: [],
      categories: ["teclados-perifericos"],
      attributes: [],
    });

    const updateCall = mockUpdateOne.mock.calls.find(
      ([, update]: [unknown, Record<string, unknown>]) =>
        update.$set && (update.$set as Record<string, unknown>).origin
    );
    expect(updateCall).toBeDefined();
    expect(
      (updateCall![1] as Record<string, any>).$set.origin
    ).toBe("supplier");
    expect(result.product.origin).toBe("supplier");
  });
});

/* -------------------------------------------------------------------------- */
/*  isManualProduct()                                                         */
/* -------------------------------------------------------------------------- */

describe("productRepository.isManualProduct() — origin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns true for an explicit manual product, even if it carries a supplier", async () => {
    mockFindOne.mockResolvedValue(
      makeDoc({ origin: "manual", externalId: null, supplier: "jotakp" })
    );

    await expect(
      productRepository.isManualProduct(PRODUCT_ID)
    ).resolves.toBe(true);
  });

  it("returns false for an explicit supplier product", async () => {
    mockFindOne.mockResolvedValue(
      makeDoc({ origin: "supplier", externalId: "20029", supplier: "jotakp" })
    );

    await expect(
      productRepository.isManualProduct(PRODUCT_ID)
    ).resolves.toBe(false);
  });

  it("falls back to the absence of externalId for legacy documents", async () => {
    mockFindOne.mockResolvedValue(makeDoc());

    await expect(
      productRepository.isManualProduct(PRODUCT_ID)
    ).resolves.toBe(true);
  });
});

/* -------------------------------------------------------------------------- */
/*  markDiscontinued()                                                        */
/* -------------------------------------------------------------------------- */

describe("productRepository.markDiscontinued() — origin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateMany.mockResolvedValue({ modifiedCount: 0 });
  });

  it("only marks supplier-origin products as discontinued", async () => {
    await productRepository.markDiscontinued("jotakp", ["20029"]);

    const [filter] = mockUpdateMany.mock.calls[0];
    const serialized = JSON.stringify(filter);

    expect(serialized).toContain("supplier");
    expect(serialized).not.toContain("manual");
  });
});
