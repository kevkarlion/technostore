import { getDb } from "@/config/db";
import { ObjectId } from "mongodb";
import type { OrderItem } from "@/domain/models/order";
import { getExchangeRatesServer } from "@/lib/exchange-rate-server";
import { rateForOrigin } from "@/domain/rates";

/**
 * Tasa usada solo cuando no hay ninguna cotizacion disponible (ni la del
 * catalogo del producto). No se usa la oficial para un producto manual:
 * si no hay cripto, el costo y el margen quedan estimados con esta referencia.
 */
const DEFAULT_FALLBACK_RATE = 1400;

/**
 * Enriched order item with both USD and ARS values for accounting
 */
export interface EnrichedOrderItem extends OrderItem {
  costPriceUsd: number | null;
  costPriceArs: number | null;
  unitPriceUsd: number | null;
  unitPriceArs: number | null;
  gainUsd: number | null;
  gainArs: number | null;
  marginPct: number | null;
}

/**
 * Enriches order items with cost price and calculates profit in both currencies.
 */
export async function enrichItemsWithCostPrice(
  items: OrderItem[]
): Promise<EnrichedOrderItem[]> {
  const productIds = items
    .map((item) => item.productId)
    .filter((id): id is string => !!id);

  if (productIds.length === 0) return items as EnrichedOrderItem[];

  try {
    const db = await getDb();
    const products = await db
      .collection("products")
      .find({ _id: { $in: productIds.map((id) => new ObjectId(id)) } })
      .project({ costPrice: 1, profitMargin: 1, origin: 1 })
      .toArray();

    // Cada producto se valuia con la tasa de SU catalogo: los manuales con el
    // dolar cripto y los scrapeados con el oficial. El costo y el margen se
    // calculan con la misma tasa que el precio de venta.
    const rates = await getExchangeRatesServer();

    const productMap = new Map(
      products.map((p: any) => [
        p._id.toString(), 
        { costPrice: p.costPrice, profitMargin: p.profitMargin, origin: p.origin }
      ])
    );

    return items.map((item) => {
      const product = item.productId ? productMap.get(item.productId) : undefined;
      const costPriceUsd = item.costPrice ?? product?.costPrice ?? null;
      const exchangeRate =
        rateForOrigin(product?.origin, rates) ?? DEFAULT_FALLBACK_RATE;

      const unitPriceArs = item.unitPrice ?? 0;
      const unitPriceUsd = unitPriceArs > 0 ? unitPriceArs / exchangeRate : 0;
      
      const costPriceArs = costPriceUsd != null 
        ? Math.round(costPriceUsd * exchangeRate * 100) / 100 
        : null;
      
      let gainUsd: number | null = null;
      let gainArs: number | null = null;
      let marginPct: number | null = null;
      
      if (costPriceUsd != null && costPriceUsd > 0 && unitPriceUsd > 0) {
        gainUsd = Math.round((unitPriceUsd - costPriceUsd) * 100) / 100;
        gainArs = Math.round((unitPriceArs - costPriceArs) * 100) / 100;
        // Markup sobre costo (no margen sobre venta):
        // markup% = (venta - costo) / costo * 100
        // El profitMargin del producto es markup target, pero acá se muestra el realizado
        marginPct = Math.round(((unitPriceUsd - costPriceUsd) / costPriceUsd) * 10000) / 100;
      }

      return {
        ...item,
        costPriceUsd,
        costPriceArs,
        unitPriceUsd,
        unitPriceArs,
        gainUsd,
        gainArs,
        marginPct,
      };
    });
  } catch (err) {
    console.error("[enrich-cost-price] Failed to fetch cost prices:", err);
    return items as EnrichedOrderItem[];
  }
}