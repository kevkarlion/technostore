import { describe, it, expect } from "vitest";
import {
  MANUAL_ORIGIN_FILTER,
  SUPPLIER_ORIGIN_FILTER,
  resolveOrigin,
} from "@/domain/product-origin";

/**
 * Reglas de origen compartidas por el repository y por el scraper.
 * Estas condiciones son la garantía de que un producto cargado a mano nunca
 * es dado de baja ni reescrito por el scrapeo del proveedor.
 */

describe("SUPPLIER_ORIGIN_FILTER", () => {
  it("matchea los documentos con origin 'supplier'", () => {
    expect(SUPPLIER_ORIGIN_FILTER[0]).toEqual({ origin: "supplier" });
  });

  it("cubre los documentos previos al backfill solo con un externalId real", () => {
    expect(SUPPLIER_ORIGIN_FILTER[1]).toEqual({
      origin: { $exists: false },
      externalId: { $exists: true, $ne: null },
    });
  });

  it("nunca matchea un documento marcado como manual", () => {
    expect(JSON.stringify(SUPPLIER_ORIGIN_FILTER)).not.toContain('"manual"');
  });
});

describe("MANUAL_ORIGIN_FILTER", () => {
  it("matchea los documentos con origin 'manual'", () => {
    expect(MANUAL_ORIGIN_FILTER[0]).toEqual({ origin: "manual" });
  });

  it("cubre los documentos previos al backfill sin externalId real", () => {
    expect(MANUAL_ORIGIN_FILTER[1]).toEqual({
      origin: { $exists: false },
      externalId: { $in: [null] },
    });
  });

  it("nunca matchea un documento marcado como supplier", () => {
    expect(JSON.stringify(MANUAL_ORIGIN_FILTER)).not.toContain('"supplier"');
  });
});

describe("resolveOrigin", () => {
  it("respeta el origin almacenado", () => {
    expect(resolveOrigin({ origin: "manual", externalId: "20029" })).toBe("manual");
    expect(resolveOrigin({ origin: "supplier" })).toBe("supplier");
  });

  it("deduce supplier a partir del externalId en documentos legacy", () => {
    expect(resolveOrigin({ externalId: "20029" })).toBe("supplier");
  });

  it("deduce manual en documentos legacy sin externalId", () => {
    expect(resolveOrigin({})).toBe("manual");
    expect(resolveOrigin({ externalId: undefined })).toBe("manual");
  });
});
