# Category catalogs: two roots (Capelletti / Importados) with a multilevel tree

Reorganize the category system into two root catalogs — **Capelletti** (products from the supplier scrape) and **Importados** (products loaded by hand) — with a multilevel tree, full admin management (create / edit / move / reorder / soft delete) and a schema prepared for differentiated catalogs (own pricing, margins and delivery times) without rewriting the database.

Branch: `feat/category-catalogs` (stacked on `feat/product-origin`, which owns the product `origin` field this work depends on).

- **S12** — Sección "Categorías" en `/admin`: `AdminCategories` conectada al `AdminSection`, al sidebar y al sync de URL. La rama **Capelletti** se muestra como gestionada por el scraper (solo lectura, con aviso); en **Importados** se pueden crear, renombrar, mover, reordenar, dar de baja y restaurar **hijos** (nivel 1) y **nietos** (nivel 2).
- **S13** — Creación rápida desde el formulario de Producto: dentro del `CategoryDropdown` hay un "+ Nueva categoría / subcategoría" con un mini-form de **nombre** y **padre** (raíz `Importados` → crea un hijo; un hijo existente → crea un nieto). Valida nombres duplicados bajo el mismo padre, el backend genera el slug `importados-...`, se recarga el árbol y la nueva queda seleccionada.
- **S14** — Asignación hijo + nieto: al seleccionar un nieto (`Importados > Hardware > Placas de video`) el producto queda vinculado al nieto **y** a su hijo padre, igual que los productos de Capelletti guardan `["notebooks","computadoras"]`, para que aparezca filtrando por cualquiera de los dos.
- **S15** — Aviso de visibilidad: se permite asignar categorías de `Importados` a productos nuevos o editados, con un aviso claro en el formulario de que esos productos todavía no se verán en las categorías del storefront hasta que publiquemos la navegación de catálogos.

- **S16** — La app obtiene **dos** cotizaciones de la misma fuente (dolarapi `/v1/dolares`): `oficial` (Banco Nación) y `cripto`. Un solo fetch, las dos casas.
- **S17** — La tasa se elige por el `origin` del producto: `supplier` → dólar oficial, `manual` → dólar cripto. Aplica al precio de venta, al costo y al margen, con una sola tasa por producto.
- **S18** — Un endpoint admin-only trae las cotizaciones **en vivo** (sin el cache de 2h) y el admin las ve en una tarjeta en la sección Productos, con a qué catálogo aplica cada una, la hora de la consulta y un botón "Actualizar".
- **S19** — Cadena de respaldo de la cripto, **sin caer nunca a la oficial** para un producto manual: (1) cripto fresca → "actualizado"; (2) la última cripto conocida **persistida en la base** → "desactualizado" con su hora; (3) nunca se obtuvo una cripto → el producto queda en USD (su valor base) y el admin ve el aviso.

## Specs

- **S1** — Two root categories in the `categories` collection: `capelletti` (`source: "supplier"`) and `importados` (`source: "manual"`). The 15 current roots become children of `capelletti`.
- **S2** — Category document gains: `parentId` (ObjectId FK), `path` (materialized path, e.g. `importados/hardware/placas-de-video`), `depth` (1 = root), `source` (`"supplier" | "manual"`), `position` (order among siblings), `isVisible`, `deletedAt` (soft delete).
- **S3** — `slug` is globally unique (unique index), immutable once created (only `name` is renamed), and remains the public key used by URLs and by `products.categories`.
- **S4** — Arbitrary depth (multilevel tree) via materialized `path`; descendants of a node resolve with one indexed prefix query, no recursive `$graphLookup`.
- **S5** — Soft delete: setting `deletedAt` on a node cascades to its descendants; **products are never touched** — they stay visible without a category breadcrumb and can be reassigned. Restore clears `deletedAt` on the node and its descendants and recomputes `path`.
- **S6** — Reordering: `position` per sibling group, bulk-updatable from the admin.
- **S7** — Full category management from the admin: create, edit, move (reparent), reorder, soft delete, restore. Every write endpoint is admin-only (`requireAdmin`).
- **S8** — The admin product form uses a cascading tree selector limited to the product's catalog (`origin: "manual"` → `importados`, `origin: "supplier"` → `capelletti`), and inherits `defaultProfitMargin` from the nearest ancestor that defines one.
- **S9** — The `importados` tree uses namespaced slugs (`importados-<slug>`); the 38 manual products are re-pointed to the imported counterpart of each of their current categories, preserving their category cardinality.
- **S10** — The scraper keeps working untouched: it writes `categories: [slug]`, slugs of the supplier taxonomy do not change, and `seed-categories.ts` / `upsertMany` stops overwriting `parentId`, `path`, `depth`, `source`, `position`, `isVisible` and `deletedAt`.
- **S11** — Nothing in the current storefront breaks: the navigation stays hardcoded for now, category pages keep resolving by slug, and product listing by category keeps matching exact slugs.

