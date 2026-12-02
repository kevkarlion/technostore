import { ObjectId } from "mongodb";
import { getDb } from "@/config/db";
import type { CreateProductDTO, UpdateProductDTO, ScrapedProductDTO } from "@/domain/dto/product.dto";
import { productMapper } from "@/domain/mappers/product.mapper";
import type { Product } from "@/domain/models/product";
import type { ProductOrigin } from "@/domain/models/product";
import {
  MANUAL_ORIGIN_FILTER,
  SUPPLIER_ORIGIN_FILTER,
} from "@/domain/product-origin";
import { generateProductSlug, cleanProductName } from "@/domain/mappers/product-to-presentation";
import { searchEngine } from "@/lib/search/search-engine";
import { extractFields } from "@/lib/search/field-extractor";

import { normalizeText } from "@/lib/search/normalizer";

const COLLECTION_NAME = "products";

export interface ListProductsParams {
  page?: number;
  limit?: number;
  search?: string;
  allStatuses?: boolean;
  status?: string;
  /** Filtra por origen del producto ("all" = sin filtro) */
  origin?: ProductOrigin | "all";
}

/**
 * Condición de origen tolerante a documentos previos al backfill:
 * si el documento no tiene `origin`, se deduce por la presencia de
 * externalId (con externalId viene del proveedor; sin externalId, manual).
 */
