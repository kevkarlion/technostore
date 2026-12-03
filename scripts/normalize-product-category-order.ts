import "dotenv/config";
import { MongoClient } from "mongodb";

/**
 * Normalizes the category order of the products: the most specific category
 * (the leaf) comes first, then its ancestors.
 *
 * The first slug is the one the admin list shows, the one the product page
 * links to and the one the default profit margin is inherited from, so it has
 * to be the leaf.
 *
 * Idempotent — safe to run more than once.
 *
 * Usage:
 *   DOTENV_CONFIG_PATH=.env.local npx tsx scripts/normalize-product-category-order.ts
 *   DOTENV_CONFIG_PATH=.env.local npx tsx scripts/normalize-product-category-order.ts -- --dry-run
 */

const DRY_RUN = process.argv.includes("--dry-run");

async function main() {
  console.log(
    `[Normalize] Starting category order normalization${
      DRY_RUN ? " (DRY RUN — nothing is written)" : ""
    }...\n`
  );

  const uri = process.env.MONGODB_URI;
  const dbName = process.env.MONGODB_DB_NAME;
  if (!uri || !dbName) {
    console.error(
      "[Normalize] Error: MONGODB_URI and MONGODB_DB_NAME must be set in .env.local"
    );
    process.exit(1);
  }

  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db(dbName);
  const products = db.collection("products");
  const categories = db.collection("categories");

  const depthBySlug = new Map<string, number>();
  for (const doc of await categories.find({}).project({ slug: 1, depth: 1 }).toArray()) {
    depthBySlug.set(doc.slug as string, (doc.depth as number) ?? 1);
  }

  const candidates = await products
    .find({ categories: { $exists: true, $ne: [] } })
    .project({ _id: 1, name: 1, categories: 1 })
    .toArray();

  let updated = 0;
  let unchanged = 0;

  for (const product of candidates) {
    const current = (product.categories as string[]) ?? [];
    if (current.length < 2) {
      unchanged += 1;
      continue;
    }

    const sorted = [...current].sort(
      (a, b) => (depthBySlug.get(b) ?? 0) - (depthBySlug.get(a) ?? 0)
    );

    if (JSON.stringify(sorted) === JSON.stringify(current)) {
      unchanged += 1;
      continue;
    }

    if (!DRY_RUN) {
      await products.updateOne(
        { _id: product._id },
        { $set: { categories: sorted, updatedAt: new Date() } }
      );
    }

    updated += 1;
    console.log(
      `[Normalize] "${(product.name as string).slice(0, 60)}" → [${sorted.join(", ")}]`
    );
  }

  console.log(`\n[Normalize] Products updated: ${updated} | unchanged: ${unchanged}`);

  if (DRY_RUN) {
    console.log("\n[Normalize] DRY RUN — no changes written.\n");
  } else {
    console.log("\n[Normalize] Done.\n");
  }

  await client.close();
}

main().catch((err) => {
  console.error("[Normalize] Error:", err);
  process.exit(1);
});