## Data decisions (locked with the user)

1. **Own tree per catalog** — `capelletti/` and `importados/` are separate trees; no shared leaves.
2. **Products keep referencing categories by immutable slug** — 0 scraped products migrated.
3. **Soft delete cascades to children, products stay intact.**
4. **Option A: namespaced slugs for the `importados` tree** (`importados-placas-de-video`) so slugs remain globally unique and `findBySlug` stays unambiguous. The visible `name` is unaffected.

Consequence of 1 + 4: an admin-created category under `importados` gets slug `importados-<slugified-name>`; under `capelletti` it gets `capelletti-<slugified-name>`. The 141 existing supplier categories keep their current unprefixed slugs (URL stability). Uniqueness collisions get a `-2`, `-3` suffix.

## Category document (target shape)

```js
{
  _id: ObjectId,
  name: "Placas de Video",
  slug: "importados-placas-de-video",   // unique + immutable
  parentId: ObjectId | null,
  path: "importados/hardware/placas-de-video",
  depth: 3,
  source: "supplier" | "manual",        // inherited from the parent
  supplierId: "jotakp" | null,
  supplierCategoryId: number | null,
  defaultProfitMargin: number | null,
  position: 0,                          // order among siblings
  isVisible: true,
  deletedAt: Date | null,
  createdAt: Date,
  updatedAt: Date,
}
```

Indexes: `{ slug: 1 }` unique · `{ parentId: 1, position: 1 }` · `{ path: 1 }` · `{ source: 1, deletedAt: 1 }`.

## API contract

Read (public, unchanged shape plus new fields):

```
GET /api/categories?source=&parentId=&includeDeleted=&tree=1
-> { items: Category[] }        // tree=1 returns nested children[]
```

Category shape returned by the API:

```ts
{
  id: string; name: string; slug: string; description?: string;
  parentId?: string | null; path: string; depth: number;
  source: "supplier" | "manual";
  defaultProfitMargin?: number;
  position: number; isVisible: boolean; deletedAt?: string | null;
  productCount?: number; children?: Category[];
}
```

Write (all admin-only, `requireAdmin(req)`):

```
POST   /api/categories              { name, parentId, slug?, description?, defaultProfitMargin?, isVisible? }
PATCH  /api/categories/[id]         { name?, description?, defaultProfitMargin?, isVisible? }
POST   /api/categories/[id]/move    { parentId }        // reparent, recomputes path of the subtree
POST   /api/categories/reorder      { items: [{ id, position }] }
DELETE /api/categories/[id]         { cascade?: boolean }// soft delete
POST   /api/categories/[id]/restore
GET    /api/categories/[id]/impact  -> { children, descendants, products }
```

Rules enforced by the service layer:

- A category cannot be created without a `parentId` (the two roots are fixed and not creatable from the UI).
- `source` is inherited from the parent; it is never chosen by the caller.
- Moving a node under its own descendant is rejected (no cycles); the subtree `path`/`depth` are recomputed.
- The `slug` is assigned on create (immutable afterwards) and must be unique.
- Hard delete is not exposed; `restore` is the inverse of the soft delete.

