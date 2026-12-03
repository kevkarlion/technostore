// ---------------------------------------------------------------------------
// Server-side exchange rate fetching
// Llama directo a dolarapi.com — sin HTTP auto-referencial
//
// La app maneja DOS cotizaciones del dolar:
//   - oficial: la del Banco Nación (dolarapi casa "oficial")
//   - cripto:  la del mercado cripto (dolarapi casa "cripto")
//
// Los productos scrapeados se valuan con la oficial y los manuales con la
// cripto: la tasa se elige por el `origin` del producto.
//
// La cripto tiene una cadena de respaldo (S19) que NUNCA cae a la oficial:
//   1) cripto fresca del payload      -> "actualizado"
//   2) ultima cripto buena persistida -> "desactualizado"
//   3) nunca se obtuvo una cripto    -> null ("sin-dato")
// ---------------------------------------------------------------------------

export interface ExchangeRate {
  compra: number;
  venta: number;
  fecha: string;
}

export type RateFreshness = "actualizado" | "desactualizado" | "sin-dato";

export type RateHouse = "oficial" | "cripto";

export interface ExchangeRateQuote {
  compra: number;
  venta: number;
  fecha: string;
  /** "oficial" | "cripto" */
  casa: RateHouse;
  nombre: string;
  /** Estado de la cotización: fresca, con respaldo, o sin dato */
  frescura: RateFreshness;
}

export interface ExchangeRates {
  oficial: ExchangeRateQuote | null;
  cripto: ExchangeRateQuote | null;
  /** Momento de la ultima consulta exitosa al proveedor */
  consultedAt: string | null;
}

const RATE_COLLECTION = "exchange_rates";
const CRYPTO_RATE_KEY = "cripto";

/**
 * Devuelve el valor de venta de una cotización, o null si no es usable.
 */
export function quoteToNumber(quote: ExchangeRateQuote | null): number | null {
  if (!quote) return null;
  if (!Number.isFinite(quote.venta) || quote.venta <= 0) return null;
  return quote.venta;
}

// ---------------------------------------------------------------------------
// Cache en memoria del lado servidor
// ---------------------------------------------------------------------------
let cachedRates: ExchangeRates | null = null;
let cacheExpiresAt = 0;
const CACHE_TTL_MS = 2 * 60 * 60 * 1000; // 2 horas

// ---------------------------------------------------------------------------
// Persistencia de la ultima cripto buena (sobrevive reinicios y deploys)
// ---------------------------------------------------------------------------
interface PersistedQuote {
  compra: number;
  venta: number;
  fecha: string;
  nombre: string;
  guardadoAt: string;
}

async function readPersistedCryptoQuote(): Promise<PersistedQuote | null> {
  try {
    const { getDb } = await import("@/config/db");
    const db = await getDb();
    const doc = await db
      .collection(RATE_COLLECTION)
      .findOne({ _id: CRYPTO_RATE_KEY });
    if (!doc) return null;
    const quote = doc as unknown as PersistedQuote;
    if (!Number.isFinite(quote.venta) || quote.venta <= 0) return null;
    return quote;
  } catch (err) {
    // La persistencia es un respaldo: si falla, la cotizacion sigue sirviendo.
    console.error("[ExchangeRate] Could not read the persisted crypto quote:", err);
    return null;
  }
}

async function persistCryptoQuote(quote: ExchangeRateQuote): Promise<void> {
  try {
    const { getDb } = await import("@/config/db");
    const db = await getDb();
    await db.collection(RATE_COLLECTION).updateOne(
      { _id: CRYPTO_RATE_KEY },
      {
        $set: {
          compra: quote.compra,
          venta: quote.venta,
          fecha: quote.fecha,
          nombre: quote.nombre,
          guardadoAt: new Date().toISOString(),
        },
      },
      { upsert: true }
    );
  } catch (err) {
    console.error("[ExchangeRate] Could not persist the crypto quote:", err);
  }
}

function isUsableQuote(quote: { compra?: number; venta?: number }): boolean {
  return (
    Number.isFinite(quote.venta) &&
    (quote.venta as number) > 0 &&
    Number.isFinite(quote.compra) &&
    (quote.compra as number) > 0
  );
}

