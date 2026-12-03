"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, ChevronRight, Loader2 } from "lucide-react";
import { IMPORTADOS_ROOT_SLUG } from "@/domain/catalog";

export interface CategoryDropdownCategory {
  id: string;
  name: string;
  slug: string;
  parentId?: string | null;
  path?: string;
  depth?: number;
  source?: "supplier" | "manual";
  children?: CategoryDropdownCategory[];
}

/** Shape of a category created through the quick creation mini-form. */
export interface CategoryDropdownCreatedCategory {
  id: string;
  name: string;
  slug: string;
  parentId?: string | null;
}

interface CategoryDropdownProps {
  categories: CategoryDropdownCategory[];
  selected: Set<string>;
  onChange: (slugs: Set<string>) => void;
  loading?: boolean;
  /** Called after a category is created from the quick creation mini-form. */
  onCategoryCreated?: (created: CategoryDropdownCreatedCategory) => void;
}

interface TreeNode extends CategoryDropdownCategory {
  children: TreeNode[];
}

function toTreeNode(category: CategoryDropdownCategory): TreeNode {
  return {
    ...category,
    children: (category.children ?? []).map(toTreeNode),
  };
}

function buildTree(categories: CategoryDropdownCategory[]): TreeNode[] {
  if (categories.some((category) => category.children?.length)) {
    return categories.map(toTreeNode);
  }

  const nodes = new Map<string, TreeNode>();
  for (const category of categories) {
    nodes.set(category.id, { ...category, children: [] });
  }

  const roots: TreeNode[] = [];
  for (const category of categories) {
    const node = nodes.get(category.id)!;
    const parent = category.parentId ? nodes.get(category.parentId) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  return roots;
}

function collectDescendants(node: TreeNode): TreeNode[] {
  return node.children.flatMap((child) => [child, ...collectDescendants(child)]);
}

/**
 * Maps every node slug to its ancestors inside the received tree.
 *
 * The roots are the catalogs themselves, not categories of a product, so
 * they are never part of the chain: a child of a root has no ancestor and
 * a grandchild has its parent (the "hijo") as its only ancestor.
 */
function buildAncestorMap(roots: TreeNode[]): Map<string, TreeNode[]> {
  const map = new Map<string, TreeNode[]>();

  const walk = (node: TreeNode, ancestors: TreeNode[]) => {
    map.set(node.slug, ancestors);
    for (const child of node.children) walk(child, [...ancestors, node]);
  };

  for (const root of roots) {
    for (const child of root.children) walk(child, []);
  }

  return map;
}

/**
 * Returns the slug plus the chain of ancestors (inside the received tree)
 * of the given category slug. Roots are excluded from the chain.
 */
/**
 * Orders the category slugs of a product from the most specific to the
 * least specific one (the leaf first, then its ancestors).
 *
 * The first slug is the one the admin list and the product page show, and the
 * one the default profit margin is inherited from, so it has to be the most
 * specific category of the product.
 */
export function sortBySpecificity(
  slugs: string[],
  categories: CategoryDropdownCategory[]
): string[] {
  const depthBySlug = new Map<string, number>();

  const walk = (nodes: CategoryDropdownCategory[]) => {
    for (const node of nodes) {
      depthBySlug.set(node.slug, node.depth ?? 1);
      if (node.children) walk(node.children);
    }
  };
  walk(categories);

  return [...slugs].sort(
    (a, b) => (depthBySlug.get(b) ?? 0) - (depthBySlug.get(a) ?? 0)
  );
}

export function categoryChainFor(
  categories: CategoryDropdownCategory[],
  slug: string
): string[] {
  const roots = buildTree(categories);
  const ancestors = buildAncestorMap(roots);
  return [slug, ...(ancestors.get(slug) ?? []).map((ancestor) => ancestor.slug)];
}

function catalogLabel(node: TreeNode): string {
  if (node.slug === "capelletti" || node.source === "supplier") {
    return "Capelletti";
  }
  return "Importados";
}

/** Translates a backend error into a readable admin message. */
function friendlyCreateError(message?: string): string {
  if (!message) return "No se pudo crear la categoría";
  if (/already a category named/i.test(message)) {
    return "Ya existe una categoría con ese nombre bajo este padre";
  }
  if (/capelletti/i.test(message)) {
    return "La taxonomía de Capelletti la gestiona el scraper";
  }
  return message;
}

export default function CategoryDropdown({
  categories,
  selected,
  onChange,
  loading,
  onCategoryCreated,
}: CategoryDropdownProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const roots = useMemo(() => buildTree(categories), [categories]);
  const ancestors = useMemo(() => buildAncestorMap(roots), [roots]);

  const [showCreate, setShowCreate] = useState(false);
  // Modo del mini-form: "category" crea un HIJO de Importados (nivel 2),
  // "subcategory" crea un NIETO (nivel 3) y siempre necesita un hijo debajo.
  const [createMode, setCreateMode] = useState<"category" | "subcategory">(
    "category"
  );
  const [createName, setCreateName] = useState("");
  const [createParentId, setCreateParentId] = useState("");
  // Cuando el padre (hijo) todavía no existe, se crea en el momento.
  const [createNewParentName, setCreateNewParentName] = useState("");
  const [creatingNewParent, setCreatingNewParent] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // The quick creation entry point only exists for the imported catalog:
  // the Capelletti taxonomy belongs to the scraper.
  const importedRoot =
    roots.find((root) => root.slug === IMPORTADOS_ROOT_SLUG) ?? null;
  const canCreate = importedRoot !== null;

  // Los hijos de Importados: son los padres posibles de una subcategoria.
  const childOptions = useMemo(() => {
    if (!importedRoot) return [];
    return importedRoot.children.map((child) => ({
      id: child.id,
      name: child.name,
    }));
  }, [importedRoot]);

  // Centinela del boton de radio: "crear la categoria padre".
  const NEW_PARENT_OPTION = "__new_parent__";

  useEffect(() => {
    if (!open) return;
    const handler = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  const toggle = (slug: string) => {
    const next = new Set(selected);
    if (next.has(slug)) {
      // Deselecting removes the node, its descendants and its ancestors.
      next.delete(slug);
      for (const ancestor of ancestors.get(slug) ?? []) next.delete(ancestor.slug);
      const node = findNode(roots, slug);
      if (node) {
        for (const descendant of collectDescendants(node)) {
          next.delete(descendant.slug);
        }
      }
    } else {
      // Selecting adds the node and the chain of its ancestors.
      next.add(slug);
      for (const ancestor of ancestors.get(slug) ?? []) next.add(ancestor.slug);
    }
    onChange(next);
  };

  const toggleSubtree = (node: TreeNode) => {
    const descendants = collectDescendants(node);
    const next = new Set(selected);
    const allSelected = descendants.every((child) => next.has(child.slug));

    // The chain of the subtree: the ancestors of the selected descendants
    // plus the ancestors of the subtree root itself (never the catalog root).
    const chain = new Set<string>();
    for (const descendant of descendants) {
      for (const ancestor of ancestors.get(descendant.slug) ?? []) {
        chain.add(ancestor.slug);
      }
    }
    for (const ancestor of ancestors.get(node.slug) ?? []) {
      chain.add(ancestor.slug);
    }

    for (const child of descendants) {
      if (allSelected) next.delete(child.slug);
      else next.add(child.slug);
    }
    for (const slug of chain) {
      if (allSelected) next.delete(slug);
      else next.add(slug);
    }
    onChange(next);
  };

  const openCreateForm = () => {
    setShowCreate(true);
    setCreateError(null);
    setCreateName("");
    setCreateMode("category");
    setCreateParentId("");
    setCreateNewParentName("");
  };

  /** Crea una categoría y devuelve el objeto creado (o null). */
  const postCategory = async (name: string, parentId: string) => {
    const response = await fetch("/api/categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, parentId }),
    });
    const data = await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(friendlyCreateError(data?.message));
    }

    return {
      id: data.id,
      name: data.name,
      slug: data.slug,
      parentId: data.parentId ?? null,
    };
  };

  const handleCreate = async () => {
    const name = createName.trim();
    if (!name) {
      setCreateError(
        createMode === "category"
          ? "Escribe un nombre para la categoría"
          : "Escribe un nombre para la subcategoría"
      );
      return;
    }

    if (!importedRoot) {
      setCreateError("No se encontró el catálogo Importados");
      return;
    }

    setCreating(true);
    setCreateError(null);
    try {
      let created: { id: string; name: string; slug: string; parentId: string | null };

      if (createMode === "category") {
        // HIJO: el padre es Importados y no se elige.
        created = await postCategory(name, importedRoot.id);
      } else {
        // NIETO: siempre necesita un hijo debajo.
        let parentId = createParentId;

        if (!parentId) {
          setCreateError(
            "Elegí la categoría padre de la subcategoría"
          );
          return;
        }

        if (parentId === NEW_PARENT_OPTION) {
          const parentName = createNewParentName.trim();
          if (!parentName) {
            setCreateError(
              "Escribe el nombre de la categoría padre"
            );
            return;
          }

          // Primero se crea la categoría (hijo) que va a hacer de padre.
          setCreatingNewParent(true);
          const parent = await postCategory(parentName, importedRoot.id);
          setCreatingNewParent(false);
          parentId = parent.id;
        }

        created = await postCategory(name, parentId);
      }

      onCategoryCreated?.(created);
      setShowCreate(false);
      setCreateName("");
      setCreateParentId("");
      setCreateNewParentName("");
    } catch (err) {
      setCreatingNewParent(false);
      setCreateError(
        err instanceof Error ? err.message : "No se pudo crear la categoría"
      );
    } finally {
      setCreating(false);
    }
  };

  const renderNode = (node: TreeNode, depth: number) => {
    const descendants = collectDescendants(node);
    const selectedCount = descendants.filter((child) => selected.has(child.slug)).length;
    const allSelected = descendants.length > 0 && selectedCount === descendants.length;
    const isLeaf = node.children.length === 0;

    return (
      <div key={node.id}>
        <div
          className="flex items-center gap-2 py-1.5 pr-3 text-sm hover:bg-slate-800"
          style={{ paddingLeft: `${12 + depth * 20}px` }}
        >
          {node.children.length > 0 ? (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--foreground-muted)]" />
          ) : (
            <span className="w-3.5 shrink-0" />
          )}
          <input
            type="checkbox"
            aria-label={node.name}
            checked={isLeaf ? selected.has(node.slug) : allSelected}
            onChange={() => (isLeaf ? toggle(node.slug) : toggleSubtree(node))}
            className="h-4 w-4 shrink-0 accent-emerald-500"
          />
          <span
            className={
              selected.has(node.slug)
                ? "text-[var(--foreground)]"
                : "text-[var(--foreground-muted)]"
            }
          >
            {node.name}
          </span>
          {node.children.length > 0 && (
            <button
              type="button"
              onClick={() => toggleSubtree(node)}
              className="ml-auto text-xs text-emerald-500 hover:text-emerald-400"
            >
              {allSelected
                ? "Deseleccionar subárbol"
                : `Seleccionar todo el subárbol (${descendants.length})`}
            </button>
          )}
        </div>
        {node.children.map((child) => renderNode(child, depth + 1))}
      </div>
    );
  };

  const totalSelected = selected.size;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex w-full items-center justify-between rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm transition hover:border-slate-600"
      >
        <span
          className={
            totalSelected > 0
              ? "text-[var(--foreground)]"
              : "text-[var(--foreground-muted)]"
          }
        >
          {loading
            ? "Cargando..."
            : totalSelected > 0
            ? `${totalSelected} categoría${totalSelected !== 1 ? "s" : ""} seleccionada${totalSelected !== 1 ? "s" : ""}`
            : "Seleccionar categorías"}
        </span>
        <ChevronDown
          className={`h-4 w-4 text-[var(--foreground-muted)] transition ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-lg border border-slate-700 bg-slate-950 shadow-2xl">
          {loading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-[var(--foreground-muted)]" />
            </div>
          ) : roots.length === 0 ? (
            <p className="px-3 py-4 text-center text-sm text-[var(--foreground-muted)]">
              No hay categorías disponibles
            </p>
          ) : (
            <div className="py-1">
              {roots.map((root) => (
                <section key={root.id} className="border-b border-slate-800 py-1 last:border-b-0">
                  <div className="flex items-center gap-2 px-3 py-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[var(--foreground)]">
                      {catalogLabel(root)}
                    </span>
                    {root.children.length > 0 && (
                      <button
                        type="button"
                        onClick={() => toggleSubtree(root)}
                        className="ml-auto text-xs text-emerald-500 hover:text-emerald-400"
                      >
                        {collectDescendants(root).every((child) => selected.has(child.slug))
                          ? "Deseleccionar subárbol"
                          : `Seleccionar todo el subárbol (${collectDescendants(root).length})`}
                      </button>
                    )}
                  </div>
                  {root.children.map((child) => renderNode(child, 0))}
                </section>
              ))}
            </div>
          )}

          {canCreate && (
            <div className="border-t border-slate-800 p-2">
              {!showCreate ? (
                <button
                  type="button"
                  onClick={openCreateForm}
                  className="w-full rounded-lg px-2 py-1.5 text-left text-sm text-emerald-400 transition hover:bg-slate-800"
                >
                  + Nueva categoría / subcategoría
                </button>
              ) : (
                <div className="space-y-3">
                  {/* Modo: una categoria (hijo) o una subcategoria (nieto) */}
                  <div
                    role="tablist"
                    aria-label="Tipo de categoría a crear"
                    className="flex gap-1 rounded-lg border border-slate-800 bg-slate-950/60 p-1"
                  >
                    {(
                      [
                        ["category", "Nueva categoría"],
                        ["subcategory", "Nueva subcategoría"],
                      ] as const
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        role="tab"
                        aria-selected={createMode === mode}
                        onClick={() => {
                          setCreateMode(mode);
                          setCreateError(null);
                        }}
                        className={`flex-1 rounded-md px-2 py-1 text-xs font-medium transition ${
                          createMode === mode
                            ? "bg-[var(--accent)] text-zinc-900"
                            : "text-[var(--foreground-muted)] hover:text-[var(--foreground)]"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <input
                    type="text"
                    value={createName}
                    onChange={(event) => setCreateName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        handleCreate();
                      }
                    }}
                    placeholder={
                      createMode === "category"
                        ? "Nombre de la categoría"
                        : "Nombre de la subcategoría"
                    }
                    aria-label={
                      createMode === "category"
                        ? "Nombre de la nueva categoría"
                        : "Nombre de la nueva subcategoría"
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm text-[var(--foreground)] placeholder:text-[var(--foreground-muted)] focus:border-emerald-500 focus:outline-none"
                  />

                  {createMode === "category" ? (
                    <p className="text-xs text-[var(--foreground-muted)]">
                      Se creará dentro de{" "}
                      <span className="font-medium text-[var(--foreground)]">
                        Importados
                      </span>
                      .
                    </p>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-xs font-medium text-[var(--foreground-muted)]">
                        Categoría padre:
                      </p>
                      <div
                        role="radiogroup"
                        aria-label="Categoría padre de la subcategoría"
                        className="space-y-1"
                      >
                        {childOptions.map((option) => (
                          <label
                            key={option.id}
                            className="flex cursor-pointer items-center gap-2 text-sm text-[var(--foreground)]"
                          >
                            <input
                              type="radio"
                              name="create-parent"
                              value={option.id}
                              checked={createParentId === option.id}
                              onChange={() => setCreateParentId(option.id)}
                              className="h-3.5 w-3.5 accent-emerald-500"
                            />
                            {option.name}
                          </label>
                        ))}
                        <label className="flex cursor-pointer items-center gap-2 text-sm text-emerald-400">
                          <input
                            type="radio"
                            name="create-parent"
                            value={NEW_PARENT_OPTION}
                            checked={createParentId === NEW_PARENT_OPTION}
                            onChange={() => setCreateParentId(NEW_PARENT_OPTION)}
                            className="h-3.5 w-3.5 accent-emerald-500"
                          />
                          + Crear una categoría padre…
                        </label>
                      </div>

                      {createParentId === NEW_PARENT_OPTION && (
                        <div className="space-y-1 rounded-lg border border-slate-800 bg-slate-950/60 p-2">
                          <p className="text-xs text-[var(--foreground-muted)]">
                            Primero se crea la categoría (hijo de Importados) y
                            la subcategoría queda debajo de ella.
                          </p>
                          <input
                            type="text"
                            value={createNewParentName}
                            onChange={(event) =>
                              setCreateNewParentName(event.target.value)
                            }
                            placeholder="Nombre de la categoría padre"
                            aria-label="Nombre de la nueva categoría padre"
                            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm text-[var(--foreground)] placeholder:text-[var(--foreground-muted)] focus:border-emerald-500 focus:outline-none"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {createError && (
                    <p role="alert" className="text-xs text-rose-400">
                      {createError}
                    </p>
                  )}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCreate()}
                      disabled={creating}
                      className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-medium text-white transition hover:bg-emerald-500 disabled:opacity-50"
                    >
                      {creating
                        ? creatingNewParent
                          ? "Creando la categoría padre..."
                          : "Creando..."
                        : createMode === "category"
                        ? "Crear categoría"
                        : "Crear subcategoría"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCreate(false)}
                      className="rounded-lg px-3 py-1 text-xs text-[var(--foreground-muted)] transition hover:bg-slate-800"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function findNode(roots: TreeNode[], slug: string): TreeNode | undefined {
  for (const root of roots) {
    if (root.slug === slug) return root;
    const found = findNode(root.children, slug);
    if (found) return found;
  }
  return undefined;
}