## Migration (scripts, run once against the `ecommerce` database)

1. `scripts/migrate-categories-tree.ts` — creates the two roots, adds `parentId` (ObjectId), `path`, `depth`, `source`, `position`, `isVisible`, `deletedAt` to the 141 existing categories, re-parents the 15 roots under `capelletti`, creates the indexes. Idempotent, `--dry-run` supported.
2. `scripts/seed-importados-categories.ts` — creates the 11 nodes needed by the manual products: root `importados` + parents `hardware`, `computadoras`, `telefonia`, `audio`, `gaming` + leaves `placas-de-video`, `notebooks`, `celulares`, `parlantes`, `consolas` (slugs prefixed `importados-`).
3. `scripts/migrate-manual-products.ts` — re-points the 38 products with `origin: "manual"` to the imported counterpart of each category they carry today (e.g. `["placas-de-video","hardware"]` → `["importados-placas-de-video","importados-hardware"]`), preserving cardinality.

- **T7** — (S12) Sección Categorías en el admin: `AdminSection`, sidebar, `SectionRenderer`, sync de URL + Capelletti en solo lectura con aviso. Route: parent. Commit: `5a9d562`.
- **T8** — (S13, S14, S15) Mini-form de creación en `CategoryDropdown`, selección con cadena de ancestros y aviso de visibilidad en los formularios de producto. Route: delegated writer. Commit: pendiente.
- **T9** — (S13) Validación de nombre duplicado bajo el mismo padre en el backend. Route: parent. Commit: pendiente.
- **T10** — (S12..S15) Verificación del flujo completo en `/admin` con la app levantada. Route: parent. Commit: pendiente.

- **T11** — (S16, S18, S19) Núcleo de cotizaciones: `exchange-rate-server` trae oficial + cripto con un solo fetch, persiste la última cripto buena, expone el estado de frescura; `exchange-rate` (cliente) igual; `/api/exchange-rate` devuelve las dos; `/api/admin/exchange-rate` (admin-only) las trae en vivo. Route: delegated writer. Commit: pendiente.
- **T12** — (S17) Ligar la tasa al producto: helper de tasa por `origin`, `toPresentationProduct` recibe las dos tasas, los 8 call sites, el tipo de presentación lleva `origin`, los componentes de precio del cliente eligen su tasa y el costo/margén de los pedidos usa la tasa del producto. Route: delegated writer. Commit: pendiente.
- **T13** — (S18) Tarjeta de cotizaciones en la sección Productos del admin. Route: parent. Commit: pendiente.
- **T14** — (S16..S19) Verificación: precios manual vs scrapeado con la tasa correcta, respaldo de la cripto, suite completa. Route: parent. Commit: pendiente.

## Tasks

- **T1** — (S1, S2, S3) Category domain: model, DTO, catalog types, repository reads/writes with the new fields, indexes and the unique slug. Route: delegated writer. Commit: pendiente.
- **T2** — (S5, S6, S7) Category service + endpoints: create/edit/move/reorder/soft delete/restore/impact, with the invariants and admin authorization. Route: delegated writer. Commit: pendiente.
- **T3** — (S9, S10) Migration scripts + `seed-categories.ts` non-destructive fix. Route: parent. Commit: pendiente.
- **T4** — (S8) Admin UI: real category tree with move/reorder/soft delete, cascading selector in the product form, margin inheritance from the nearest ancestor. Route: delegated writer. Commit: pendiente.
- **T5** — (S10, S11) Compatibility verification: scraper dry run against the migrated data, storefront regression checks, full suite. Route: parent. Commit: pendiente.
- **T6** — (S1, S11) Storefront: the navigation must show both roots from the database (today it is a hardcoded constant) and the category page must list the products of a node and its descendants. Route: delegated writer. Commit: `ac41b83` **REVERTIDO por decisión del usuario (L16)**; el trabajo de backend queda (métodos por path en el repository + sus tests).

