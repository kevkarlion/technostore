import { ObjectId } from "mongodb";
import { getDb } from "@/config/db";
import { createNamespacedSlug, CAPELLETTI_ROOT_SLUG } from "@/domain/catalog";
import { generateProductSlug } from "@/domain/mappers/product-to-presentation";
import type {
  Category,
  CategorySource,
  CategoryTreeNode,
} from "@/domain/models/category";
import { buildCategoryTree } from "@/domain/models/category";

const COLLECTION_NAME = "categories";
const PRODUCT_COLLECTION_NAME = "products";

type CategoryDocument = {
  _id: ObjectId | string;
  name: string;
  slug: string;
  description?: string;
  parentId?: ObjectId | string | null;
  path?: string;
  depth?: number;
  source?: CategorySource;
  position?: number;
  isVisible?: boolean;
  deletedAt?: Date | null;
  supplierId?: string;
  supplierCategoryId?: number;
  defaultProfitMargin?: number;
  createdAt?: Date;
  updatedAt?: Date;
};

export interface FindCategoriesOptions {
  source?: CategorySource;
  parentId?: string;
  includeDeleted?: boolean;
  tree?: boolean;
}

export interface CreateCategoryData {
  name: string;
  parentId: string;
  description?: string;
  defaultProfitMargin?: number;
  isVisible?: boolean;
  source?: CategorySource;
}

let indexesEnsured = false;

function toObjectId(id: string): ObjectId | null {
  return ObjectId.isValid(id) ? new ObjectId(id) : null;
}

function idToString(id: ObjectId | string): string {
  return id.toString();
}

