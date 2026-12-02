import { describe, it, expect, vi } from "vitest";
import type { Collection, Document } from "mongodb";
import { markCategoryProductsDiscontinued } from "@/lib/scraper/mark-discontinued";

/**
 * La baja automática de productos por categoría es la ruta que más puede
 * tocar un producto cargado a mano: por eso se aísla en una función testeable.
 */

function createCollection(existing: Document[]) {
  const find = vi.fn().mockReturnValue({
    toArray: vi.fn().mockResolvedValue(existing),
  });
  const updateMany = vi.fn().mockResolvedValue({ modifiedCount: 1 });
  return {
    collection: { find, updateMany } as unknown as Collection<Document>,
    find,
    updateMany,
  };
}

describe("markCategoryProductsDiscontinued", () => {
  it("da de baja al producto del proveedor que ya no aparece", async () => {
    const { collection, updateMany } = createCollection([
      { externalId: "20029", origin: "supplier" },
    ]);

    const count = await markCategoryProductsDiscontinued(
      collection,
      "jotakp",
      "teclados-perifericos",
      []
    );

    expect(count).toBe(1);
    const [filter] = updateMany.mock.calls[0];
    expect(filter.externalId).toEqual({ $in: ["20029"] });
  });

  it("no da de baja al producto que sí apareció en el scrapeo", async () => {
    const { collection, updateMany } = createCollection([
      { externalId: "20029", origin: "supplier" },
    ]);

    const count = await markCategoryProductsDiscontinued(
      collection,
      "jotakp",
      "teclados-perifericos",
      ["20029"]
    );

    expect(count).toBe(0);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("nunca da de baja un producto cargado a mano", async () => {
    const { collection, find, updateMany } = createCollection([
      { externalId: null, origin: "manual", supplier: "jotakp" },
    ]);

    await markCategoryProductsDiscontinued(
      collection,
      "jotakp",
      "teclados-perifericos",
      []
    );

    // El filtro de búsqueda exige origen proveedor
    const [filter] = find.mock.calls[0];
    expect(JSON.stringify(filter)).toContain("supplier");
    expect(JSON.stringify(filter)).not.toContain("manual");

    // Y un externalId ausente nunca entra en la lista de dados de baja
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("exige origen proveedor tanto al buscar como al actualizar", async () => {
    const { collection, find, updateMany } = createCollection([
      { externalId: "20029", origin: "supplier" },
    ]);

    await markCategoryProductsDiscontinued(
      collection,
      "jotakp",
      "teclados-perifericos",
      []
    );

    const [findFilter] = find.mock.calls[0];
    const [updateFilter] = updateMany.mock.calls[0];
    for (const filter of [findFilter, updateFilter]) {
      expect(filter.$or[0]).toEqual({ origin: "supplier" });
      expect(filter.$or[1]).toEqual({
        origin: { $exists: false },
        externalId: { $exists: true, $ne: null },
      });
    }
  });
});
