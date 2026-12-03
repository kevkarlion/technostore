import { describe, it, expect, vi, beforeEach } from "vitest";

/* -------------------------------------------------------------------------- */
/*  Mocks                                                                     */
/* -------------------------------------------------------------------------- */

const mockFindOne = vi.hoisted(() => vi.fn());
const mockUpdateOne = vi.hoisted(() => vi.fn());
const mockCollection = vi.hoisted(() => vi.fn());

vi.mock("@/config/db", () => ({
  getDb: vi.fn().mockResolvedValue({
    collection: mockCollection,
  }),
}));

import { quoteToNumber } from "@/lib/exchange-rate-server";

/**
 * El modulo cachea en memoria, asi que cada test carga una instancia nueva
 * (vi.resetModules + import dinamico).
 */
async function loadRatesModule() {
  vi.resetModules();
  return await import("@/lib/exchange-rate-server");
}

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                   */
/* -------------------------------------------------------------------------- */

function payload(overrides: Record<string, unknown> = {}) {
  return [
    {
      casa: "oficial",
      nombre: "Oficial",
      compra: 1600,
      venta: 1645,
      fechaActualizacion: "2026-12-02T18:00:00.000Z",
      ...overrides,
    },
    {
      casa: "cripto",
      nombre: "Cripto",
      compra: 1740,
      venta: 1742.95,
      fechaActualizacion: "2026-12-02T20:30:00.000Z",
    },
  ];
}

function stubUpstream(body: unknown, ok = true) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok,
      status: ok ? 200 : 500,
      json: () => Promise.resolve(body),
    })
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
  mockCollection.mockReturnValue({
    findOne: mockFindOne,
    updateOne: mockUpdateOne,
  });
  mockFindOne.mockResolvedValue(null);
  mockUpdateOne.mockResolvedValue({ upsertedCount: 1 });
});

describe("getExchangeRatesServer", () => {
  it("extrae las dos casas de una sola consulta", async () => {
    stubUpstream(payload());
    mockFindOne.mockResolvedValue(null);

    const { getExchangeRatesServer } = await loadRatesModule();
    const rates = await getExchangeRatesServer({ force: true });

    expect(rates.oficial).toMatchObject({
      casa: "oficial",
      venta: 1645,
      frescura: "actualizado",
    });
    expect(rates.cripto).toMatchObject({
      casa: "cripto",
      venta: 1742.95,
      frescura: "actualizado",
    });
    expect(rates.consultedAt).toBeTruthy();
    // Una sola request al proveedor.
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("persiste la cripto buena para el respaldo", async () => {
    stubUpstream(payload());

    const { getExchangeRatesServer } = await loadRatesModule();
    await getExchangeRatesServer({ force: true });

    expect(mockUpdateOne).toHaveBeenCalledTimes(1);
    const [, update] = mockUpdateOne.mock.calls[0];
    expect(update.$set).toMatchObject({ venta: 1742.95, nombre: "Cripto" });
    expect(update.$set.guardadoAt).toBeTruthy();
  });

  it("usa la cripto persistida cuando el proveedor no manda la casa cripto", async () => {
    // El proveedor responde, pero sin la casa "cripto".
    stubUpstream([
      {
        casa: "oficial",
        nombre: "Oficial",
        compra: 1600,
        venta: 1645,
        fechaActualizacion: "2026-12-02T18:00:00.000Z",
      },
    ]);
    mockFindOne.mockResolvedValue({
      compra: 1700,
      venta: 1710.5,
      fecha: "2026-12-02T15:00:00.000Z",
      nombre: "Cripto",
      guardadoAt: "2026-12-02T15:00:00.000Z",
    });

    const { getExchangeRatesServer } = await loadRatesModule();
    const rates = await getExchangeRatesServer({ force: true });

    expect(rates.cripto).toMatchObject({
      casa: "cripto",
      venta: 1710.5,
      frescura: "desactualizado",
    });
    expect(rates.oficial?.frescura).toBe("actualizado");
  });

  it("deja la cripto en null cuando nunca se obtuvo una", async () => {
    stubUpstream([
      {
        casa: "oficial",
        nombre: "Oficial",
        compra: 1600,
        venta: 1645,
        fechaActualizacion: "2026-12-02T18:00:00.000Z",
      },
    ]);
    mockFindOne.mockResolvedValue(null);

    const { getExchangeRatesServer } = await loadRatesModule();
    const rates = await getExchangeRatesServer({ force: true });

    expect(rates.cripto).toBeNull();
    expect(rates.oficial?.venta).toBe(1645);
  });

  it("ignora una cotizacion con venta invalida", async () => {
    stubUpstream([
      {
        casa: "oficial",
        nombre: "Oficial",
        compra: 1600,
        venta: 0,
        fechaActualizacion: "2026-12-02T18:00:00.000Z",
      },
      {
        casa: "cripto",
        nombre: "Cripto",
        compra: 0,
        venta: 0,
        fechaActualizacion: "2026-12-02T20:30:00.000Z",
      },
    ]);
    mockFindOne.mockResolvedValue(null);

    const { getExchangeRatesServer } = await loadRatesModule();
    const rates = await getExchangeRatesServer({ force: true });

    expect(rates.oficial).toBeNull();
    expect(rates.cripto).toBeNull();
    // Una cotizacion invalida no se persiste.
    expect(mockUpdateOne).not.toHaveBeenCalled();
  });

  it("sirve la cotizacion oficial del cache cuando el proveedor falla", async () => {
    stubUpstream(payload());

    const { getExchangeRatesServer } = await loadRatesModule();
    const first = await getExchangeRatesServer({ force: true });
    expect(first.oficial?.venta).toBe(1645);

    // Segundo intento con el proveedor caido: la oficial del cache, la
    // cripto del respaldo persistido.
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status: 500, json: () => Promise.resolve(null) })
    );
    mockFindOne.mockResolvedValue({
      compra: 1700,
      venta: 1710.5,
      fecha: "2026-12-02T15:00:00.000Z",
      nombre: "Cripto",
      guardadoAt: "2026-12-02T15:00:00.000Z",
    });

    const second = await getExchangeRatesServer({ force: true });

    expect(second.oficial?.venta).toBe(1645);
    expect(second.oficial?.frescura).toBe("desactualizado");
    expect(second.cripto?.frescura).toBe("desactualizado");
  });
});

describe("quoteToNumber", () => {
  it("devuelve la venta cuando la cotizacion es usable", () => {
    expect(
      quoteToNumber({
        compra: 1740,
        venta: 1742.95,
        fecha: "2026-12-02",
        casa: "cripto",
        nombre: "Cripto",
        frescura: "actualizado",
      })
    ).toBe(1742.95);
  });

  it("devuelve null si no hay cotizacion o no es usable", () => {
    expect(quoteToNumber(null)).toBeNull();
    expect(
      quoteToNumber({
        compra: 0,
        venta: 0,
        fecha: "2026-12-02",
        casa: "cripto",
        nombre: "Cripto",
        frescura: "sin-dato",
      })
    ).toBeNull();
  });
});