function mapDocument(doc: CategoryDocument): Category {
  return {
    id: idToString(doc._id),
    name: doc.name,
    slug: doc.slug,
    description: doc.description,
    parentId:
      doc.parentId === null || doc.parentId === undefined
        ? null
        : idToString(doc.parentId),
    path: doc.path ?? doc.slug,
    depth: doc.depth ?? 1,
    source: doc.source ?? "supplier",
    position: doc.position ?? 0,
    isVisible: doc.isVisible ?? true,
    deletedAt: doc.deletedAt ?? null,
    supplierId: doc.supplierId,
    supplierCategoryId: doc.supplierCategoryId,
    defaultProfitMargin: doc.defaultProfitMargin ?? undefined,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function parentFilter(parentId: string) {
  const objectId = toObjectId(parentId);
  const clauses: Record<string, unknown>[] = [{ parentId }];
  if (objectId) clauses.push({ parentId: objectId });
  return clauses.length > 1 ? { $or: clauses } : clauses[0];
}

function descendantFilter(path: string) {
  const escapedPath = path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return { path: { $regex: `^${escapedPath}/` } };
}

function rootSlugFromPath(path: string): string {
  return path.split("/")[0] || path;
}

function logicalPathSegment(slug: string, rootSlug: string): string {
  const prefix = `${rootSlug}-`;
  return slug.startsWith(prefix) ? slug.slice(prefix.length) : slug;
}

async function ensureIndexes() {
  if (indexesEnsured) return;

  const db = await getDb();
  const collection = db.collection(COLLECTION_NAME);
  await collection.createIndex({ slug: 1 }, { unique: true });
  await collection.createIndex({ parentId: 1, position: 1 });
  await collection.createIndex({ path: 1 });
  await collection.createIndex({ source: 1, deletedAt: 1 });
  indexesEnsured = true;
}

async function resolveLegacyParents(
  collection: ReturnType<Awaited<ReturnType<typeof getDb>>["collection"]>,
  docs: CategoryDocument[]
): Promise<CategoryDocument[]> {
  const legacyParents = [
    ...new Set(
      docs
        .map((doc) => doc.parentId)
        .filter(
          (parentId): parentId is string =>
            typeof parentId === "string" && !toObjectId(parentId)
        )
    ),
  ];
  if (legacyParents.length === 0) return docs;

  const parentDocs = await collection
    .find({ slug: { $in: legacyParents } })
    .toArray();
  const parentIds = new Map(parentDocs.map((doc) => [doc.slug, doc._id]));

  return docs.map((doc) => {
    if (typeof doc.parentId !== "string" || toObjectId(doc.parentId)) return doc;
    const resolvedId = parentIds.get(doc.parentId);
    return resolvedId ? { ...doc, parentId: resolvedId } : doc;
  });
}

export const categoryRepository = {
  ensureIndexes: ensureIndexes,

  async findAll(options: FindCategoriesOptions = {}): Promise<Category[] | CategoryTreeNode[]> {
    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);
    const filter: Record<string, unknown> = {};

    if (!options.includeDeleted) filter.deletedAt = null;
    if (options.source) filter.source = options.source;
    if (options.parentId) Object.assign(filter, parentFilter(options.parentId));

    let docs = (await collection.find(filter).sort({ position: 1, name: 1 }).toArray()) as CategoryDocument[];
    docs = await resolveLegacyParents(collection, docs);
    const categories = docs.map(mapDocument);
    return options.tree ? buildCategoryTree(categories) : categories;
  },

  async findById(id: string, includeDeleted = false): Promise<Category | null> {
    const objectId = toObjectId(id);
    if (!objectId) return null;

    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);
    const filter: Record<string, unknown> = { _id: objectId };
    if (!includeDeleted) filter.deletedAt = null;
    const doc = (await collection.findOne(filter)) as CategoryDocument | null;
    if (!doc) return null;

    const [resolved] = await resolveLegacyParents(collection, [doc]);
    return mapDocument(resolved);
  },

  async findBySlug(slug: string, includeDeleted = false): Promise<Category | null> {
    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);
    const filter: Record<string, unknown> = { slug };
    if (!includeDeleted) filter.deletedAt = null;
    const doc = (await collection.findOne(filter)) as CategoryDocument | null;
    if (!doc) return null;

    const [resolved] = await resolveLegacyParents(collection, [doc]);
    return mapDocument(resolved);
  },

  async findChildren(parentId: string, includeDeleted = false): Promise<Category[]> {
    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);
    const filter: Record<string, unknown> = parentFilter(parentId);
    if (!includeDeleted) filter.deletedAt = null;
    const docs = (await collection
      .find(filter)
      .sort({ position: 1, name: 1 })
      .toArray()) as CategoryDocument[];
    const resolved = await resolveLegacyParents(collection, docs);
    return resolved.map(mapDocument);
  },

  async findDescendants(path: string, includeDeleted = false): Promise<Category[]> {
    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);
    const filter: Record<string, unknown> = descendantFilter(path);
    if (!includeDeleted) filter.deletedAt = null;
    const docs = (await collection
      .find(filter)
      .sort({ depth: 1, position: 1 })
      .toArray()) as CategoryDocument[];
    const resolved = await resolveLegacyParents(collection, docs);
    return resolved.map(mapDocument);
  },

  async create(data: CreateCategoryData): Promise<Category> {
    await ensureIndexes();

    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);
    const parent = await this.findById(data.parentId);
    if (!parent) throw new Error("Parent category not found");

    const rootSlug = parent.source === "manual" ? "importados" : "capelletti";
    const existingDocs = (await collection.find({}).toArray()) as CategoryDocument[];
    const slug = createNamespacedSlug(
      data.name,
      rootSlug,
      existingDocs.map((doc) => doc.slug)
    );
    const siblings = await this.findChildren(parent.id);
    const now = new Date();
    const parentObjectId = toObjectId(parent.id);
    const pathSegment = logicalPathSegment(slug, rootSlug);

    const result = await collection.insertOne({
      name: data.name,
      slug,
      parentId: parentObjectId ?? parent.id,
      path: `${parent.path}/${pathSegment}`,
      depth: parent.depth + 1,
      source: parent.source,
      position: siblings.length,
      description: data.description,
      defaultProfitMargin: data.defaultProfitMargin,
      isVisible: data.isVisible ?? true,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    });

    const inserted = (await collection.findOne({ _id: result.insertedId })) as CategoryDocument | null;
    if (!inserted) throw new Error("Failed to load inserted category");
    return mapDocument(inserted);
  },

  async update(
    id: string,
    data: {
      name?: string;
      description?: string;
      defaultProfitMargin?: number;
      isVisible?: boolean;
    }
  ): Promise<Category | null> {
    const objectId = toObjectId(id);
    if (!objectId) return null;

    await ensureIndexes();
    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);
    const setFields: Record<string, unknown> = { updatedAt: new Date() };
    if (data.name !== undefined) setFields.name = data.name;
    if (data.description !== undefined) setFields.description = data.description;
    if (data.defaultProfitMargin !== undefined) {
      setFields.defaultProfitMargin = data.defaultProfitMargin;
    }
    if (data.isVisible !== undefined) setFields.isVisible = data.isVisible;

    const result = await collection.findOneAndUpdate(
      { _id: objectId },
      { $set: setFields },
      { returnDocument: "after" }
    );
    return result ? mapDocument(result as CategoryDocument) : null;
  },

  async move(id: string, parentId: string): Promise<Category | null> {
    await ensureIndexes();
    const node = await this.findById(id);
    const parent = await this.findById(parentId);
    if (!node || !parent) return null;

    const rootSlug = rootSlugFromPath(parent.path);
    const newPath = `${parent.path}/${logicalPathSegment(node.slug, rootSlug)}`;
    const newDepth = parent.depth + 1;

    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);
    const nodeObjectId = toObjectId(node.id);
    const parentObjectId = toObjectId(parent.id);
    if (!nodeObjectId || !parentObjectId) return null;

    await collection.updateOne(
      { _id: nodeObjectId },
      {
        $set: {
          parentId: parentObjectId,
          path: newPath,
          depth: newDepth,
          source: parent.source,
          updatedAt: new Date(),
        },
      }
    );

    const descendants = await this.findDescendants(node.path, true);
    for (const descendant of descendants) {
      const suffix = descendant.path.slice(node.path.length);
      const descendantId = toObjectId(descendant.id);
      if (!descendantId) continue;
      await collection.updateOne(
        { _id: descendantId },
        {
          $set: {
            path: `${newPath}${suffix}`,
            depth: newDepth + (descendant.depth - node.depth),
            source: parent.source,
            updatedAt: new Date(),
          },
        }
      );
    }

    return this.findById(id);
  },

  async reorder(items: Array<{ id: string; position: number }>): Promise<void> {
    await ensureIndexes();
    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);
    const operations = items
      .map((item) => {
        const objectId = toObjectId(item.id);
        if (!objectId) return null;
        return {
          updateOne: {
            filter: { _id: objectId },
            update: { $set: { position: item.position, updatedAt: new Date() } },
          },
        };
      })
      .filter((operation): operation is NonNullable<typeof operation> => operation !== null);

    if (operations.length > 0) await collection.bulkWrite(operations);
  },

  async softDelete(id: string): Promise<number> {
    await ensureIndexes();
    const node = await this.findById(id);
    if (!node) return 0;

    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);
    const objectId = toObjectId(node.id);
    if (!objectId) return 0;

    const result = await collection.updateMany(
      {
        $or: [{ _id: objectId }, descendantFilter(node.path)],
      },
      { $set: { deletedAt: new Date(), updatedAt: new Date() } }
    );
    return result.modifiedCount;
  },

  async restore(id: string): Promise<number> {
    await ensureIndexes();
    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);
    const node = await this.findById(id, true);
    if (!node) return 0;

    const objectId = toObjectId(node.id);
    if (!objectId) return 0;

    const parent = node.parentId
      ? await this.findById(node.parentId, true)
      : null;
    const rootSlug = parent ? rootSlugFromPath(parent.path) : rootSlugFromPath(node.path);
    const restoredPath = parent
      ? `${parent.path}/${logicalPathSegment(node.slug, rootSlug)}`
      : node.path;
    const restoredDepth = parent ? parent.depth + 1 : node.depth;

    await collection.updateOne(
      { _id: objectId },
      {
        $set: {
          deletedAt: null,
          path: restoredPath,
          depth: restoredDepth,
          updatedAt: new Date(),
        },
      }
    );

    const descendants = await this.findDescendants(node.path, true);
    for (const descendant of descendants) {
      const suffix = descendant.path.slice(node.path.length);
      const descendantId = toObjectId(descendant.id);
      if (!descendantId) continue;
      await collection.updateOne(
        { _id: descendantId },
        {
          $set: {
            deletedAt: null,
            path: `${restoredPath}${suffix}`,
            depth: restoredDepth + (descendant.depth - node.depth),
            updatedAt: new Date(),
          },
        }
      );
    }

    return descendants.length + 1;
  },

  async hardDelete(id: string): Promise<boolean> {
    await ensureIndexes();
    const node = await this.findById(id);
    if (!node) return false;

    const children = await this.findChildren(node.id);
    const productCount = await this.countProducts(node.id);
    if (children.length > 0 || productCount > 0) return false;

    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);
    const objectId = toObjectId(node.id);
    if (!objectId) return false;
    const result = await collection.deleteOne({ _id: objectId });
    return result.deletedCount === 1;
  },

  async countProducts(categoryId: string): Promise<number> {
    const category = await this.findById(categoryId);
    if (!category) return 0;

    const db = await getDb();
    const collection = db.collection(PRODUCT_COLLECTION_NAME);
    return collection.countDocuments({ categories: category.slug });
  },

  /**
   * Counts the products of many categories in a SINGLE query.
   *
   * The category list is rendered with a product count per node; counting one
   * by one turns the public GET /api/categories into an N+1 query storm.
   */
  async countProductsBySlugs(slugs: string[]): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    if (slugs.length === 0) return counts;

    const db = await getDb();
    const collection = db.collection(PRODUCT_COLLECTION_NAME);

    const rows = await collection
      .aggregate([
        { $unwind: "$categories" },
        { $match: { categories: { $in: slugs } } },
        { $group: { _id: "$categories", count: { $sum: 1 } } },
      ])
      .toArray();

    for (const row of rows) {
      counts.set(String(row._id), Number(row.count) || 0);
    }

    return counts;
  },

  async upsertMany(
    categories: Array<{
      name: string;
      slug: string;
      description?: string;
      supplierId: string;
      supplierCategoryId: number;
      defaultProfitMargin?: number;
      /** Slug of the parent category in the supplier taxonomy. */
      parentSlug?: string;
    }>
  ): Promise<{ inserted: number; updated: number }> {
    await ensureIndexes();

    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);
    let inserted = 0;
    let updated = 0;

    for (const cat of categories) {
      // The tree of a NEW category has to be built here: a document inserted
      // without path/depth/source would be invisible to the path based
      // storefront and to the catalog invariants.
      const treeFields = await this.buildSupplierTreeFields(cat);

      const result = await collection.updateOne(
        { slug: cat.slug },
        {
          $set: {
            name: cat.name,
            description: cat.description,
            supplierId: cat.supplierId,
            supplierCategoryId: cat.supplierCategoryId,
            updatedAt: new Date(),
          },
          $setOnInsert: {
            ...treeFields,
            createdAt: new Date(),
          },
        },
        { upsert: true }
      );

      if (result.upsertedId) inserted += 1;
      else updated += 1;
    }

    return { inserted, updated };
  },

  /**
   * Builds the tree fields of a supplier category that does not exist yet.
   *
   * It resolves the parent by its supplier slug and falls back to the
   * Capelletti root, so a new category always lands inside the tree.
   */
  async buildSupplierTreeFields(cat: {
    slug: string;
    parentSlug?: string;
  }): Promise<Record<string, unknown>> {
    const db = await getDb();
    const collection = db.collection(COLLECTION_NAME);

    let parentDoc: CategoryDocument | null = null;
    if (cat.parentSlug) {
      parentDoc = (await collection.findOne({
        slug: cat.parentSlug,
      })) as CategoryDocument | null;
    }

    if (!parentDoc) {
      parentDoc = (await collection.findOne({
        slug: CAPELLETTI_ROOT_SLUG,
      })) as CategoryDocument | null;
    }

    if (!parentDoc) {
      // No parent at all: the category becomes a root of its own.
      return {
        parentId: null,
        path: cat.slug,
        depth: 1,
        source: "supplier",
        position: 0,
        isVisible: true,
        deletedAt: null,
      };
    }

    const parentPath = parentDoc.path ?? parentDoc.slug;
    const rootSlug = parentPath.split("/")[0] ?? CAPELLETTI_ROOT_SLUG;
    const segment = cat.slug.startsWith(`${rootSlug}-`)
      ? cat.slug.slice(rootSlug.length + 1)
      : cat.slug;

    return {
      parentId: parentDoc._id,
      path: `${parentPath}/${segment}`,
      depth: (parentDoc.depth ?? 1) + 1,
      source: "supplier",
      position: 0,
      isVisible: true,
      deletedAt: null,
    };
  },
};
