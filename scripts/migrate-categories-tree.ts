import "dotenv/config";
import { MongoClient, ObjectId } from "mongodb";
import { jotakpCategories } from "../src/lib/scraper/config";

/**
 * Migrates the categories collection to the two-catalog tree.
 *
 * 1. Creates the two roots: `capelletti` (source "supplier") and
 *    `importados` (source "manual").
 * 2. Adds the tree fields to every existing category: `parentId` (ObjectId),
 *    `path`, `depth`, `source`, `position`, `isVisible`, `deletedAt`.
 * 3. Re-parents the 15 current roots under `capelletti`.
 * 4. Creates the indexes that back the tree.
 *
 * The supplier slugs never change, so product references and storefront URLs
 * stay valid.
 *
 * Idempotent — safe to run more than once.
 *
 * Usage:
 *   DOTENV_CONFIG_PATH=.env.local npx tsx scripts/migrate-categories-tree.ts
 *   DOTENV_CONFIG_PATH=.env.local npx tsx scripts/migrate-categories-tree.ts -- --dry-run
 */

const DRY_RUN = process.argv.includes("--dry-run");

const ROOTS = [
  {
    slug: "capelletti",
    name: "Capelletti",
    source: "supplier" as const,
    position: 0,
    description: "Productos del proveedor Cappelletti Informática (scraping)",
  },
  {
    slug: "importados",
    name: "Importados",
    source: "manual" as const,
    position: 1,
    description: "Productos cargados manualmente por el administrador",
  },
];

/** Strips the root prefix from a namespaced slug ("importados-placas-de-video" -> "placas-de-video"). */
function logicalSegment(slug: string, rootSlug: string): string {
  const prefix = `${rootSlug}-`;
  return slug.startsWith(prefix) ? slug.slice(prefix.length) : slug;
}

