import { describe, it, expect } from "vitest";
import {
  rateForOrigin,
  quoteForOrigin,
  productRate,
} from "@/domain/rates";
import type { ExchangeRateQuote } from "@/lib/exchange-rate-server";

function quote(
  casa: "oficial" | "cripto",
  venta: number,
  frescura: "actualizado" | "desactualizado" | "sin-dato" = "actualizado"
): ExchangeRateQuote {
  return {
    compra: venta - 5,
    venta,
    fecha: "2026-12-02T20:00:00.000Z",
    casa,
    nombre: casa === "cripto" ? "Cripto" : "Oficial",
    frescura,
  };
}

const rates = {
  oficial: quote("oficial", 1645),
  cripto: quote("cripto", 1742.95),
};

describe("rateForOrigin", () => {
  it("a manual product uses the crypto dollar", () => {
    expect(rateForOrigin("manual", rates)).toBe(1742.95);
  });

  it("a supplier product uses the official dollar", () => {
    expect(rateForOrigin("supplier", rates)).toBe(1645);
  });

  it("a product without origin uses the official dollar", () => {
    expect(rateForOrigin(undefined, rates)).toBe(1645);
  });

  it("a manual product NEVER falls back to the official dollar", () => {
    expect(rateForOrigin("manual", { oficial: rates.oficial, cripto: null })).toBeNull();
    expect(rateForOrigin("manual", null)).toBeNull();
    expect(rateForOrigin("manual", undefined)).toBeNull();
  });

  it("a manual product with a stale crypto quote still uses the crypto value", () => {
    const stale = quote("cripto", 1700, "desactualizado");
    expect(rateForOrigin("manual", { oficial: rates.oficial, cripto: stale })).toBe(1700);
  });
});

describe("quoteForOrigin", () => {
  it("returns the quote that applies to the product", () => {
    expect(quoteForOrigin("manual", rates)?.casa).toBe("cripto");
    expect(quoteForOrigin("supplier", rates)?.casa).toBe("oficial");
  });

  it("returns null when there is no quote for the catalog", () => {
    expect(quoteForOrigin("manual", { oficial: rates.oficial, cripto: null })).toBeNull();
  });
});

describe("productRate", () => {
  it("carries the freshness of the applied quote", () => {
    expect(productRate("manual", rates)).toEqual({
      value: 1742.95,
      frescura: "actualizado",
      casa: "cripto",
    });

    const stale = quote("cripto", 1700, "desactualizado");
    expect(productRate("manual", { oficial: rates.oficial, cripto: stale }).frescura).toBe(
      "desactualizado"
    );
  });

  it("reports 'sin-dato' when the catalog has no quote", () => {
    expect(productRate("manual", { oficial: rates.oficial, cripto: null })).toEqual({
      value: null,
      frescura: "sin-dato",
      casa: null,
    });
  });
});
