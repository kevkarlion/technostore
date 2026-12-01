import type { Collection, Document } from "mongodb";
import { SUPPLIER_ORIGIN_FILTER } from "@/domain/product-origin";

/**
 * Marca como discontinuados los productos del proveedor de una categoría que
 * ya no aparecen en el scrapeo.
 *
 * Reglas:
 * - Solo se consideran documentos DEL PROVEEDOR (origin "supplier"); los
 *   productos cargados a mano nunca se dan de baja automáticamente.
 * - Un `externalId` ausente o null no identifica a ningún producto: sin él el
 *   scraper no podría volver a crearlo, así que no se da de baja.
 */
export async function markCategoryProductsDiscontinued(
  productsCollection: Collection<Document>,
  supplier: string,
  categoryId: string,
  seenExternalIds: string[]
): Promise<number> {
  const existingProducts = await productsCollection
    .find({
      supplier,
      categories: categoryId,
      status: "active",
      $or: SUPPLIER_ORIGIN_FILTER,
    })
    .toArray();

  const existingIds = existingProducts
    .map((product) => product.externalId as string | undefined)
    .filter((id): id is string => !!id);

  const disappearedIds = existingIds.filter(
    (id) => !seenExternalIds.includes(id)
  );

  if (disappearedIds.length === 0) {
    return 0;
  }

  const result = await productsCollection.updateMany(
    {
      supplier,
      externalId: { $in: disappearedIds },
      categories: categoryId,
      $or: SUPPLIER_ORIGIN_FILTER,
    },
    {
      $set: {
        status: "discontinued",
        discontinuedAt: new Date(),
      },
    }
  );

  return result.modifiedCount;
}
