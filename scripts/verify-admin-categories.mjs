/**
 * Verificación del flujo de categorías en /admin con un navegador real.
 *
 * 1. login
 * 2. sección Categorías: la rama Capelletti es solo lectura, Importados no
 * 3. alta rápida desde el form de producto (hijo y nieto)
 * 4. aviso de visibilidad
 *
 * Uso: node scripts/verify-admin-categories.mjs
 */
import { chromium } from "playwright";
import "dotenv/config";
import { MongoClient } from "mongodb";

const BASE = process.env.ADMIN_BASE_URL || "http://localhost:3121";
const EMAIL = process.env.ADMIN_EMAIL;
const PASSWORD = process.env.ADMIN_PASSWORD;
const stamp = Date.now();

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "OK  " : "FALLA"} ${name}${detail ? ` — ${detail}` : ""}`);
}

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();

const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});

try {
  // ── 1. Login ──────────────────────────────────────────────────────────
  await page.goto(`${BASE}/admin/login`, { waitUntil: "networkidle" });
  await page.fill('input[type="email"]', EMAIL);
  await page.fill('input[type="password"]', PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL((url) => !url.pathname.includes("/login"), { timeout: 20000 });
  check("login en /admin", true, page.url());

  // ── 2. Sección Categorías ─────────────────────────────────────────────
  await page.goto(`${BASE}/admin`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  // El deep-link ?section=... no funciona para ninguna seccion (bug
  // preexistente del sync de URL), asi que se entra por el sidebar, que es
  // el camino real del usuario.
  await page
    .locator('nav button:has-text("Categorías"), nav button[title="Categorías"]')
    .first()
    .click();
  await page.waitForSelector("text=Dos catálogos, dos reglas distintas", { timeout: 30000 });
  await page.waitForTimeout(1500);
  check("la URL de la sección es ?section=categories", page.url().includes("section=categories"), page.url());

  const body = await page.textContent("body");
  check("la sección Categorías existe en el admin", body.includes("Dos catálogos, dos reglas distintas"));

  const sidebar = await page.textContent("aside");
  check("el sidebar tiene la entrada Categorías", sidebar.includes("Categorías"));

  const readRowButtons = async (name) =>
    page.evaluate((nodeName) => {
      const nodes = Array.from(document.querySelectorAll("p"));
      const target = nodes.find((p) => p.textContent?.trim() === nodeName);
      if (!target) return { found: false, buttons: [] };
      let el = target.parentElement;
      while (
        el &&
        !Array.from(el.querySelectorAll("button")).some((b) => {
          const label = b.getAttribute("aria-label") || "";
          return (
            /Editar|Mover|Eliminar|Nueva subcategoría|Subir|Bajar/.test(label) &&
            label.endsWith(nodeName)
          );
        })
      ) {
        el = el.parentElement;
      }
      const buttons = el ? Array.from(el.querySelectorAll("button")).map((b) => b.getAttribute("aria-label") || b.textContent || "") : [];
      return { found: true, buttons };
    }, name);

  const capReadOnly = await readRowButtons("Capelletti");
  check(
    "Capelletti aparece en el árbol",
    capReadOnly.found,
    capReadOnly.found ? "" : "no se encontró el nodo"
  );
  const capButtons = (capReadOnly.buttons || []).filter((b) => /Editar|Mover|Eliminar|Nueva subcategoría|Subir|Bajar/.test(b || ""));
  check("Capelletti es de solo lectura (sin acciones de edición)", capButtons.length === 0, capButtons.join(", "));

  const importedActions = await readRowButtons("Hardware");
  check(
    "Importados > Hardware tiene las acciones de gestión",
    importedActions.found &&
      importedActions.buttons.some((b) => /Editar/.test(b || "")) &&
      importedActions.buttons.some((b) => /Mover/.test(b || "")) &&
      importedActions.buttons.some((b) => /Eliminar/.test(b || "")) &&
      importedActions.buttons.some((b) => /Nueva subcategoría/.test(b || "")),
    importedActions.buttons.join(", ")
  );

  // ── 3. Alta rápida desde el form de producto ─────────────────────────
  await page.goto(`${BASE}/admin`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  await page
    .locator('nav button:has-text("Productos"), nav button[title="Productos"]')
    .first()
    .click();
  await page.waitForTimeout(1500);
  await page.click('button:has-text("Nuevo")');
  await page.waitForSelector("text=Nuevo Producto", { timeout: 15000 });

  // Abrir el selector de categorías
  const selectorTrigger = page.locator('button:has-text("Seleccionar categorías")');
  await selectorTrigger.waitFor({ timeout: 20000 });
  check("el form de producto tiene el selector de categorías", (await selectorTrigger.count()) > 0);
  await selectorTrigger.click();
  await page.waitForTimeout(800);

  const createControl = page.locator('button:has-text("+ Nueva categoría / subcategoría")');
  check("el selector ofrece el alta rápida", (await createControl.count()) > 0);

  // Crear un HIJO (padre = raíz Importados)
  await createControl.click();
  await page.waitForTimeout(500);
  const nameInput = page.locator('input[placeholder*="Nombre"], input[type="text"]').last();
  await nameInput.fill(`QA Verif ${stamp}`);
  const parentSelect = page.locator("select").last();
  const options = await parentSelect.locator("option").allTextContents();
  check("el mini-form ofrece la raíz Importados y sus hijos", options.some((o) => /Importados/.test(o)), options.join(" | "));

  await page.getByRole("button", { name: "Crear", exact: true }).last().click();
  await page.waitForTimeout(2500);

  const createdHijo = await page.evaluate(
    (s) => document.body.innerText.includes(`QA Verif ${s}`),
    stamp
  );
  check("el hijo creado aparece en el árbol", createdHijo);

  // Crear un NIETO (padre = el hijo recién creado)
  const createControl2 = page.locator('button:has-text("+ Nueva categoría / subcategoría")');
  await createControl2.click();
  await page.waitForTimeout(500);
  await page.locator('input[type="text"]').last().fill(`QA Verif Hijo ${stamp}`);
  const parentSelect2 = page.locator("select").last();
  const opts2 = await parentSelect2.locator("option").allTextContents();
  check("el mini-form ofrece el hijo recién creado como padre", opts2.some((o) => o.includes(`QA Verif ${stamp}`)), opts2.join(" | "));
  await parentSelect2.selectOption({ label: `QA Verif ${stamp}` });
  await page.getByRole("button", { name: "Crear", exact: true }).last().click();
  await page.waitForTimeout(2500);

  const createdNieto = await page.evaluate(
    (s) => document.body.innerText.includes(`QA Verif Hijo ${s}`),
    stamp
  );
  check("el nieto creado aparece en el árbol", createdNieto);

  // ── 4. Selección con cadena de ancestros ────────────────────────────
  const triggerText = await page
    .locator('button:has-text("seleccionada"), button:has-text("Seleccionar categorías")')
    .first()
    .textContent();
  check(
    "al crear el nieto queda seleccionado con su padre (cadena de ancestros)",
    /2 categor[ií]as seleccionadas/.test(triggerText || ""),
    (triggerText || "").trim()
  );

  // ── 5. Aviso de visibilidad ──────────────────────────────────────────
  const notice = await page.textContent("body");
  check(
    "el form avisa que la categoría importada no se ve en el storefront",
    /todavía no se verá en las categorías del storefront|no se verá en las categorías/i.test(notice)
  );

  await page.screenshot({ path: "/tmp/admin-producto-categorias.png", fullPage: false });

  // ── 6. Backups: el nombre duplicado se rechaza ──────────────────────
  await page.click('button:has-text("+ Nueva categoría / subcategoría")');
  await page.waitForTimeout(400);
  await page.locator('input[type="text"]').last().fill(`QA Verif ${stamp}`);
  await page.getByRole("button", { name: "Crear", exact: true }).last().click();
  await page.waitForTimeout(2000);
  const dupMessage = await page.textContent("body");
  check("el nombre duplicado se rechaza con un mensaje claro", /Ya existe una categoría con ese nombre/i.test(dupMessage));

  await page.screenshot({ path: "/tmp/admin-producto-duplicado.png", fullPage: false });
} catch (err) {
  check("flujo completo sin excepciones", false, String(err).slice(0, 300));
} finally {
  const realErrors = errors.filter((e) => !/favicon|Download the React DevTools/i.test(e));
  if (realErrors.length) {
    console.log("\nErrores de consola:");
    for (const e of realErrors.slice(0, 5)) console.log("  -", e.slice(0, 200));
  }
  await browser.close();

  // Limpieza: las categorias de prueba que se crearon quedan en la base.
  if (process.env.MONGODB_URI && process.env.MONGODB_DB_NAME) {
    const client = new MongoClient(process.env.MONGODB_URI);
    await client.connect();
    const categories = client
      .db(process.env.MONGODB_DB_NAME)
      .collection("categories");
    const result = await categories.deleteMany({ name: /^QA Verif/ });
    console.log(`\nLimpieza: ${result.deletedCount} categorias de prueba eliminadas.`);
    await client.close();
  }
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} verificaciones OK`);
console.log(`SELLADO=${stamp}`);
if (failed.length) process.exit(1);