- **L17** — Decisiones del usuario (cierre del alcance del admin): **Opción C** (sección Categorías + creación rápida desde el form de producto) con la **opción (i)** de visibilidad (se permite asignar categorías importadas y se avisa que no se verán en el storefront hasta publicar la navegación de catálogos). Reglas cerradas: Capelletti se muestra como gestionada por el scraper (solo lectura con aviso); Importados opera igual (crear, renombrar, mover, reordenar, soft delete y restore) sobre hijos y nietos; la creación rápida genera el slug `importados-...` en el backend, valida nombres duplicados bajo el mismo padre, recarga el árbol y deja la categoría seleccionada; al elegir un nieto el producto queda vinculado al nieto y a su padre; se avisa de la visibilidad.

## Log
- **L35** — El admin pedía ver también el precio final en pesos: la respuesta de productos ahora lleva `priceARS` + la cotización aplicada (valor, casa y frescura) junto al precio en USD (que sigue siendo USD). La lista del admin muestra el precio final en pesos debajo del de dólares, con la etiqueta de la tasa usada ("dólar cripto" / "dólar oficial"), marca en ámbar si la cotización está desactualizada y, si el producto no tiene cotización para su catálogo (un manual sin cripto), muestra "—" y qué cotización falta en vez de un número de otra tasa.
- **L36** — Cambio de contrato en `productMapper.toResponse`: antes, si se le pasaba una tasa, `price` pasaba a ser ARS y `currency` a "ARS" (rama muerta: ningún llamador pasaba tasa). Ahora `price` es SIEMPRE el precio USD del producto y la equivalencia en pesos va aparte en `priceARS`. Verificado en navegador: los manuales muestran $1.512,00 + $2.635.340,40 (dólar cripto) y los scrapeados $207,39 + $341.156,55 (dólar oficial).
- **L31** — Implementadas las dos cotizaciones (T11-T14): un solo fetch a dolarapi trae `oficial` y `cripto`; la cripto persiste la última cita buena en la colección `exchange_rates` (respaldo que sobrevive reinicios); `GET /api/admin/exchange-rate` (admin-only) las trae en vivo con su frescura; la tarjeta de cotizaciones quedó en la sección Productos (oficial→Capelletti, cripto→Importados, hora de consulta y botón "Actualizar").
- **L32** — La tasa se aplica por `origin` del producto en el precio de venta (mapper `toPresentationProduct` + los 8 call sites), en los componentes de precio del cliente (card, `ui/price.tsx`, `premium-gallery.tsx`, `premium-featured-products`) y en el costo/margén de los pedidos (`enrich-cost-price.ts`, que ahora consulta el `origin` de cada producto). Un producto manual NUNCA cae a la oficial: sin cita cripto queda en USD.
- **L33** — **Bug encontrado verificando**: la pipeline de búsqueda (`src/lib/search/pipeline-stages.ts`) proyectaba un conjunto fijo de campos SIN `origin` ni `externalId` → el mapper resolvía **todos** los resultados de búsqueda como "manual" y los valuaba con la cripto. Corregido proyectando `origin` y `externalId`, con test de regresión (`src/__tests__/search/pipeline-projection.test.ts`).
- **L34** — Verificado contra la app levantada: los productos manuales devuelven `priceARS` con el factor 1742,95 (cripto) y los scrapeados con 1645 (oficial); la tarjeta del admin muestra ambas cotizaciones como "actualizado"; el respaldo persistido funciona (la cripto persistida se usa cuando el proveedor no manda la casa "cripto").
- **L29** — Nueva etapa: las **dos tasas**. `dolarapi.com/v1/dolares` ya devuelve la casa `cripto` (1.742,95) junto a la `oficial` (1.645) → un solo fetch, dos tasas, sin dependencia nueva. Reglas acordadas: el `origin` del producto elige la tasa (manual → cripto, scrapeado → oficial), la cripto aplica también al costo y al margen de los pedidos, y la cripto **nunca** cae a la oficial.
- **L30** — Por qué la cripto "va a fallar": el fallo típico no es la caída del upstream sino que **la casa `cripto` no venga** en el payload (mercado cripto cerrado, feriado, o la casa sin publicar ese día). De ahí la cadena de respaldo: cripto fresca → última cripto conocida **persistida en la base** (sobrevive reinicios y deploys) → nunca hubo cripto ⇒ el producto queda en USD (su valor base) con aviso en el admin.
- **L26** — El usuario pidió: en el mini-form del selector de categorías el desplegable de padre solo traía las categorías ya creadas, así que no se podía crear una subcategoría (nieto) con un padre que todavía no existía. Reglas que fijó: "Nueva categoría" = hijo de Importados (padre fijo), "Nueva subcategoría" = nieto, y **siempre** con un hijo debajo; si el hijo no existe, el formulario debe exigir crear la categoría (hijo) primero.
- **L27** — Implementado en `CategoryDropdown` sin tocar el backend (que ya crea un nodo bajo cualquier padre existente):
  - dos tabs: **Nueva categoría** (padre fijo Importados, mostrado como texto) y **Nueva subcategoría**;
  - en el modo subcategoría, los hijos de Importados como opciones de radio + la opción **"+ Crear una categoría padre…"**;
  - al elegir esa opción aparece el campo del nombre del padre: se crea primero el hijo y después el nieto debajo → **un nieto nunca queda sin un hijo debajo**;
  - el botón dice qué está creando ("Crear categoría" / "Crear subcategoría") y muestra "Creando la categoría padre…" mientras encadena.
