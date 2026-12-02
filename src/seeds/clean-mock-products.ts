import "dotenv/config";
import { getDb } from "@/config/db";

/**
 * Borra productos mockeados del seed-mock-margins.ts.
 * Los productos mock tienen categorías como: teclado, mouse, auriculares, monitor, gpu, cpu,
 * gabinete, fuente, silla, joystick, streaming, parlantes, almacenamiento, mother,
 * monitorAcc, cable, webcam, microfono, mousepad, router
 *
 * Los productos reales del scraper tienen supplier: "jotakp" y los cargados a
 * mano en el admin tienen origin: "manual". OJO: algunas categorías mock
 * (parlantes, almacenamiento, cable) coinciden con categorías reales, así que
 * borrar por categoría sola mataba productos reales. El seed mock se
 * reconoce por sus imágenes de picsum.photos: ese es el único criterio.
 *
 * Uso: DOTENV_CONFIG_PATH=.env.local npx tsx src/seeds/clean-mock-products.ts
 */

/**
 * Los productos del seed mock son los únicos con imágenes de picsum.photos
 * y sin externalId. Un producto cargado a mano en el admin puede tener una
 * categoría que coincide con una mock (teclado, mouse, parlantes,
 * almacenamiento, cable, router, ...), así que la categoría no sirve para
 * distinguirlos.
 */
const MOCK_PRODUCT_FILTER = {
  imageUrls: /picsum\.photos/,
  externalId: { $in: [null] },
};

async function clean() {
  const db = await getDb();
  const collection = db.collection("products");

  // Contar total antes
  const totalBefore = await collection.countDocuments();
  console.log(`📊 Total de productos antes: ${totalBefore}`);

  // Contar productos reales del scraper
  const realProducts = await collection.countDocuments({ supplier: "jotakp" });
  console.log(`🏪 Productos reales (jotakp): ${realProducts}`);

  // Contar productos mock (los del seed: imagenes de picsum.photos)
  const mockProducts = await collection.countDocuments(MOCK_PRODUCT_FILTER);
  console.log(`🎭 Productos mock a borrar: ${mockProducts}`);

  // Borrar productos mock (imagenes de picsum.photos y sin externalId)
  const result = await collection.deleteMany(MOCK_PRODUCT_FILTER);

  const totalAfter = await collection.countDocuments();
  console.log(`🗑️ Productos borrados: ${result.deletedCount}`);
  console.log(`📊 Total de productos después: ${totalAfter}`);
}

clean().then(() => process.exit());
