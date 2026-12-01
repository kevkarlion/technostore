# Explicit product origin (manual vs supplier) + separate admin management

Los productos del catálogo llegan de dos fuentes: el scrapeo de la web de Cappelletti (jotakp) y la carga manual desde el admin. Hoy el origen es implícito (solo la ausencia de `externalId`/`supplier`), lo que ya rompió datos reales. Este trabajo agrega un origen explícito, lo separa en el admin y blinda el backfill.

## Specs

- **S1** — "tenemos los productos del scrapeo de la web capeleti. pero tambien tenemos productos que se cargan manualmente": el modelo de producto debe distinguir de forma explícita el producto scrapeado del producto cargado a mano.
- **S2** — `origin: "manual" | "jotakp"   (nuevo, con backfill)`: el producto tiene un campo de origen nuevo, persistido, con backfill de los documentos ya existentes.
- **S3** — `[Todos] [Manual] [Scraped]   (filtro)`: el listado de productos del admin filtra por origen.
- **S4** — `card: badge "Manual" / "Cappelletti"`: cada producto del listado del admin muestra un badge con su origen.
- **S5** — "Efecto: borrar un scrapeado sigue siendo reversible (vuelve en el scrape); borrar un manual queda marcado como irreversible en el confirm.": el confirmación de borrado del admin distingue el producto manual (irreversible) del scrapeado.
- **S6** — Backfill: los documentos existentes quedan con su origen calculado; la creación manual escribe el origen manual; el upsert del scraper escribe el origen del proveedor.
- **S7** — "Origen explícito + gestión separada en el admin": el origen es un dato de primera clase, no una inferencia.

## Tasks

- **T1** — (S1, S2, S6, S7) Origen en el dominio: tipo `origin`, campo en el modelo, DTO de respuesta, mapper con default por `externalId`, `create()` writes manual, `atomicUpsertByExternalId()` writes supplier. Route: inline, test-first. Commit: `feat(product): add explicit origin field to product model`.
- **T2** — (S3) Filtro por origen en el listado: `origin` en `ListProductsParams`, en `findPaginated` y en el query param de `/api/products`. Route: inline, test-first. Commit: `23bba20` `feat(product): add explicit origin field to products`.
- **T3** — (S6) Backfill de `origin` sobre la colección `products` + índice por origen. Route: inline (script), commit: pendiente.
- **T4** — (S3, S4, S5) Admin: tabs de filtro por origen, badge por origen, confirmación de borrado que marca el producto manual como irreversible. Route: inline, test-first. Commit: pendiente.
- **T5** — (S1..S7) Tests de la unidad (mapper, repository, controller, admin) y documentación del origen. Route: inline. Commit: pendiente.

## Log

- **L1** — "debemos trabajar en lo siguiente. tenemos los productos del scrapeo de la web capeleti. pero tambien tenemos productos que se cargan manualmente. necesito que veamos eso"
- **L2** — Auditoría sobre la base `ecommerce`: 4157 productos = 4118 scrapeados (`externalId` + `supplier: "jotakp"`) + 39 manuales (38 `active`, 1 `discontinued`). `supplier`: jotakp 4119, null 38.
- **L3** — Decisión del usuario: "Origen explícito + gestión separada en el admin" (opción 1 de 4), con el preview `origin: "manual" | "jotakp" (nuevo, con backfill)`, `[Todos] [Manual] [Scraped] (filtro)`, `card: badge "Manual" / "Cappelletti"`.
- **L4** — Desviación documentada del valor del enum: se implementa `origin: "manual" | "supplier"` en vez de `"manual" | "jotakp"`, porque el nombre del proveedor se deriva de `SUPPLIER_URL` (`src/lib/scraper/config.ts`) y no puede hardcodearse en el dominio. La identidad del proveedor sigue en el campo `supplier` ya existente. El badge renderiza "Cappelletti" para el proveedor jotakp, según S4.
- **L5** — Dato huérfano detectado: `Teclado USB Genius IA KB-100XP (31310050401)` tiene `supplier: "jotakp"` y `externalId: null`; `markDiscontinued` lo matcheaba (su `externalId: null` no entra en el `$nin`) y lo marcó discontinuado, mientras `isManualProduct()` lo trata como manual. Además duplica el slug del scrapeado real (`externalId: 20029`). Con `origin` explícito y `markDiscontinued` acotado al origen del proveedor, queda fuera del borrado automático; la limpieza del duplicado la decide el usuario desde el admin.
- **L6** — Fuera de alcance de este trabajo (queda reportado): `DELETE /api/products` → `deleteAll()` borra también los productos manuales; los 38 manuales activos tienen `inStock: false` y el front muestra "Out of stock" en `app/(main)/productos/[slug]/product-gallery.tsx`; los manuales no tienen `attributes` (specs vacías) ni `brand` en 12 de 39.
- **L7** — Corte de slice: `23bba20` (572 líneas autorales, T1+T2) es la primera unidad de trabajo; el resto de la feature (backfill, admin, tests/docs) va en commits separados.
- **L8** — Estado de la suite al cerrar T1+T2: 194/195 tests en verde. El fallo de `src/__tests__/components/AdminMargins.test.tsx` ("Margen medio (15-30%)") es preexistente en `main` (verificado con `git stash`). El error de tipos `src/components/layout/progressive-navbar.tsx(267,14): TS17008` también es preexistente.