- **L28** — Verificado en navegador (e2e): se creó "QA E2E <ts>" (hijo) y "QA E2E Hoja <ts>" (nieto) en un solo flujo → `importados/qa-e2e-<ts>` (depth 2) y `importados/qa-e2e-<ts>/qa-e2e-hoja-<ts>` (depth 3), con el padre correcto; el árbol se recarga y el modal queda con la cadena seleccionada. Datos de prueba eliminados.
- **L24** — El usuario preguntó por qué veía `importados-placas-de-video` y `importados-hardware`: son dos niveles del árbol (el prefijo `importados-` es el slug namespacado de la Opción A) y cada producto manual guarda **hoja + padre** por la regla 3. Pero detrás había un defecto de presentación: la columna "Categoría" del admin mostraba el **slug crudo** y el **primer** elemento del array, que tras la migración era muchas veces el padre. Corregido:
  - el admin resuelve los nombres desde el árbol y muestra "Placas de Video" (el slug queda en el tooltip);
  - las categorías de un producto se ordenan de la más específica a la menos (hoja primero) al guardar, y los 33 productos que estaban al revés se normalizaron con `scripts/normalize-product-category-order.ts` (verificado: 38/38 manuales con la hoja primero, 0 productos fuera de orden);
  - de paso, el margen por defecto se hereda de la hoja y no de un slug que era casualidad.
- **L25** — Verificado en navegador: la fila del admin muestra "Placas de Video" (no el slug) y el modal de edición abre con "2 categorías seleccionadas" sobre el árbol de Importados, sin la nota de legado y con el aviso de visibilidad.
- **L22** — El usuario aclaró el item de categorías del modal de editar producto: "debería dejarme solamente elegir entre manual y ahí poder elegir, ya que los scrapeados vienen con su propia categoría". Corregido:
  - Un producto **scrapeado** muestra su categoría en **solo lectura** ("Memorias — Este producto viene del scrapeo de Cappelletti: la categoría la define el proveedor y no se modifica desde acá") y **no** hay selector.
  - Un producto **manual** se clasifica siempre en el árbol **Importados** (antes el modal derivaba el catálogo de las categorías actuales del producto, así que a un scrapeado le mostraba las 142 categorías del proveedor y le dejaba cambiar la que puso el scrape).
  - El `origin` ahora llega al modal: `AdminProducts` lo pasa con el producto que carga para editar (antes el modal no podía resolverlo y todo caía en "manual").
