import { NextRequest, NextResponse } from "next/server";
import { getExchangeRatesServer } from "@/lib/exchange-rate-server";
import { requireAdmin } from "@/lib/auth/admin-authorization";

/**
 * Cotizaciones EN VIVO para el admin.
 *
 * A diferencia de /api/exchange-rate (que cachea 2 horas para el storefront),
 * este endpoint saltea el cache y consulta al proveedor en el momento, para
 * que el admin vea el estado real de las dos cotizaciones.
 *
 * Si el proveedor falla, responde 200 con el respaldo (la ultima cripto
 * conocida, marcada como desactualizada) para que el admin vea el estado y
 * no una pagina de error.
 */
export async function GET(req: NextRequest) {
  const authorization = await requireAdmin(req);
  if (!authorization.ok) return authorization.response;

  const rates = await getExchangeRatesServer({ force: true });

  return NextResponse.json(
    {
      oficial: rates.oficial,
      cripto: rates.cripto,
      consultedAt: rates.consultedAt,
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
