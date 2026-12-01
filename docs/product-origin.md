# Origen del producto

Los productos tienen un `origin` explícito para que la aplicación pueda distinguir las entradas cargadas a mano de las que provee el scrapeo del proveedor.

---

## Valores de `origin`

| Valor | Significado |
|-------|-------------|
| `manual` | El producto se creó a mano desde el admin. |
| `supplier` | El producto lo creó o actualizó el scrapeo del proveedor. |

El modelo de dominio define el campo así:

```typescript
export type ProductOrigin = "manual" | "supplier";
```

`origin` describe **cómo** entró el producto al catálogo; no identifica al proveedor. Esa identidad sigue en el campo `supplier`. La clave del proveedor se deriva de `SUPPLIER_URL` en tiempo de ejecución y no está hardcodeada en el dominio. Con la configuración actual de Cappelletti la clave es `jotakp` y el admin muestra el badge `Cappelletti`.

---

## Cómo se escribe el origen

La aplicación controla el valor en el momento de guardar el producto:

- La creación manual desde el admin siempre escribe `origin: "manual"`.
- El upsert atómico del scraper siempre escribe o completa `origin: "supplier"` en el producto del proveedor.

El cliente no puede elegir el origen al crear un producto: una request no puede hacer que un producto cargado a mano se declare como coming del proveedor.

Al leer documentos viejos que todavía no tienen `origin` explícito, el mapper resuelve un valor transitorio a partir del `externalId`: un documento con `externalId` resuelve como `supplier` y uno sin él como `manual`. El backfill descrito más abajo persiste ese valor.

---

## Filtrar productos por origen

El endpoint de productos acepta un query param opcional `origin`:

```http
GET /api/products?origin=manual
```

Valores soportados:

- `manual` — devuelve los productos cargados a mano.
- `supplier` — devuelve los productos del scrapeo del proveedor.
- `all` — no filtra por origen.

Omitir el parámetro también devuelve los productos sin filtro de origen. El filtro por origen se puede combinar con los demás parámetros del listado, incluyendo `search` y `status`.

El listado de productos del admin ofrece los filtros `Todos`, `Manual` y `Scraped`. Las cards muestran `Manual` para los productos manuales y `Cappelletti` para los productos cuyo proveedor es `jotakp`.

---

## Backfill de los productos existentes

Usá el script de backfill, que es idempotente, para agregar `origin` a todos los productos existentes:

```bash
DOTENV_CONFIG_PATH=.env.local npx tsx scripts/backfill-product-origin.ts
```

El script:

- Resuelve el origen faltante a partir del `externalId`.
- Preserva todo valor `origin: "manual"` o `origin: "supplier"` ya existente.
- Crea el índice `idx_product_origin_status` que usa el filtro por origen.
- Imprime un resumen agrupado por origen al terminar.

Se puede correr más de una vez. Para ver los cambios pendientes sin escribir datos ni crear el índice:

```bash
DOTENV_CONFIG_PATH=.env.local npx tsx scripts/backfill-product-origin.ts -- --dry-run
```

El `--dry-run` informa la cantidad de documentos que se actualizarían y sale sin modificar la base.

---

## Comportamiento al borrar

Un producto del proveedor puede volver en un scrapeo posterior; un producto cargado a mano no. La confirmación de borrado del admin refleja esa diferencia para que la consecuencia sea clara antes de borrar.