- **L23** — Decisión del usuario sobre los 38 manuales que seguían en hojas de Capelletti (por el rollback de L16): **re-apuntarlos al catálogo Importados ahora**. Ejecutado `scripts/migrate-manual-products.ts` (hacia adelante): los 38 quedaron con `importados-*` conservando la cardinalidad (hoja + padre). Consecuencia asumida: esos productos **dejan de listarse** en las páginas de categoría actuales del storefront (`/categorias/notebooks` pasa a mostrar solo los scrapeados) y quedan en `/categorias/importados-notebooks`, que todavía no está en la navegación hasta que se publiquen los catálogos.
- **L18** — T7+T8+T9+T10 cerrados: sección Categorías montada (`AdminSection`, sidebar con icono `Folder`, `SectionRenderer`), Capelletti en solo lectura con aviso, Importados con todas las acciones sobre hijos y nietos, backend挡住 el alta/edición en la rama del proveedor y los nombres duplicados bajo el mismo padre, alta rápida en el `CategoryDropdown` (nombre + padre: raíz `Importados` → hijo, hijo existente → nieto), selección con cadena de ancestros y aviso de visibilidad en los dos formularios.
- **L19** — Verificación con navegador real (Playwright contra la app levantada): **16/16 OK**. Login, la sección carga y la URL queda en `?section=categories`, el sidebar muestra la entrada, Capelletti aparece sin acciones de edición, Importados > Hardware tiene todas, el alta rápida ofrece la raíz y sus hijos, se crean un hijo y un nieto, el nieto queda seleccionado con su padre ("2 categorías seleccionadas"), aparece el aviso de visibilidad y el nombre duplicado se rechaza. Script en `scripts/verify-admin-categories.mjs` (borra al final las categorías de prueba).
- **L20** — Dos bugs reales encontrados verificando:
  - Faltaba `categories` en `createDefaultNavState()` → el sync de URL leía `navState["categories"].search` de un `undefined` y reventaba en runtime.
  - El deep-link `?section=...` **no funciona para ninguna sección** (preexistente): `useSearchParams()` devuelve vacío en el primer render y el efecto de hidratación se marca como hecho, así que siempre arranca en `products`. El sidebar sí funciona. No se tocó (afecta a todas las secciones y excede el alcance).
- **L21** — `tsc --noEmit` no está chequeando los tipos del repo: el error de sintaxis preexistente de `progressive-navbar.tsx` (TS17008) hace que TypeScript omita los diagnósticos semánticos (92 errores ocultos). Por eso un `Record<AdminSection, ...>` incompleto no se detectó. Verificado con una prueba de cordura. Los cambios de esta tanda se validaron con la suite y con el navegador, no con tsc.

