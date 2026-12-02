import "dotenv/config";
import { MongoClient } from "mongodb";

/**
 * Re-points the manually loaded products to the imported catalog.
 *
 * The imported catalog is a separate tree, so its leaves have their own
 * namespaced slugs (`importados-placas-de-video`). A manual product that
 * points to `placas-de-video` (a Capelletti leaf) is re-pointed to its
 * imported counterpart, keeping the same number of categories so the product
 * keeps listing under both its leaf and its parent.
 *
 * The storefront does not publish the imported catalog yet, so running this
 * would take the manual products out of the category pages of the current
 * catalog. Use `--rollback` to bring them back to the Capelletti leaves.
 *
 * Products that are already migrated are left untouched, so the script is
 * idempotent.
 *
 * Usage:
 *   DOTENV_CONFIG_PATH=.env.local npx tsx scripts/migrate-manual-products.ts
 *   DOTENV_CONFIG_PATH=.env.local npx tsx scripts/migrate-manual-products.ts -- --rollback
 *   DOTENV_CONFIG_PATH=.env.local npx tsx scripts/migrate-manual-products.ts -- --dry-run
 */

const DRY_RUN = process.argv.includes("--dry-run");
const ROLLBACK = process.argv.includes("--rollback");
const IMPORTADOS_ROOT = "importados";

async function main() {
  console.log(
    `[Migrate] Starting manual products migration${
      ROLLBACK ? " (ROLLBACK — back to the Capelletti leaves)" : ""
    }${DRY_RUN ? " (DRY RUN — nothing is written)" : ""}...\n`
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
  const products = db.collection("products");
  const categories = db.collection("categories");

  const importedSlugs = new Set(
    (
      await categories.find({ source: "manual" }).project({ slug: 1 }).toArray()
    ).map((doc) => doc.slug as string)
  );

  const manual = await products
    .find({ origin: "manual" })
    .project({ name: 1, categories: 1, status: 1 })
    .toArray();

  console.log(`[Migrate] Manual products: ${manual.length}`);
  console.log(`[Migrate] Imported category slugs available: ${importedSlugs.size}\n`);

  let updated = 0;
  let unchanged = 0;
  const unmapped = new Set<string>();

  for (const product of manual) {
    const current = (product.categories ?? []) as string[];
    if (current.length === 0) {
      unchanged += 1;
      continue;
    }

    const next: string[] = [];
    for (const slug of current) {
      if (ROLLBACK) {
        // Back to the Capelletti leaf the product had before the migration.
        next.push(
          slug.startsWith(`${IMPORTADOS_ROOT}-`)
            ? slug.slice(IMPORTADOS_ROOT.length + 1)
            : slug
        );
        continue;
      }

      const candidate = `${IMPORTADOS_ROOT}-${slug}`;
      if (importedSlugs.has(candidate)) {
        next.push(candidate);
      } else if (importedSlugs.has(slug)) {
        next.push(slug);
      } else {
        unmapped.add(slug);
        next.push(slug);
      }
    }

    if (!DRY_RUN) {
      await products.updateOne(
        { _id: product._id },
        { $set: { categories: next, updatedAt: new Date() } }
      );
    }

    updated += 1;
    console.log(
      `[Migrate] "${product.name}" → [${next.join(", ")}] (was [${current.join(", ")}])`
    );
  }

  console.log(`\n[Migrate] Products updated: ${updated} | unchanged: ${unchanged}`);
  if (unmapped.size > 0) {
    console.log(
      `[Migrate] WARNING: ${unmapped.size} categories had no imported counterpart and were kept as they were: ${[
        ...unmapped,
      ].join(", ")}`
    );
  }

  const stillOnSupplier = await products.countDocuments({
    origin: "manual",
    categories: { $not: { $elemMatch: { $in: [...importedSlugs] } } },
  });
  console.log(
    `[Migrate] Manual products still pointing only at Capelletti leaves: ${stillOnSupplier}`
  );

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
