import type { ProductOrigin } from "./models/product";
import type {
  ExchangeRateQuote,
  RateFreshness,
} from "@/lib/exchange-rate-server";

/**
 * La tasa que se aplica a cada producto depende de su catálogo:
 *
 * - `manual`   → catálogo Importados → dólar CRIPTO
 * - `supplier` → catálogo Capelletti → dólar OFICIAL
 *
 * Un producto manual NUNCA se valúa con la oficial: si no hay cotización
 * cripto, el producto queda sin conversión (se muestra su precio base en USD).
 */
export interface RateBundle {
  oficial?: ExchangeRateQuote | null;
  cripto?: ExchangeRateQuote | null;
}

export interface ProductRate {
  /** El valor de la tasa, o null si no hay cotización para ese catálogo */
  value: number | null;
  /** La frescura de la cotización aplicada */
  frescura: RateFreshness;
  /** La casa de la cotización aplicada */
  casa: "oficial" | "cripto" | null;
}

const SIN_DATO: ProductRate = {
  value: null,
  frescura: "sin-dato",
  casa: null,
};

/**
 * La cotización que corresponde a un producto según su origen.
 */
export function quoteForOrigin(
  origin: ProductOrigin | undefined,
  rates: RateBundle | null | undefined
): ExchangeRateQuote | null {
  if (!rates) return null;
  return origin === "manual" ? rates.cripto ?? null : rates.oficial ?? null;
}

/**
 * El valor de la tasa que corresponde a un producto según su origen.
 */
export function rateForOrigin(
  origin: ProductOrigin | undefined,
  rates: RateBundle | null | undefined
): number | null {
  const quote = quoteForOrigin(origin, rates);
  if (!quote) return null;
  if (!Number.isFinite(quote.venta) || quote.venta <= 0) return null;
  return quote.venta;
}

/**
 * La tasa con su estado de frescura, para poder mostrarla en el admin.
 */
export function productRate(
  origin: ProductOrigin | undefined,
  rates: RateBundle | null | undefined
): ProductRate {
  const quote = quoteForOrigin(origin, rates);
  if (!quote) return SIN_DATO;
  return {
    value:
      Number.isFinite(quote.venta) && quote.venta > 0 ? quote.venta : null,
    frescura: quote.frescura ?? "sin-dato",
    casa: quote.casa ?? null,
  };
}