- **L1** — "debemos trabajar en lo siguiente. tenemos los productos del scrapeo de la web capeleti. pero tambien tenemos productos que se cargan manualmente. necesito que veamos eso" (origin feature, `feat/product-origin`).
- **L2** — Auditoría del estado actual: 141 categorías (15 raíces + 126 hijos, profundidad 2), `parentId` guarda el **slug** del padre y no el ObjectId, único índice `_id`, sin `position`/`deletedAt`/`source`; `AdminCategories.tsx` es mock total; la taxonomía está duplicada en 4 lugares (`config.ts`, DB, `JOTAKP_CATEGORIES`, `category-showcase`); `upsertMany` hace `$set: {...cat}` y pisaría un `parentId` nuevo.
- **L3** — Decisiones del usuario: (1) árbol propio por catálogo, (2) productos por slug inmutable, (3) soft delete en cascada a hijos con productos intactos, (4) **Opción A** (slugs de Importados namespacados con prefijo `importados-`).
- **L4** — La base cambió desde el backfill de `origin`: el documento huérfano fue reparado (ahora `externalId: "20029"`, `origin: "supplier"`, `active`) y los manuales son **38, todos activos, sin huérfano**. Quedan 2 colisiones de slug entre productos scrapeados (no bloquean esta feature).
- **L5** — La rama `feat/category-catalogs` sale de `feat/product-origin` (apila): el catálogo del producto se deriva de `product.origin`.
- **L6** — T1+T2 commiteados en `71f839d`. El worker agrego un `cascade` opcional al contrato; se ajusto a **cascada siempre** (decision bloqueada 3): el pre-flight lo da `GET /api/categories/[id]/impact`.
- **L7** — Corregí un N+1 del worker: el GET público contaba productos con una query por categoría (141+ por request). Ahora `countProductsBySlugs` hace UNA agregación y el test lo fija (`categoryService > counts the products of every category with a single query`).
- **L8** — T3 ejecutado sobre `ecommerce`:
  - `scripts/migrate-categories-tree.ts`: creados los roots `capelletti` (supplier) e `importados` (manual); 141 categorías migradas a `parentId` ObjectId + `path` + `depth` + `source` + `position`; 0 sin resolver; índices `slug` unique, `parentId+position`, `path`, `source+deletedAt` creados.
  - `scripts/seed-importados-categories.ts`: 11 nodos del árbol importados (root + 5 padres + 5 hojas) con slugs `importados-*` y `path` tipo `importados/hardware/placas-de-video`.
  - Los slugs del proveedor NO cambiaron (`discos-m2` sigue siendo `discos-m2`), así que ni las URLs ni las referencias de los 4119 productos scrapeados se mueven.
  - **`scripts/migrate-manual-products.ts` queda retenido**: re-apuntar los 38 productos manuales a `importados-*` los dejaría fuera de la navegación del catálogo hasta que el storefront muestre el árbol importado (T6). Se corre al final.
- **L9** — Estado verificado tras la migración: 153 categorías (142 supplier + 11 manual); depth 1/2/3 correctos; 0 productos apuntan todavía a slugs importados.
- **L10** — Commits de la feature: `71f839d` (backend), `a764d80` (scripts), `cdd84e1` (admin), `ac41b83` (storefront).
- **L11** — T4 (admin) y T6 (storefront) los ejecutaron subagentes con el contrato del doc. Corregí tres cosas del worker de T6: (a) el navbar overlay del scroll (`scroll-navbar.tsx`, que SI se usa en `app/(main)/layout.tsx`) seguía con la constante hardcodeada → migrado a la base con un wrapper server (`scroll-navbar-server.tsx`); (b) borré la constante `JOTAKP_CATEGORIES`, que quedó sin imports (era la última copia de la taxonomía en el código); (c) verifiqué el delta de tipos: el TS17008 de `progressive-navbar.tsx` tapaba 92 errores de tipos pre-existentes del repo, y **0** de los errores actuales están en los archivos tocados por la feature.
- **L12** — T5: corrí `scripts/migrate-manual-products.ts` (dry run + real): los **38 productos manuales** quedaron apuntando a slugs `importados-*` (cardinalidad preservada). Verificación en la base: 4157 productos (4119 supplier intactos + 38 manual), 0 referencias a categorías inexistentes, 0 categorías soft-deleted.
- **L13** — Smoke test con la app levantada (`next dev`): `/categorias/importados-hardware` lista el producto importado y NO el de Capelletti; `/categorias/hardware` lista los productos del proveedor y NO el importado → **los catálogos no se mezclan**. `home` 200. Todas las páginas de categoría respondieron 200.
- **L14** — Lo que NO se hizo (queda para la etapa de catálogos diferenciados): el front sigue siendo un catálogo único; no hay rutas ni UI separadas por catálogo, ni precios/tiempos de entrega por catálogo. El schema ya lo permite (`source` en la categoría + `origin` en el producto).
- **L15** — **DEFECTO BLOQUEANTE encontrado por la verificación independiente y corregido**: el script de migración guardaba en el `parentId` del hijo el id del ABUELO (`parent.parentId`) en vez del id del padre, porque `Resolved` no llevaba el `_id` de la categoría resuelta. Resultado en la base: 126 de 141 categorías del proveedor quedaban como hijas directas de `capelletti` (árbol plano) aunque el `path` y el `depth` fueran correctos → el admin y el storefront veían una lista plana, `findChildren("hardware")` daba 0 y el pre-flight de impacto era inconsistente. Correcciones:
  - `Resolved` ahora lleva el `id` de la categoría y el `parentId` del hijo es `parent.id`.
  - La resolución del árbol pasa a derivarse del `path` materializado (el padre es el path sin el último segmento), que es la jerarquía autoritativa: así el script **repara** una FK rota y es **idempotente** (segunda corrida: 0 cambios; antes habría aplanado 136 categorías).
  - La comparación del id del padre usa `String(...)` (el `parentId` guardado es un `ObjectId`, no un string, y la comparación fallaba).
  - `upsertMany` ahora construye los campos de árbol en el INSERT (`$setOnInsert`): una categoría nueva del proveedor ya no queda sin `path`/`depth`/`source` (invisible para el storefront por path). `seed-categories.ts` pasa `parentSlug`.
  - Regresión cubierta con `src/__tests__/domain/category-tree-integrity.test.ts` (invariantes path/depth/parentId y forma multinivel del árbol) y un test de restore que fija que el path y el depth originales se conservan.
  - Re-ejecutada la migración sobre `ecommerce`: 126 categorías corregidas, 0 sin resolver; verificado 0 nodos con path o depth incoherentes, 15 hijos directos de `capelletti`, 10 hijos de `hardware`.
