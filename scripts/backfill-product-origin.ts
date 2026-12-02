import "dotenv/config";
import { MongoClient } from "mongodb";

/**
 * Backfill the explicit `origin` field for every product.
 *
 * The origin used to be implicit: a product was "manual" only because it
 * had no externalId. Now `origin` is a first-class field:
 *
 *   - "supplier": the product comes from the supplier scrape (has externalId)
 *   - "manual":   the product was loaded by hand from the admin
 *
 * The stored value always wins: documents that already have an origin are
 * left untouched, so this script is idempotent and safe to re-run.
 *
 * Also creates the index that backs the admin's origin filter.
 *
 * Usage:
 *   DOTENV_CONFIG_PATH=.env.local npx tsx scripts/backfill-product-origin.ts
 *   DOTENV_CONFIG_PATH=.env.local npx tsx scripts/backfill-product-origin.ts -- --dry-run
 */

const DRY_RUN = process.argv.includes("--dry-run");

async function main() {
  console.log(
    `[Backfill] Starting product origin backfill${
      DRY_RUN ? " (DRY RUN — nothing is written)" : ""
    }...\n`
  );

  const uri = process.env.MONGODB_URI;
  const dbName = process.env.MONGODB_DB_NAME;
  if (!uri || !dbName) {
    console.error(
      "[Backfill] Error: MONGODB_URI and MONGODB_DB_NAME must be set in .env.local"
    );
    process.exit(1);
  }

  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db(dbName);
  const collection = db.collection("products");

  const total = await collection.countDocuments({});

  const alreadySet = await collection.countDocuments({
    origin: { $in: ["manual", "supplier"] },
  });

  const pendingSupplier = await collection.countDocuments({
    origin: { $nin: ["manual", "supplier"] },
    externalId: { $exists: true, $ne: null },
  });

  const pendingManual = await collection.countDocuments({
    origin: { $nin: ["manual", "supplier"] },
    externalId: { $in: [null] },
  });

  console.log(`[Backfill] Database: ${dbName}`);
  console.log(`[Backfill] Total products: ${total}`);
  console.log(`[Backfill] Origin already set: ${alreadySet}`);
  console.log(`[Backfill] To set as "supplier": ${pendingSupplier}`);
  console.log(`[Backfill] To set as "manual":   ${pendingManual}\n`);

  if (DRY_RUN) {
    console.log("[Backfill] DRY RUN — no changes written.\n");
    await client.close();
    return;
  }

  const supplierResult = await collection.updateMany(
    {
      origin: { $nin: ["manual", "supplier"] },
      externalId: { $exists: true, $ne: null },
    },
    { $set: { origin: "supplier" } }
  );

  const manualResult = await collection.updateMany(
    {
      origin: { $nin: ["manual", "supplier"] },
      externalId: { $in: [null] },
    },
    { $set: { origin: "manual" } }
  );

  console.log(
    `[Backfill] Updated ${supplierResult.modifiedCount} products to "supplier".`
  );
  console.log(
    `[Backfill] Updated ${manualResult.modifiedCount} products to "manual".`
  );

  // Index that backs the admin origin filter (origin + status + newest first).
  await collection.createIndex(
    { origin: 1, status: 1, createdAt: -1 },
    { name: "idx_product_origin_status" }
  );
  console.log("[Backfill] Index idx_product_origin_status ready.\n");

  // Verification
  const byOrigin = await collection
    .aggregate([
      { $group: { _id: "$origin", count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ])
    .toArray();

  console.log("[Backfill] Products by origin:");
  for (const row of byOrigin) {
    console.log(`[Backfill]   ${row._id ?? "(sin origin)"}: ${row.count}`);
  }

  const withoutOrigin = await collection.countDocuments({
    origin: { $nin: ["manual", "supplier"] },
  });
  console.log(`[Backfill] Products still without origin: ${withoutOrigin}\n`);

  await client.close();
}

main().catch((err) => {
  console.error("[Backfill] Error:", err);
  process.exit(1);
});
