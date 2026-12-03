// ---------------------------------------------------------------------------
// Client-side singleton cache para las cotizaciones del dolar
//
// La app usa dos cotizaciones: la oficial (productos scrapeados) y la del
// mercado cripto (productos manuales). El servidor expone las dos en
// /api/exchange-rate; el cliente las cachea 30 minutos.
// ---------------------------------------------------------------------------

export interface ExchangeRate {
  compra: number;
  venta: number;
  fecha: string;
  moneda: string;
  casa: string;
  nombre: string;
}

export type RateFreshness = "actualizado" | "desactualizado" | "sin-dato";

export interface ExchangeRateQuote {
  compra: number;
  venta: number;
  fecha: string;
  casa: "oficial" | "cripto";
  nombre: string;
  frescura: RateFreshness;
}

export interface ExchangeRates {
  oficial: ExchangeRateQuote | null;
  cripto: ExchangeRateQuote | null;
  consultedAt: string | null;
}

let cachedRate: ExchangeRate | null = null;
let cachedRates: ExchangeRates | null = null;
let cacheExpiresAt = 0;
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 min en cliente

/**
 * Obtiene las dos cotizaciones desde la API interna.
 * Hace cache singleton para no saturar requests.
 */
export async function getExchangeRates(): Promise<ExchangeRates | null> {
  const now = Date.now();

  if (cachedRates && now < cacheExpiresAt) {
    return cachedRates;
  }

  try {
    const res = await fetch("/api/exchange-rate", {
      // Evita cache HTTP del browser para tener datos frescos
      cache: "no-store",
    });

    if (!res.ok) {
      // Si el server no tiene la oficial (503) pero puede devolver el
      // respaldo, se sigue intentando leer el body.
      const data = await res.json().catch(() => null);
      if (data?.oficial || data?.cripto) {
        cachedRates = {
          oficial: data.oficial ?? null,
          cripto: data.cripto ?? null,
          consultedAt: data.consultedAt ?? null,
        };
        cacheExpiresAt = now + CACHE_TTL_MS;
        return cachedRates;
      }
      return cachedRates;
    }

    const data = await res.json();
    cachedRate = data;
    cachedRates = {
      oficial: data.oficial ?? null,
      cripto: data.cripto ?? null,
      consultedAt: data.consultedAt ?? null,
    };
    cacheExpiresAt = now + CACHE_TTL_MS;

    return cachedRates;
  } catch {
    // Si hay cache vencido, devolverlo antes de fallar
    return cachedRates;
  }
}

/**
 * Obtiene la cotizacion oficial del dia desde la API interna.
 * Hace cache singleton para no saturar requests.
 */
export async function getExchangeRate(): Promise<ExchangeRate | null> {
  const now = Date.now();

  if (cachedRate && now < cacheExpiresAt) {
    return cachedRate;
  }

  const rates = await getExchangeRates();
  if (!rates?.oficial) return cachedRate;

  return {
    compra: rates.oficial.compra,
    venta: rates.oficial.venta,
    fecha: rates.oficial.fecha,
    moneda: "USD",
    casa: "oficial",
    nombre: rates.oficial.nombre,
  };
}

/**
 * Convierte un monto en USD a ARS usando la cotizacion indicada.
 * Si no hay rate disponible, devuelve el monto original.
 */
export function usdToArs(usdAmount: number, rate: number | null): number {
  if (!rate || rate <= 0) return usdAmount;
  return usdAmount * rate;
}

/**
 * Formatea un monto en ARS con el locale argentino.
 */
export function formatARS(amount: number): string {
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}
