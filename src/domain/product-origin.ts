import type { ProductOrigin } from "./models/product";

/**
 * Reglas de origen del producto, compartidas por las rutas de escritura.
 *
 * El origen es un campo explícito (`origin`). Los productos manuales se crean
 * desde el admin y los del proveedor entran por el scrapeo; ningún camino de
 * escritura puede dejar un documento sin origen.
 */

/**
 * Condición MongoDB que matchea documentos DEL PROVEEDOR.
 *
 * El segundo branch cubre los documentos anteriores al backfill (sin `origin`):
 * solo cuenta un `externalId` real, nunca null ni ausente.
 */
export const SUPPLIER_ORIGIN_FILTER: Record<string, unknown>[] = [
  { origin: "supplier" },
  { origin: { $exists: false }, externalId: { $exists: true, $ne: null } },
];

/**
 * Condición MongoDB que matchea documentos CARGADOS A MANO.
 *
 * El segundo branch cubre los documentos anteriores al backfill: sin `origin`
 * y con `externalId` ausente o null.
 */
export const MANUAL_ORIGIN_FILTER: Record<string, unknown>[] = [
  { origin: "manual" },
  { origin: { $exists: false }, externalId: { $in: [null] } },
];

/**
 * Resuelve el origen de un documento.
 *
 * El `origin` almacenado manda. Para documentos anteriores al backfill se
 * deduce del `externalId`: con externalId viene del proveedor, sin externalId
 * fue cargado a mano.
 */
export function resolveOrigin(doc: {
  origin?: ProductOrigin;
  externalId?: string;
}): ProductOrigin {
  if (doc.origin === "manual" || doc.origin === "supplier") {
    return doc.origin;
  }
  return doc.externalId ? "supplier" : "manual";
}
