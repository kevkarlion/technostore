import { NextResponse } from "next/server";
import { getExchangeRatesServer } from "@/lib/exchange-rate-server";

export async function GET() {
  const rates = await getExchangeRatesServer();

  if (!rates.oficial) {
    return NextResponse.json(
      {
        compra: 0,
        venta: 0,
        fecha: new Date().toISOString(),
        moneda: "USD",
        casa: "oficial",
        nombre: "Banco Nación",
        oficial: null,
        cripto: rates.cripto,
        consultedAt: rates.consultedAt,
      },
      { status: 503 }
    );
  }

  return NextResponse.json(
    {
      // La forma actual (cotizacion oficial) se mantiene para no romper a
      // los consumidores existentes.
      compra: rates.oficial.compra,
      venta: rates.oficial.venta,
      fecha: rates.oficial.fecha,
      moneda: "USD",
      casa: "oficial",
      nombre: rates.oficial.nombre ?? "Banco Nación",
      // Las dos cotizaciones, para que cada producto use la de su catalogo.
      oficial: rates.oficial,
      cripto: rates.cripto,
      consultedAt: rates.consultedAt,
    },
    {
      status: rates.oficial.venta > 0 ? 200 : 503,
      headers: {
        "Cache-Control": "public, max-age=3600, s-maxage=7200",
      },
    }
  );
}
