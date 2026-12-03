"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { RefreshCw, TrendingUp, Loader2, AlertTriangle } from "lucide-react";
import { toast } from "sonner";

interface RateQuote {
  compra: number;
  venta: number;
  fecha: string;
  casa: "oficial" | "cripto";
  nombre: string;
  frescura: "actualizado" | "desactualizado" | "sin-dato";
}

interface RatesPayload {
  oficial: RateQuote | null;
  cripto: RateQuote | null;
  consultedAt: string | null;
}

const FRESHNESS_LABEL: Record<string, string> = {
  actualizado: "actualizado",
  desactualizado: "desactualizado",
  "sin-dato": "sin dato",
};

/**
 * Cotizaciones del dólar que se aplican a cada catálogo.
 *
 * - Capelletti (productos scrapeados) → dólar oficial
 * - Importados (productos manuales)   → dólar cripto
 *
 * La consulta es EN VIVO (no usa el cache de 2h del storefront) y el botón
 * "Actualizar" la fuerza de nuevo.
 */
export function ExchangeRateCard() {
  const [rates, setRates] = useState<RatesPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (live: boolean) => {
    if (live) setRefreshing(true);
    else setLoading(true);
    try {
      const response = await fetch("/api/admin/exchange-rate", {
        cache: "no-store",
      });
      if (!response.ok) throw new Error("Error al obtener las cotizaciones");
      setRates((await response.json()) as RatesPayload);
    } catch (err) {
      console.error("[ExchangeRateCard] Error:", err);
      toast.error("No se pudieron obtener las cotizaciones");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  const format = (quote: RateQuote | null) =>
    quote && quote.venta > 0
      ? `$${quote.venta.toLocaleString("es-AR", {
          maximumFractionDigits: 2,
        })}`
      : "—";

  const consultedAt = rates?.consultedAt
    ? new Date(rates.consultedAt).toLocaleTimeString("es-AR", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : null;

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="rounded-lg bg-[var(--accent)]/10 p-2">
            <TrendingUp className="h-5 w-5 text-[var(--accent)]" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-[var(--foreground)]">
              Cotizaciones del dólar
            </h2>
            <p className="text-xs text-[var(--foreground-muted)]">
              {consultedAt
                ? `Consultado a las ${consultedAt}`
                : "Consultando cotizaciones..."}
            </p>
          </div>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => load(true)}
          disabled={refreshing || loading}
          className="px-3"
        >
          {refreshing ? (
            <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="mr-1.5 h-4 w-4" />
          )}
          Actualizar
        </Button>
      </div>

      {loading ? (
        <p className="mt-3 text-xs text-[var(--foreground-muted)]">
          Cargando cotizaciones...
        </p>
      ) : (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-slate-800 bg-slate-900/40 p-3">
            <p className="text-xs text-[var(--foreground-muted)]">
              Dólar oficial
              <span className="ml-1 text-[10px] uppercase tracking-wide">
                Capelletti
              </span>
            </p>
            <p className="mt-1 text-lg font-bold text-[var(--foreground)]">
              {format(rates?.oficial ?? null)}
            </p>
            {rates?.oficial && (
              <p className="text-[10px] text-[var(--foreground-muted)]">
                {FRESHNESS_LABEL[rates.oficial.frescura] ?? rates.oficial.frescura}
              </p>
            )}
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-900/40 p-3">
            <p className="text-xs text-[var(--foreground-muted)]">
              Dólar cripto
              <span className="ml-1 text-[10px] uppercase tracking-wide">
                Importados
              </span>
            </p>
            <p className="mt-1 text-lg font-bold text-[var(--foreground)]">
              {format(rates?.cripto ?? null)}
            </p>
            {rates?.cripto ? (
              <p className="text-[10px] text-[var(--foreground-muted)]">
                {FRESHNESS_LABEL[rates.cripto.frescura] ?? rates.cripto.frescura}
                {rates.cripto.frescura === "desactualizado" && rates.cripto.fecha
                  ? ` · ${new Date(rates.cripto.fecha).toLocaleString("es-AR")}`
                  : ""}
              </p>
            ) : (
              <p className="text-[10px] text-amber-300">
                Sin cotización cripto: los productos manuales se muestran en USD
              </p>
            )}
          </div>
        </div>
      )}

      {rates?.cripto?.frescura === "desactualizado" && (
        <p className="mt-3 flex items-start gap-2 rounded-lg border border-amber-800/50 bg-amber-950/20 p-2.5 text-[11px] text-amber-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            La cotización cripto no está actualizada: se está usando la última
            conocida. Los productos manuales no se revalúan con el dólar
            oficial.
          </span>
        </p>
      )}
    </div>
  );
}
