import { describe, it, expect, vi, beforeEach } from "vitest";

/* -------------------------------------------------------------------------- */
/*  Mocks                                                                     */
/* -------------------------------------------------------------------------- */

const mockFind = vi.hoisted(() => vi.fn());
const mockToArray = vi.hoisted(() => vi.fn());

vi.mock("@/config/db", () => ({
  getDb: vi.fn().mockResolvedValue({
    collection: vi.fn().mockReturnValue({
      find: mockFind,
    }),
  }),
}));

const mockRates = vi.hoisted(() => vi.fn());

vi.mock("@/lib/exchange-rate-server", () => ({
  getExchangeRatesServer: mockRates,
}));

import { toPresentationProduct } from "@/domain/mappers/product-to-presentation";
import { productMapper } from "@/domain/mappers/product.mapper";
import { enrichItemsWithCostPrice } from "@/lib/enrich-cost-price";
import type { Product } from "@/domain/models/product";

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                   */
/* -------------------------------------------------------------------------- */

const rates = {
  oficial: {
    compra: 1600,
    venta: 1645,
    fecha: "2026-12-02T18:00:00.000Z",
    casa: "oficial" as const,
    nombre: "Oficial",
    frescura: "actualizado" as const,
  },
  cripto: {
    compra: 1740,
    venta: 1742.95,
    fecha: "2026-12-02T20:00:00.000Z",
    casa: "cripto" as const,
    nombre: "Cripto",
    frescura: "actualizado" as const,
  },
  consultedAt: "2026-12-02T21:00:00.000Z",
};

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: "507f1f77bcf86cd799439011",
    name: "Producto",
    price: 100,
    costPrice: 80,
    profitMargin: 25,
    currency: "USD",
    stock: 3,
    inStock: true,
    status: "active",
    categories: ["importados-hardware"],
    imageUrls: [],
    origin: "manual",
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
    ...overrides,
  } as Product;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRates.mockResolvedValue(rates);
});

/* -------------------------------------------------------------------------- */
/*  Mapper                                                                    */
/* -------------------------------------------------------------------------- */

describe("toPresentationProduct — precio segun el origen", () => {
  it("un producto manual se valua con el dolar cripto", () => {
    const product = toPresentationProduct(makeProduct({ origin: "manual" }), rates);

    expect(product.priceARS).toBe(100 * 1742.95);
    expect(product.origin).toBe("manual");
  });

  it("un producto scrapeado se valua con el dolar oficial", () => {
    const product = toPresentationProduct(makeProduct({ origin: "supplier" }), rates);

    expect(product.priceARS).toBe(100 * 1645);
  });

  it("un producto manual sin cotizacion cripto conserva el precio en USD", () => {
    const product = toPresentationProduct(makeProduct({ origin: "manual" }), {
      ...rates,
      cripto: null,
    });

    expect(product.priceARS).toBeUndefined();
  });

  it("un producto scrapeado sin cotizacion conserva el precio en USD", () => {
    const product = toPresentationProduct(makeProduct({ origin: "supplier" }), {
      ...rates,
      oficial: null,
    });

    expect(product.priceARS).toBeUndefined();
  });

  it("acepta un numero suelto como la tasa oficial (compatibilidad)", () => {
    const product = toPresentationProduct(makeProduct({ origin: "supplier" }), 1645);

    expect(product.priceARS).toBe(100 * 1645);
  });
});

/* -------------------------------------------------------------------------- */
/*  Pedidos: costo y margen                                                   */
/* -------------------------------------------------------------------------- */

describe("enrichItemsWithCostPrice — tasa por producto", () => {
  beforeEach(() => {
    mockFind.mockReturnValue({
      project: () => ({ toArray: mockToArray }),
      toArray: mockToArray,
    });
  });

  it("un item manual se convierte con la cripto y uno scrapeado con la oficial", async () => {
    mockToArray.mockResolvedValue([
      { _id: "507f1f77bcf86cd799439011", costPrice: 1000, profitMargin: 50, origin: "manual" },
      { _id: "507f1f77bcf86cd799439012", costPrice: 1000, profitMargin: 50, origin: "supplier" },
    ]);

    const items = await enrichItemsWithCostPrice([
      {
        productId: "507f1f77bcf86cd799439011",
        productName: "Manual",
        quantity: 1,
        unitPrice: 1742.95 * 100,
      } as any,
      {
        productId: "507f1f77bcf86cd799439012",
        productName: "Supplier",
        quantity: 1,
        unitPrice: 1645 * 100,
      } as any,
    ]);

    // El item manual vuelve a USD con la cripto (100) y el scrapeado con la
    // oficial (100).
    expect(items[0].unitPriceUsd).toBe(100);
    expect(items[1].unitPriceUsd).toBe(100);
    expect(items[0].costPriceArs).toBe(Math.round(1000 * 1742.95 * 100) / 100);
    expect(items[1].costPriceArs).toBe(Math.round(1000 * 1645 * 100) / 100);
  });

describe("productMapper.toResponse — precio en pesos", () => {
  it("un producto manual lleva el precio final en pesos con la cripto", () => {
    const response = productMapper.toResponse(makeProduct({ origin: "manual", price: 100 }), rates);

    expect(response.price).toBe(100); // el precio del producto es USD
    expect(response.currency).toBe("USD");
    expect(response.priceARS).toBe(100 * 1742.95);
    expect(response.rateHouse).toBe("cripto");
    expect(response.rateFreshness).toBe("actualizado");
    expect(response.rateMissing).toBeNull();
  });

  it("un producto scrapeado lleva el precio final en pesos con la oficial", () => {
    const response = productMapper.toResponse(makeProduct({ origin: "supplier", price: 100 }), rates);

    expect(response.priceARS).toBe(100 * 1645);
    expect(response.rateHouse).toBe("oficial");
  });

  it("sin cotizacion cripto, un producto manual no muestra precio en pesos", () => {
    const response = productMapper.toResponse(makeProduct({ origin: "manual", price: 100 }), {
      ...rates,
      cripto: null,
    });

    expect(response.priceARS).toBeUndefined();
    expect(response.rateApplied).toBeNull();
    expect(response.rateMissing).toBe("Dólar cripto");
  });
});

});