- **L16** — **Decisión del usuario: el front se mantiene como estaba; los cambios de storefront van para más adelante.** Revertí el commit de storefront `ac41b83` y deshice el re-apuntado de los 38 productos manuales:
  - `ac41b83` revertido: la navegación vuelve a la constante `JOTAKP_CATEGORIES` (126 categorías del proveedor, sin las raíces), la página de categoría vuelve a listar por slug exacto, y se borran el wrapper server del navbar overlay y el test de la navegación. El **único** cambio que queda en el front es un fix de compatibilidad de 5 líneas en `app/(main)/categorias/[slug]/page.tsx`: la página comparaba `cat.parentId === slug` y, con `parentId` ahora siendo un ObjectId, la grilla de subcategorías quedaba vacía; ahora usa `categoryRepository.findChildren(category.id)` y renderiza exactamente lo mismo que antes.
  - `scripts/migrate-manual-products.ts` tiene ahora `--rollback` y se ejecutó: los 38 productos manuales volvieron a sus hojas de Capelletti (`["notebooks","computadoras"]`, etc.) → las páginas de categoría del storefront los listan igual que antes.
  - El árbol importado **queda en la base** (11 nodos, slugs `importados-*`) y visible en el admin, listo para cuando el front sea el momento de publicarlo; el script de productos queda preparado para correr en ese momento (hacia adelante) o para volver atrás (`--rollback`).
  - El selector de categorías del admin deriva el catálogo de las **categorías actuales** del producto (`catalogForCategories`) y no solo de su `origin`: un producto manual que todavía está en el árbol de Capelletti se edita sobre ese árbol, y uno nuevo (sin categorías) arranca en el catálogo importado.
  - Verificado con la app levantada: el menú tiene las 126 categorías del proveedor (sin `capelletti` ni `importados`), `/categorias/notebooks` lista los notebooks manuales otra vez y `/categorias/computadoras` muestra sus 6 subcategorías. `tsc` vuelve a dar 1 solo error (el TS17008 preexistente de `progressive-navbar.tsx`, que el revert restauró).