async function main() {
  console.log(
    `[Migrate] Starting category tree migration${
      DRY_RUN ? " (DRY RUN — nothing is written)" : ""
    }...\n`
  );

  const uri = process.env.MONGODB_URI;
  const dbName = process.env.MONGODB_DB_NAME;
  if (!uri || !dbName) {
    console.error(
      "[Migrate] Error: MONGODB_URI and MONGODB_DB_NAME must be set in .env.local"
    );
    process.exit(1);
  }

  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db(dbName);
  const collection = db.collection("categories");

  // ── 1. Roots ──────────────────────────────────────────────────────────
  const rootIds = new Map<string, ObjectId>();
  for (const root of ROOTS) {
    const existing = await collection.findOne({ slug: root.slug });
    if (existing) {
      rootIds.set(root.slug, existing._id as ObjectId);
      console.log(`[Migrate] Root "${root.slug}" already exists.`);
      continue;
    }

    const doc = {
      name: root.name,
      slug: root.slug,
      description: root.description,
      parentId: null,
      path: root.slug,
      depth: 1,
      source: root.source,
      position: root.position,
      isVisible: true,
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    if (!DRY_RUN) {
      const result = await collection.insertOne(doc);
      rootIds.set(root.slug, result.insertedId);
    } else {
      // Placeholder so the dry run can still resolve the whole tree.
      rootIds.set(root.slug, new ObjectId());
    }
    console.log(`[Migrate] Root "${root.slug}" created (${root.source}).`);
  }

  // ── 2. Tree fields ────────────────────────────────────────────────────
  const docs = await collection.find({}).toArray();
  const bySlug = new Map(docs.map((doc) => [doc.slug, doc]));

  // Order among siblings comes from the curated supplier taxonomy.
  const positionBySlug = new Map<string, number>();
  const positionByParent = new Map<string, Map<string, number>>();
  for (const cat of jotakpCategories) {
    const parentKey = cat.parentId ?? "__root__";
    const siblings = positionByParent.get(parentKey) ?? new Map<string, number>();
    siblings.set(cat.id, siblings.size);
    positionByParent.set(parentKey, siblings);
    positionBySlug.set(cat.id, siblings.size);
  }

  // The new tree is computed in memory first: a child can only be resolved
  // after its parent has been resolved, and the parents may live anywhere in
  // the collection.
  type Resolved = {
    /** The _id of the category itself. */
    id: ObjectId;
    /** The _id of its parent. */
    parentId: ObjectId;
    path: string;
    depth: number;
    source: "supplier" | "manual";
  };

  const resolved = new Map<string, Resolved>();
  const capellettiRootId = rootIds.get("capelletti");
  if (capellettiRootId) {
    resolved.set("capelletti", {
      id: capellettiRootId,
      parentId: null as unknown as ObjectId,
      path: "capelletti",
      depth: 1,
      source: "supplier",
    });
  }
  const importedRootId = rootIds.get("importados");
  if (importedRootId) {
    resolved.set("importados", {
      id: importedRootId,
      parentId: null as unknown as ObjectId,
      path: "importados",
      depth: 1,
      source: "manual",
    });
  }

  const resolving = new Set<string>();

  /**
   * Resolves the tree of a category.
   *
   * The materialized `path` is the authoritative hierarchy: the parent's path
   * is the node's path without its last segment. That makes the script able
   * to REPAIR a broken `parentId` (the path survives it) and to be idempotent
   * (re-running recomputes the same tree).
   *
   * Legacy documents without a path fall back to the old parent slug.
   */
  function resolve(slug: string): Resolved | null {
    const cached = resolved.get(slug);
    if (cached) return cached;

    const doc = bySlug.get(slug);
    if (!doc) return null;
    if (resolving.has(slug)) return null; // cycle guard
    resolving.add(slug);

    let parent: Resolved | null = null;

    const materializedPath = doc.path as string | undefined;
    if (materializedPath && materializedPath.includes("/")) {
      const parentPath = materializedPath.slice(
        0,
        materializedPath.lastIndexOf("/")
      );
      const parentDoc = docs.find((candidate) => candidate.path === parentPath);
      if (parentDoc) parent = resolve(parentDoc.slug);
    }

    if (!parent) {
      const legacyParent = doc.parentId as string | null | undefined;
      if (legacyParent && typeof legacyParent === "string" && bySlug.has(legacyParent)) {
        parent = resolve(legacyParent);
      } else if (legacyParent && ObjectId.isValid(legacyParent)) {
        const parentDoc = docs.find(
          (candidate) => String(candidate._id) === String(legacyParent)
        );
        parent = parentDoc ? resolve(parentDoc.slug) : null;
      } else if (capellettiRootId) {
        // A current root becomes a child of the Capelletti catalog.
        parent = resolved.get("capelletti") ?? null;
      }
    }

    resolving.delete(slug);
    if (!parent) return null;

    const rootSlug = parent.path.split("/")[0] ?? "capelletti";
    const result: Resolved = {
      id: doc._id as ObjectId,
      // The parent id is the PARENT's own _id — not its own parent.
      parentId: parent.id,
      path: `${parent.path}/${logicalSegment(slug, rootSlug)}`,
      depth: parent.depth + 1,
      source: parent.source,
    };
    resolved.set(slug, result);
    return result;
  }

  let updated = 0;
  let skipped = 0;
  const unresolved: string[] = [];

  for (const doc of docs) {
    if (ROOTS.some((root) => root.slug === doc.slug)) continue;

    const next = resolve(doc.slug);
    if (!next) {
      unresolved.push(doc.slug);
      skipped += 1;
      continue;
    }

    const position =
      positionBySlug.get(doc.slug) ??
      (doc.position as number | undefined) ??
      0;

    const fields = {
      parentId: next.parentId,
      path: next.path,
      depth: next.depth,
      source: next.source,
      position,
      isVisible: (doc.isVisible as boolean | undefined) ?? true,
      deletedAt: (doc.deletedAt as Date | null | undefined) ?? null,
      updatedAt: new Date(),
    };

    const changed =
      String(doc.parentId ?? "") !== String(next.parentId) ||
      doc.path !== next.path ||
      doc.depth !== next.depth ||
      doc.source !== next.source ||
      doc.position !== position;

    if (changed) {
      if (!DRY_RUN) await collection.updateOne({ _id: doc._id }, { $set: fields });
      updated += 1;
    } else {
      skipped += 1;
    }
  }

  console.log(`[Migrate] Categories updated: ${updated} | unchanged: ${skipped}`);
  if (unresolved.length > 0) {
    console.log(
      `[Migrate] WARNING: ${unresolved.length} categories without a resolvable parent: ${unresolved
        .slice(0, 10)
        .join(", ")}`
    );
  }

  // ── 3. Indexes ────────────────────────────────────────────────────────
  if (!DRY_RUN) {
    await collection.createIndex({ slug: 1 }, { unique: true });
    await collection.createIndex({ parentId: 1, position: 1 });
    await collection.createIndex({ path: 1 });
    await collection.createIndex({ source: 1, deletedAt: 1 });
    console.log("[Migrate] Indexes ready.");
  }

  // ── 4. Verification ───────────────────────────────────────────────────
  const byPath = await collection
    .aggregate([
      { $group: { _id: "$source", count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ])
    .toArray();
  console.log("[Migrate] Categories by source:", JSON.stringify(byPath));

  const missingPath = await collection.countDocuments({
    $or: [{ path: { $exists: false } }, { depth: { $exists: false } }],
  });
  console.log(`[Migrate] Categories still missing path/depth: ${missingPath}`);

  const roots = await collection.find({ parentId: null }).toArray();
  console.log(
    "[Migrate] Root categories:",
    roots.map((r) => `${r.slug} (${r.source})`).join(", ")
  );

  const sample = await collection
    .find({ path: { $regex: "^capelletti/" } })
    .sort({ path: 1 })
    .limit(3)
    .toArray();
  console.log("[Migrate] Sample migrated paths:");
  for (const doc of sample) {
    console.log(`[Migrate]   ${doc.path} (depth ${doc.depth})`);
  }

  if (DRY_RUN) {
    console.log("\n[Migrate] DRY RUN — no changes written.\n");
  } else {
    console.log("\n[Migrate] Done.\n");
  }

  await client.close();
}

main().catch((err) => {
  console.error("[Migrate] Error:", err);
  process.exit(1);
});