function buildOriginFilter(origin: ProductOrigin): Record<string, any> {
  return {
    $or:
      origin === "manual"
        ? MANUAL_ORIGIN_FILTER
        : SUPPLIER_ORIGIN_FILTER,
  };
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

/** Filtros que se aplican al listado de productos de una categoría. */
export interface CategoryProductFilters {
  priceMin?: number;
  priceMax?: number;
  brands?: string[];
}

export interface CategoryPathQuery {
  page?: number;
  limit?: number;
  filters?: CategoryProductFilters;
}

/**
 * Construye el filtro de productos por categoría (slug exacto o conjunto de
 * slugs) con los filtros opcionales de precio y marca.
 */
function buildCategoryProductsFilter(
  categoryCondition: Record<string, any>,
  filters: CategoryProductFilters = {}
): Record<string, any> {
  const filter: Record<string, any> = {
    ...categoryCondition,
    status: "active",
  };

  // Price range filter
  if (filters.priceMin !== undefined || filters.priceMax !== undefined) {
    filter.price = {};
    if (filters.priceMin !== undefined) {
      filter.price.$gte = filters.priceMin;
    }
    if (filters.priceMax !== undefined) {
      filter.price.$lte = filters.priceMax;
    }
  }

  // Brand filter (extract from name)
  if (filters.brands && filters.brands.length > 0) {
    // Create regex patterns for each brand
    const brandPatterns = filters.brands.map((brand) =>
      new RegExp(brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")
    );
    filter.$or = brandPatterns.map((pattern) => ({ name: pattern }));
  }

  return filter;
}

export const productRepository = {
  async findPaginated(
    params: ListProductsParams = {}
  ): Promise<PaginatedResult<Product>> {
    const db = await getDb();

    const page = params.page && params.page > 0 ? params.page : 1;
    const limit = params.limit && params.limit > 0 ? params.limit : 10;
    const skip = (page - 1) * limit;

    const collection = db.collection(COLLECTION_NAME);

    const filter: Record<string, any> = {};
    if (params.status) {
      filter.status = params.status;
    } else if (!params.allStatuses) {
      filter.status = "active";
    }

    // La búsqueda y el filtro de origen pueden convivir: van en $and para
    // que uno no pise el $or del otro.
    const conditions: Record<string, any>[] = [];

    if (params.search && params.search.trim()) {
      const escaped = params.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      conditions.push({
        $or: [
          { name: { $regex: escaped, $options: "i" } },
          { description: { $regex: escaped, $options: "i" } },
        ],
      });
    }

    if (params.origin && params.origin !== "all") {
      conditions.push(buildOriginFilter(params.origin));
    }

    if (conditions.length > 0) {
      filter.$and = conditions;
    }

    const [docs, total] = await Promise.all([
      collection
        .find(filter)
        .skip(skip)
        .limit(limit)
        .sort({ createdAt: -1 })
        .toArray(),
      collection.countDocuments(filter),
    ]);

    return {
      items: docs.map((doc) => productMapper.toDomain(doc as any)),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  async findFeatured(limit = 8): Promise<Product[]> {
    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);

    const docs = await collection
      .find({ 
        status: "active"
      })
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray();

    return docs.map((doc) => productMapper.toDomain(doc as any));
  },

  /**
   * Search products by name using the intelligent search engine.
   * Maintains the existing API contract — backward compatible.
   */
  async searchByName(
    query: string,
    options: { page?: number; limit?: number } = {}
  ): Promise<{ items: Product[]; total: number; page: number; limit: number }> {
    const result = await searchEngine.search(query, {
      page: options.page,
      limit: options.limit,
    });
    return {
      items: result.items.map((s) => s.product),
      total: result.total,
      page: result.page,
      limit: result.limit,
    };
  },

  async create(data: CreateProductDTO): Promise<Product> {
    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);

    const now = new Date();
    const extractedFields = data.name ? extractFields(data.name) : {};
    const margin = data.profitMargin ?? 0;
    const price = Math.round(data.costPrice * (1 + margin / 100) * 100) / 100;

    const result = await collection.insertOne({
      ...data,
      // Los productos creados desde el admin son siempre manuales.
      // El origen se escribe DESPUÉS del spread para que el cliente no pueda
      // declararse como producto del proveedor.
      origin: "manual" as ProductOrigin,
      price,
      costPrice: data.costPrice,
      profitMargin: margin,
      slug: data.name ? generateProductSlug(data.name) : undefined,
      searchName: data.name ? normalizeText(data.name) : undefined,
      ...extractedFields,
      createdAt: now,
      updatedAt: now,
    });

    const inserted = await collection.findOne({
      _id: result.insertedId,
    });

    if (!inserted) {
      throw new Error("Failed to load inserted product");
    }

    return productMapper.toDomain(inserted as any);
  },

  async findById(id: string): Promise<Product | null> {
    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);

    const doc = await collection.findOne({
      _id: new ObjectId(id),
    });

    if (!doc) return null;

    return productMapper.toDomain(doc as any);
  },

  async update(id: string, data: UpdateProductDTO): Promise<Product | null> {
    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);

    const now = new Date();

    // Build $set only with fields that are actually provided (avoid overwriting with undefined)
    const setFields: Record<string, any> = { updatedAt: now };

    if (data.name !== undefined) {
      setFields.name = data.name;
      setFields.searchName = normalizeText(data.name);
      setFields.slug = generateProductSlug(data.name);
      const extractedFields = extractFields(data.name);
      Object.assign(setFields, extractedFields);
    }
    if (data.description !== undefined) setFields.description = data.description;
    if (data.costPrice !== undefined) setFields.costPrice = data.costPrice;
    if (data.profitMargin !== undefined) setFields.profitMargin = data.profitMargin;
    if (data.currency !== undefined) setFields.currency = data.currency;
    if (data.stock !== undefined) setFields.stock = data.stock;
    if (data.inStock !== undefined) setFields.inStock = data.inStock;
    if (data.status !== undefined) setFields.status = data.status;
    if (data.categories !== undefined) setFields.categories = data.categories;
    if (data.imageUrls !== undefined) setFields.imageUrls = data.imageUrls;

    // Recompute price when costPrice or profitMargin changes
    if (data.costPrice !== undefined || data.profitMargin !== undefined) {
      // Fetch current doc to get the other value if only one is changing
      const current = await collection.findOne({ _id: new ObjectId(id) });
      const finalCost = data.costPrice ?? (current as any)?.costPrice ?? 0;
      const finalMargin = data.profitMargin ?? (current as any)?.profitMargin ?? 0;
      setFields.price = Math.round(finalCost * (1 + finalMargin / 100) * 100) / 100;
    }

    // Si se están actualizando imageUrls y contienen URLs de Cloudinary,
    // sincronizar también cloudinaryUrls para que el front las muestre
    if (data.imageUrls && data.imageUrls.length > 0) {
      const cloudinaryUrls = data.imageUrls.filter(
        (url: string) => url.includes("res.cloudinary.com")
      );
      if (cloudinaryUrls.length > 0) {
        setFields.cloudinaryUrls = cloudinaryUrls;
      }
    }

    const doc = await collection.findOneAndUpdate(
      { _id: new ObjectId(id) },
      { $set: setFields },
      { returnDocument: "after" }
    );

    if (!doc) return null;

    return productMapper.toDomain(doc as any);
  },

  async delete(id: string): Promise<void> {
    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);

    await collection.deleteOne({
      _id: new ObjectId(id),
    });
  },

  async deleteAll(): Promise<{ deletedCount: number }> {
    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);

    const result = await collection.deleteMany({});
    return { deletedCount: result.deletedCount };
  },

  /**
   * Atomic upsert - solo actualiza campos que cambiaron
   * Similar a Git: solo hace commit si hay cambios reales
   */
  async atomicUpsertByExternalId(data: ScrapedProductDTO): Promise<{
    product: Product;
    created: boolean;
    updated: boolean;
    changes: string[];
  }> {
    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);

    const now = new Date();
    const changes: string[] = [];

    // 1. Verificar si el producto existe
    const existing = await collection.findOne({
      externalId: data.externalId,
      supplier: data.supplier,
    });

    if (!existing) {
      // Producto nuevo - crear
      // costPrice = supplier price, selling price = costPrice (0% margin)
      const extractedFields = extractFields(data.name);
      const insertData = {
        ...data,
        // Todo lo que entra por el scraper viene del proveedor.
        origin: "supplier" as ProductOrigin,
        costPrice: data.price,
        profitMargin: 0,
        price: data.price,
        slug: generateProductSlug(data.name),
        searchName: normalizeText(data.name),
        ...extractedFields,
        lastSyncedAt: now,
        status: "active",
        createdAt: now,
        updatedAt: now,
      };
      const result = await collection.insertOne(insertData);

      const inserted = await collection.findOne({ _id: result.insertedId });
      return {
        product: productMapper.toDomain(inserted as any),
        created: true,
        updated: false,
        changes: ["CREATE"],
      };
    }

    // 2. Producto existente - comparar campos y solo actualizar los que cambiaron
    const updateOperations: Record<string, any> = {
      lastSyncedAt: now,
      updatedAt: now,
    };

    // Un documento que el scraper encuentra por {externalId, supplier} es un
    // documento del proveedor: su origen se fija en "supplier" aunque viniera
    // marcado como manual.
    if ((existing as any).origin !== "supplier") {
      updateOperations.origin = "supplier";
      changes.push("origin");
    }

    // Comparar cada campo
    // NOTE: "price" is NOT compared — it's computed from costPrice + profitMargin
    const fieldsToCompare = [
      { key: "name", newVal: data.name },
      { key: "description", newVal: data.description },
      { key: "priceRaw", newVal: data.priceRaw },
      { key: "currency", newVal: data.currency },
      { key: "stock", newVal: data.stock },
      { key: "sku", newVal: data.sku },
      { key: "categories", newVal: data.categories },
      { key: "attributes", newVal: data.attributes || [] },
    ];

    // Update costPrice from scraper data (supplier price), then recompute selling price
    if (data.price !== undefined) {
      const existingCost = (existing as any).costPrice;
      if (JSON.stringify(existingCost) !== JSON.stringify(data.price)) {
        updateOperations.costPrice = data.price;
        changes.push("costPrice");

        const existingMargin = (existing as any).profitMargin ?? 0;
        const newPrice = Math.round(data.price * (1 + existingMargin / 100) * 100) / 100;
        updateOperations.price = newPrice;
        changes.push("price");
      }
    }

    for (const field of fieldsToCompare) {
      const existingVal = (existing as any)[field.key];
      const newVal = field.newVal;

      // Para priceRaw: siempre actualizar si viene en el nuevo data
      let hasChanged: boolean;
      if (field.key === 'priceRaw') {
        hasChanged = newVal !== undefined;
        console.log(`[Repo] priceRaw: existing=${existingVal}, new=${newVal}, hasChanged=${hasChanged}, willUpdate=${hasChanged ? newVal : 'skip'}`);
      } else {
        hasChanged = JSON.stringify(existingVal) !== JSON.stringify(newVal);
      }

      if (hasChanged) {
        updateOperations[field.key] = newVal;
        changes.push(field.key);
      }
    }

    // Si cambió el nombre, regenerar slug, searchName y campos de búsqueda
    if (changes.includes("name")) {
      updateOperations.slug = generateProductSlug(data.name);
      updateOperations.searchName = normalizeText(data.name);
      const extractedFields = extractFields(data.name);
      Object.assign(updateOperations, extractedFields);
      changes.push("slug", "searchName", "brand", "productType", "capacity", "formFactor");
    }

    // 3. Imágenes - lógica especial
    // Solo actualizar si vinieron nuevas Y son válidas
    const existingImages = existing.imageUrls || [];
    const newImages = data.imageUrls || [];

    // Si hay nuevas imágenes distintas a las existentes, actualizar
    const imagesChanged = newImages.length > 0 &&
      JSON.stringify(existingImages) !== JSON.stringify(newImages);

    if (imagesChanged) {
      updateOperations.imageUrls = newImages;
      changes.push("imageUrls");
    } else if (newImages.length === 0 && existingImages.length > 0) {
      // No vinieron imágenes pero ya existían - NO sobreescribir (preservar)
      console.log(`[Repo] Preservando imágenes existentes para ${data.externalId}`);
    }

    // 4. Si hay cambios, actualizar
    if (changes.length > 0) {
      await collection.updateOne(
        { _id: existing._id },
        { $set: updateOperations }
      );
    }

    // 5. Siempre marcar como "seen" (activo)
    await collection.updateOne(
      { _id: existing._id },
      { $set: { status: "active", lastSeenAt: now } }
    );

    const updated = await collection.findOne({ _id: existing._id });

    return {
      product: productMapper.toDomain(updated as any),
      created: false,
      updated: changes.length > 0,
      changes,
    };
  },

  /**
   * Marcar productos como descontinuados
   * Llama después del scrapeo para marcar los que no aparecen
   */
  async markDiscontinued(supplier: string, externalIds: string[]): Promise<number> {
    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);

    const result = await collection.updateMany(
      {
        supplier,
        externalId: { $nin: externalIds },
        status: "active",
        // Solo se dan de baja los productos DEL PROVEEDOR. Los manuales nunca
        // se tocan, y los documentos previos al backfill (sin origin) solo
        // cuentan cuando tienen un externalId real (no null).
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
  },

  /**
   * Obtener productos no vistos en el último scrapeo
   */
  async findUnseen(supplier: string, lastSync: Date): Promise<Product[]> {
    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);

    const docs = await collection
      .find({
        supplier,
        lastSeenAt: { $lt: lastSync },
        status: "active",
      })
      .toArray();

    return docs.map((doc) => productMapper.toDomain(doc as any));
  },

  // Wrapper legacy para compatibilidad
  async upsertByExternalId(data: ScrapedProductDTO): Promise<Product> {
    const result = await this.atomicUpsertByExternalId(data);
    return result.product;
  },

  async findByCategorySlug(
    categorySlug: string,
    limit = 20
  ): Promise<Product[]> {
    const db = await getDb();
    const productsCollection = db.collection(COLLECTION_NAME);
    const categoriesCollection = db.collection("categories");

    // Find category by slug to get its name and supplierCategoryId
    // Direct search by category slug - ignore categories collection
    const docs = await productsCollection
      .find({ 
        categories: categorySlug,
        status: "active"
      })
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray();

    return docs.map((doc) => productMapper.toDomain(doc as any));
  },

  async findByCategorySlugPaginated(
    categorySlug: string,
    page = 1,
    limit = 20
  ): Promise<PaginatedResult<Product>> {
    const db = await getDb();
    const productsCollection = db.collection(COLLECTION_NAME);
    const categoriesCollection = db.collection("categories");

    // Find category by slug to get its name and supplierCategoryId
// Direct search by category slug
    const filter = { 
      categories: categorySlug,
      status: "active"
    };
    
    const skip = (page - 1) * limit;

    const [docs, total] = await Promise.all([
      productsCollection
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .toArray(),
      productsCollection.countDocuments(filter),
    ]);

    return {
      items: docs.map((doc) => productMapper.toDomain(doc as any)),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  async findBySlug(slug: string): Promise<Product | null> {
    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);
    const targetSlug = slug.toLowerCase();

    // Fast path: direct slug query (O(1) after migration backfills slugs)
    const doc = await collection.findOne({ slug: targetSlug, status: "active" });
    if (doc) return productMapper.toDomain(doc as any);

    // Slow fallback: for products not yet migrated, use cursor to avoid loading all into memory
    const cursor = collection.find({ status: "active" }).batchSize(50);
    for await (const doc of cursor) {
      const fullSlug = generateProductSlug(doc.name);
      const cleanedSlug = generateProductSlug(cleanProductName(doc.name));

      if (fullSlug === targetSlug || cleanedSlug === targetSlug) {
        return productMapper.toDomain(doc as any);
      }
    }

    return null;
  },

  /**
   * Find featured products by search terms.
   * Uses $text search on searchName for each term, deduplicates, and returns top matches.
   */
  async findFeaturedBySearchTerms(
    terms: string[],
    options: { perTerm?: number; maxTotal?: number } = {}
  ): Promise<Product[]> {
    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);
    const perTerm = options.perTerm ?? 2;
    const maxTotal = options.maxTotal ?? 10;
    const seen = new Set<string>();
    const results: Product[] = [];

    for (const term of terms) {
      const normalized = normalizeText(term);
      const docs = await collection
        .find(
          { $text: { $search: normalized }, status: "active" },
          { projection: { score: { $meta: "textScore" } } }
        )
        .sort({ score: { $meta: "textScore" } })
        .limit(perTerm)
        .toArray();

      for (const doc of docs) {
        const id = doc._id.toString();
        if (!seen.has(id)) {
          seen.add(id);
          results.push(productMapper.toDomain(doc as any));
        }
      }

      if (results.length >= maxTotal) break;
    }

    return results;
  },

  /**
   * Filtra productos por categoría con filtros adicionales (precio, marca)
   */
  async findByCategorySlugFiltered(
    categorySlug: string,
    page: number,
    limit: number,
    filters: {
      priceMin?: number;
      priceMax?: number;
      brands?: string[];
    }
  ): Promise<PaginatedResult<Product>> {
    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);

    const filter = buildCategoryProductsFilter({ categories: categorySlug }, filters);

    const skip = (page - 1) * limit;

    const [docs, total] = await Promise.all([
      collection
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .toArray(),
      collection.countDocuments(filter),
    ]);

    return {
      items: docs.map((doc) => productMapper.toDomain(doc as any)),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  /**
   * Resuelve los slugs de la categoría que posee `path` y de todos sus
   * descendientes.
   *
   * El `path` materializado es siempre *catalog-scoped*: empieza por la raíz
   * del catálogo ("capelletti/..." o "importados/..."), así que la resolución
   * nunca puede cruzar de un catálogo al otro.
   */
  async findCategorySlugsByPath(path: string): Promise<string[]> {
    if (!path) return [];

    const db = await getDb();
    const collection = db.collection("categories");

    const escapedPath = path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // El prefijo termina en "/" (o en el fin del path) para no capturar
    // hermanos con el mismo comienzo (ej: "hardware" vs "hardware-x").
    const docs = await collection
      .find({
        path: { $regex: `^${escapedPath}(/|$)` },
        deletedAt: null,
      })
      .project({ slug: 1 })
      .toArray();

    return docs
      .map((doc) => (doc as { slug?: string }).slug)
      .filter((slug): slug is string => Boolean(slug));
  },

  /**
   * Lista los productos de una categoría y de todos sus descendientes.
   *
   * El subárbol se resuelve con el `path` materializado de la categoría, de
   * modo que el listado nunca mezcla catálogos.
   */
  async findByCategoryPath(
    path: string,
    options: CategoryPathQuery = {}
  ): Promise<PaginatedResult<Product>> {
    const page = options.page && options.page > 0 ? options.page : 1;
    const limit = options.limit && options.limit > 0 ? options.limit : 20;

    const slugs = await this.findCategorySlugsByPath(path);
    if (slugs.length === 0) {
      return { items: [], total: 0, page, limit, totalPages: 0 };
    }

    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);

    const filter = buildCategoryProductsFilter(
      { categories: { $in: slugs } },
      options.filters ?? {}
    );

    const skip = (page - 1) * limit;

    const [docs, total] = await Promise.all([
      collection
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .toArray(),
      collection.countDocuments(filter),
    ]);

    return {
      items: docs.map((doc) => productMapper.toDomain(doc as any)),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  /**
   * Obtiene precios mínimo y máximo de las categorías que casan con `match`
   */
  async getPriceRangeByCategoryMatch(
    match: Record<string, any>
  ): Promise<{ min: number; max: number }> {
    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);

    const result = await collection.aggregate([
      { $match: { ...match, status: "active" } },
      {
        $group: {
          _id: null,
          minPrice: { $min: "$price" },
          maxPrice: { $max: "$price" },
        },
      },
    ]).toArray();

    if (result.length === 0) {
      return { min: 0, max: 100000 };
    }

    return {
      min: Math.floor(result[0].minPrice || 0),
      max: Math.ceil(result[0].maxPrice || 100000),
    };
  },

  /**
   * Obtiene precios mínimo y máximo de un conjunto de categorías
   */
  async getPriceRangeByCategorySlugs(
    categorySlugs: string[]
  ): Promise<{ min: number; max: number }> {
    return this.getPriceRangeByCategoryMatch({ categories: { $in: categorySlugs } });
  },

  /**
   * Obtiene precios mínimo y máximo de una categoría (con sus descendientes)
   */
  async getPriceRangeByCategoryPath(
    path: string
  ): Promise<{ min: number; max: number }> {
    const slugs = await this.findCategorySlugsByPath(path);
    return this.getPriceRangeByCategorySlugs(slugs);
  },

  /**
   * Obtiene precios mínimo y máximo de una categoría
   */
  async getPriceRangeByCategory(categorySlug: string): Promise<{ min: number; max: number }> {
    return this.getPriceRangeByCategoryMatch({ categories: categorySlug });
  },

  /**
   * Obtiene marcas disponibles en las categorías que casan con `match`
   */
  async getBrandsByCategoryMatch(
    match: Record<string, any>
  ): Promise<{ brand: string; count: number }[]> {
    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);

    const result = await collection
      .aggregate([
        {
          $match: { ...match, status: "active", brand: { $exists: true, $ne: null } },
        },
        {
          $group: { _id: "$brand", count: { $sum: 1 } },
        },
        { $sort: { count: -1 } },
        { $limit: 20 },
        { $project: { _id: 0, brand: "$_id", count: 1 } },
      ])
      .toArray();

    return result as { brand: string; count: number }[];
  },

  /**
   * Obtiene marcas disponibles en un conjunto de categorías con conteo de productos
   */
  async getBrandsByCategorySlugs(
    categorySlugs: string[]
  ): Promise<{ brand: string; count: number }[]> {
    return this.getBrandsByCategoryMatch({ categories: { $in: categorySlugs } });
  },

  /**
   * Obtiene marcas disponibles en una categoría (con sus descendientes)
   */
  async getBrandsByCategoryPath(
    path: string
  ): Promise<{ brand: string; count: number }[]> {
    const slugs = await this.findCategorySlugsByPath(path);
    return this.getBrandsByCategorySlugs(slugs);
  },

  /**
   * Obtiene marcas disponibles en una categoría con conteo de productos
   * Detecta marcas dinámicamente desde los nombres de productos
   */
  async getBrandsByCategory(categorySlug: string): Promise<{ brand: string; count: number }[]> {
    return this.getBrandsByCategoryMatch({ categories: categorySlug });
  },

  /**
   * Decrement stock for a manually created product (no externalId).
   * Uses atomic $inc to avoid race conditions.
   *
   * IMPORTANT: Solo modifica el campo stock — NO toca inStock ni status.
   * El stock es control INTERNO para el admin. El frontend NUNCA debe
   * verse afectado por el valor de stock. Solo el admin puede desactivar
   * un producto manualmente (inStock: false, status: "inactive").
   */
  async decrementStock(
    productId: string,
    quantity: number
  ): Promise<{ stock: number; inStock: boolean } | null> {
    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);

    const doc = await collection.findOneAndUpdate(
      { _id: new ObjectId(productId) },
      { $inc: { stock: -quantity } },
      { returnDocument: "after" }
    );

    if (!doc) return null;

    // Devolvemos el inStock original del producto — NUNCA se modifica
    // automáticamente por el decremento de stock
    return { stock: doc.stock, inStock: doc.inStock ?? true };
  },

  /**
   * Check if a product is manually created (not from scraper).
   * El origen explícito manda; para documentos previos al backfill se cae
   * al criterio anterior: no tener externalId.
   */
  async isManualProduct(productId: string): Promise<boolean> {
    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);

    const doc = await collection.findOne(
      { _id: new ObjectId(productId) },
      { projection: { externalId: 1, origin: 1 } }
    );

    if (!doc) return false;

    return productMapper.resolveOrigin(doc as any) === "manual";
  },
};