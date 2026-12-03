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
  const [createName, setCreateName] = useState("");
  const [createParentId, setCreateParentId] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // The quick creation entry point only exists for the imported catalog:
  // the Capelletti taxonomy belongs to the scraper.
  const importedRoot =
    roots.find((root) => root.slug === IMPORTADOS_ROOT_SLUG) ?? null;
  const canCreate = importedRoot !== null;

  const parentOptions = useMemo(() => {
    if (!importedRoot) return [];
    return [
      { id: importedRoot.id, name: "Importados" },
      ...importedRoot.children.map((child) => ({
        id: child.id,
        name: child.name,
      })),
    ];
  }, [importedRoot]);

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
    setCreateParentId(importedRoot?.id ?? "");
  };

  const handleCreate = async () => {
    const name = createName.trim();
    if (!name) {
      setCreateError("Escribe un nombre para la categoría");
      return;
    }
    if (!createParentId) {
      setCreateError("Elige el padre de la nueva categoría");
      return;
    }

    setCreating(true);
    setCreateError(null);
    try {
      const response = await fetch("/api/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, parentId: createParentId }),
      });
      const data = await response.json().catch(() => null);

      if (!response.ok) {
        setCreateError(friendlyCreateError(data?.message));
        return;
      }

      onCategoryCreated?.({
        id: data.id,
        name: data.name,
        slug: data.slug,
        parentId: data.parentId ?? null,
      });
      setShowCreate(false);
      setCreateName("");
    } catch {
      setCreateError("No se pudo crear la categoría");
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
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[var(--foreground)]">
                    Nueva categoría / subcategoría
                  </p>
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
                    placeholder="Nombre de la categoría"
                    aria-label="Nombre de la nueva categoría"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm text-[var(--foreground)] placeholder:text-[var(--foreground-muted)] focus:border-emerald-500 focus:outline-none"
                  />
                  <select
                    value={createParentId}
                    onChange={(event) => setCreateParentId(event.target.value)}
                    aria-label="Padre de la nueva categoría"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm text-[var(--foreground)] focus:border-emerald-500 focus:outline-none"
                  >
                    {parentOptions.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.name}
                      </option>
                    ))}
                  </select>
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
                      {creating ? "Creando..." : "Crear"}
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
