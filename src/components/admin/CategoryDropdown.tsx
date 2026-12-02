"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, ChevronRight, Loader2 } from "lucide-react";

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

interface CategoryDropdownProps {
  categories: CategoryDropdownCategory[];
  selected: Set<string>;
  onChange: (slugs: Set<string>) => void;
  loading?: boolean;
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

function catalogLabel(node: TreeNode): string {
  if (node.slug === "capelletti" || node.source === "supplier") {
    return "Capelletti";
  }
  return "Importados";
}

export default function CategoryDropdown({
  categories,
  selected,
  onChange,
  loading,
}: CategoryDropdownProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const roots = useMemo(() => buildTree(categories), [categories]);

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
    if (next.has(slug)) next.delete(slug);
    else next.add(slug);
    onChange(next);
  };

  const toggleSubtree = (node: TreeNode) => {
    const descendants = collectDescendants(node);
    const next = new Set(selected);
    const allSelected = descendants.every((child) => next.has(child.slug));
    for (const child of descendants) {
      if (allSelected) next.delete(child.slug);
      else next.add(child.slug);
    }
    onChange(next);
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
        </div>
      )}
    </div>
  );
}
