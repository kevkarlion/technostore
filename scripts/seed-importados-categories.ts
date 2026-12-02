import "dotenv/config";
import { MongoClient, ObjectId } from "mongodb";

/**
 * Creates the `importados` catalog tree.
 *
 * The imported catalog is a separate tree (own leaves, own prices, own
 * margins), so its nodes need their own slugs: every slug is namespaced with
 * the root prefix (`importados-placas-de-video`) while the visible name stays
 * the same and the product keeps a stable public slug.
 *
 * The nodes below cover every category the manually loaded products use
 * today; the admin can grow the tree from there.
 *
 * Idempotent — existing nodes are updated in place, never duplicated.
 *
 * Usage:
 *   DOTENV_CONFIG_PATH=.env.local npx tsx scripts/seed-importados-categories.ts
 *   DOTENV_CONFIG_PATH=.env.local npx tsx scripts/seed-importados-categories.ts -- --dry-run
 */

const DRY_RUN = process.argv.includes("--dry-run");

const IMPORTADOS_ROOT = "importados";

/**
 * The tree to create: [slug, name, parent slug (null = root), counterparty
 * slug in the Capelletti catalog used to inherit the name and the margin].
 */
const NODES: Array<{
  slug: string;
  name?: string;
  parent: string | null;
  counterpart?: string;
}> = [
  { slug: IMPORTADOS_ROOT, name: "Importados", parent: null },
  { slug: "hardware", name: "Hardware", parent: IMPORTADOS_ROOT, counterpart: "hardware" },
  { slug: "computadoras", name: "Computadoras", parent: IMPORTADOS_ROOT, counterpart: "computadoras" },
  { slug: "telefonia", name: "Telefonía", parent: IMPORTADOS_ROOT, counterpart: "telefonia" },
  { slug: "audio", name: "Audio", parent: IMPORTADOS_ROOT, counterpart: "audio" },
  { slug: "gaming", name: "Gaming", parent: IMPORTADOS_ROOT, counterpart: "gaming" },
  { slug: "placas-de-video", name: "Placas de Video", parent: "hardware", counterpart: "placas-de-video" },
  { slug: "notebooks", name: "Notebooks", parent: "computadoras", counterpart: "notebooks" },
  { slug: "celulares", name: "Celulares", parent: "telefonia", counterpart: "celulares" },
  { slug: "parlantes", name: "Parlantes", parent: "audio", counterpart: "parlantes" },
  { slug: "consolas", name: "Consolas", parent: "gaming", counterpart: "consolas" },
];

function importedSlug(slug: string): string {
  return slug === IMPORTADOS_ROOT ? slug : `${IMPORTADOS_ROOT}-${slug}`;
}

async function main() {
  console.log(
    `[Seed] Starting imported catalog seed${
      DRY_RUN ? " (DRY RUN — nothing is written)" : ""
    }...\n`
  );

  const uri = process.env.MONGODB_URI;
  const dbName = process.env.MONGODB_DB_NAME;
  if (!uri || !dbName) {
    console.error(
      "[Seed] Error: MONGODB_URI and MONGODB_DB_NAME must be set in .env.local"
    );
    process.exit(1);
  }

  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db(dbName);
  const collection = db.collection("categories");

  const existing = new Map(
    (await collection.find({}).toArray()).map((doc) => [doc.slug, doc])
  );

  const positions = new Map<string, number>();
  let created = 0;
  let updated = 0;

  // Nodes resolved in this run (created or already present), so a child can
  // resolve a parent that was created moments ago.
  const known = new Map<string, { _id: ObjectId; path: string; depth: number }>();
  for (const [slug, doc] of existing) {
    known.set(slug, {
      _id: doc._id as ObjectId,
      path: (doc.path as string) ?? slug,
      depth: (doc.depth as number) ?? 1,
    });
  }

  // Parents first, so a child can resolve its parent id.
  const ordered = [...NODES].sort(
    (a, b) => Number(a.parent !== null) - Number(b.parent !== null)
  );

  for (const node of ordered) {
    const slug = importedSlug(node.slug);
    const counterpart = node.counterpart
      ? existing.get(node.counterpart)
      : undefined;

    const name = node.name ?? counterpart?.name ?? node.slug;
    const defaultProfitMargin =
      (counterpart?.defaultProfitMargin as number | undefined) ?? undefined;

    let parentId: ObjectId | null = null;
    let parentPath = IMPORTADOS_ROOT;
    let parentDepth = 1;

    if (node.parent) {
      const parentSlug = importedSlug(node.parent);
      const parentDoc = known.get(parentSlug);
      if (!parentDoc) {
        console.error(`[Seed] Parent "${parentSlug}" not found — aborting.`);
        process.exit(1);
      }
      parentId = parentDoc._id;
      parentPath = parentDoc.path;
      parentDepth = parentDoc.depth;
    }

    const logical = slug === IMPORTADOS_ROOT ? slug : slug.slice(`${IMPORTADOS_ROOT}-`.length);
    const path = node.parent
      ? `${parentPath}/${logical}`
      : IMPORTADOS_ROOT;

    const siblingKey = node.parent ?? "__root__";
    const position = positions.get(siblingKey) ?? 0;
    positions.set(siblingKey, position + 1);

    const doc = {
      name,
      slug,
      description:
        node.parent === null
          ? "Productos cargados manualmente por el administrador"
          : `Productos de ${name}`,
      parentId,
      path,
      depth: node.parent === null ? 1 : parentDepth + 1,
      source: "manual" as const,
      position,
      isVisible: true,
      deletedAt: null,
      defaultProfitMargin,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const current = existing.get(slug);
    if (current) {
      if (!DRY_RUN) {
        await collection.updateOne(
          { _id: current._id },
          {
            $set: {
              name: doc.name,
              description: doc.description,
              parentId: doc.parentId,
              path: doc.path,
              depth: doc.depth,
              source: doc.source,
              position: doc.position,
              defaultProfitMargin: doc.defaultProfitMargin,
              updatedAt: doc.updatedAt,
            },
          }
        );
      }
      updated += 1;
      known.set(slug, {
        _id: current._id as ObjectId,
        path: doc.path,
        depth: doc.depth,
      });
      console.log(`[Seed] Updated "${slug}" (${path}).`);
    } else {
      if (DRY_RUN) {
        known.set(slug, {
          _id: new ObjectId(),
          path: doc.path,
          depth: doc.depth,
        });
      } else {
        const result = await collection.insertOne(doc);
        known.set(slug, {
          _id: result.insertedId,
          path: doc.path,
          depth: doc.depth,
        });
      }
      created += 1;
      console.log(`[Seed] Created "${slug}" (${path}).`);
    }
  }

  console.log(`\n[Seed] Nodes created: ${created} | updated: ${updated}`);

  const imported = await collection
    .find({ source: "manual" })
    .sort({ path: 1 })
    .toArray();
  console.log(`[Seed] Imported categories in the collection: ${imported.length}`);
  for (const doc of imported) {
    console.log(`[Seed]   ${doc.path} -> slug "${doc.slug}"`);
  }

  if (DRY_RUN) {
    console.log("\n[Seed] DRY RUN — no changes written.\n");
  } else {
    console.log("\n[Seed] Done.\n");
  }

  await client.close();
}

main().catch((err) => {
  console.error("[Seed] Error:", err);
  process.exit(1);
});