/**
 * Obtiene las dos cotizaciones (oficial y cripto) desde dolarapi.com.
 *
 * Una sola request al proveedor; las dos casas salen de la misma respuesta.
 * El cache en memoria dura 2 horas; `force` lo saltea (lo usa el endpoint
 * admin que consulta en vivo).
 */
export async function getExchangeRatesServer(options?: {
  force?: boolean;
}): Promise<ExchangeRates> {
  const now = Date.now();

  if (!options?.force && cachedRates && now < cacheExpiresAt) {
    return cachedRates;
  }

  let oficial: ExchangeRateQuote | null = null;
  let cripto: ExchangeRateQuote | null = null;
  let consultedAt: string | null = null;

  try {
    const res = await fetch("https://dolarapi.com/v1/dolares", {
      next: { revalidate: 7200 }, // 2h para ISR
    });

    if (!res.ok) throw new Error(`dolarapi responded ${res.status}`);

    const data = await res.json();

    const rawOficial = data.find(
      (d: { casa: string }) => d.casa === "oficial"
    );
    if (rawOficial && isUsableQuote(rawOficial)) {
      oficial = {
        compra: rawOficial.compra,
        venta: rawOficial.venta,
        fecha: rawOficial.fechaActualizacion,
        casa: "oficial",
        nombre: rawOficial.nombre ?? "Oficial",
        frescura: "actualizado",
      };
    }

    const rawCripto = data.find((d: { casa: string }) => d.casa === "cripto");
    if (rawCripto && isUsableQuote(rawCripto)) {
      cripto = {
        compra: rawCripto.compra,
        venta: rawCripto.venta,
        fecha: rawCripto.fechaActualizacion,
        casa: "cripto",
        nombre: rawCripto.nombre ?? "Cripto",
        frescura: "actualizado",
      };
      // La ultima cripto buena se persiste para el respaldo.
      await persistCryptoQuote(cripto);
    }

    consultedAt = new Date().toISOString();
  } catch (err) {
    console.error("[ExchangeRate] Error fetching rates:", err);
  }

  // La oficial cae en el cache en memoria (como siempre).
  if (!oficial && cachedRates?.oficial) {
    oficial = { ...cachedRates.oficial, frescura: "desactualizado" };
  }

  // La cripto cae en la ultima cripto buena persistida.
  if (!cripto) {
    const persisted = await readPersistedCryptoQuote();
    if (persisted) {
      cripto = {
        compra: persisted.compra,
        venta: persisted.venta,
        fecha: persisted.fecha,
        casa: "cripto",
        nombre: persisted.nombre,
        frescura: "desactualizado",
      };
    }
  }

  const rates: ExchangeRates = { oficial, cripto, consultedAt };

  // Solo se cachea el estado con la oficial resuelta: una cripto ausente
  // tiene que poder reintentarse en la proxima consulta.
  if (oficial) {
    cachedRates = rates;
    cacheExpiresAt = now + CACHE_TTL_MS;
  }

  return rates;
}

/**
 * Obtiene la cotizacion oficial del dolar desde dolarapi.com.
 * Usa cache en memoria del lado servidor (2hs).
 * Puede llamarse desde Server Components RSC o API Routes.
 */
export async function getExchangeRateServer(): Promise<ExchangeRate | null> {
  const rates = await getExchangeRatesServer();
  if (!rates.oficial) return null;

  return {
    compra: rates.oficial.compra,
    venta: rates.oficial.venta,
    fecha: rates.oficial.fecha,
  };
}

/**
 * Obtiene la cotizacion del dolar cripto (con su respaldo persistido).
 * Nunca devuelve la oficial: si no hay cripto, devuelve null.
 */
export async function getCryptoRateServer(): Promise<ExchangeRate | null> {
  const rates = await getExchangeRatesServer();
  if (!rates.cripto) return null;

  return {
    compra: rates.cripto.compra,
    venta: rates.cripto.venta,
    fecha: rates.cripto.fecha,
  };
}
