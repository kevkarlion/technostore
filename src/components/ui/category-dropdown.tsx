"use client";

import { useMemo } from "react";
import Link from "next/link";
import { clsx } from "clsx";
import type { Category } from "@/domain/models/category";
import { buildCategoryTree, type CategoryTreeNode } from "@/domain/models/category";


/**
 * Arma el árbol de navegación con las categorías que llegan de la base.
 *
 * - Las categorías borradas (soft delete, `deletedAt`) NO entran al árbol:
 *   no se muestran ni en el navbar ni en el drawer mobile. Como el borrado
 *   es en cascada, al podar un nodo desaparece también todo su subárbol.
 * - La jerarquía se resuelve con `parentId` (ObjectId) reusando el builder
 *   del dominio, que además tolera documentos viejos con el slug del padre.
 */
export function buildNavigationTree(
  categories: Category[] = []
): CategoryTreeNode[] {
  const pruneDeleted = (nodes: CategoryTreeNode[]): CategoryTreeNode[] =>
    nodes
      .filter((node) => !node.deletedAt)
      .map((node) => ({ ...node, children: pruneDeleted(node.children) }));

  return pruneDeleted(buildCategoryTree(categories));
}

export interface CategoryDropdownProps {
  categories?: Category[];
  className?: string;
}

export function CategoryItem({
  node,
  depth = 0,
  isLast = false,
}: {
  node: CategoryTreeNode;
  depth?: number;
  isLast?: boolean;
}) {
  const hasChildren = node.children.length > 0;

  // Root level items with children - clicking does nothing, only hover shows dropdown
  if (depth === 0 && hasChildren) {
    return (
      <li className="relative group">
        <button
          type="button"
          className={clsx(
            "flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium cursor-default",
            "text-[var(--foreground-muted)] transition-colors",
            "hover:bg-[var(--surface)] hover:text-[var(--foreground)]"
          )}
        >
          {node.name}
          <svg
            className="h-3 w-3 transition-transform group-hover:rotate-180"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M19 9l-7 7-7-7"
            />
          </svg>
        </button>
        {/* Submenu - appears on hover */}
        <ul className={`absolute top-full z-50 mt-0 min-w-[180px] rounded-lg border border-[var(--border-subtle)] bg-[var(--background)] p-1 opacity-0 shadow-lg transition-opacity group-hover:opacity-100 ${isLast ? 'right-0' : 'left-0'}`}>
          {node.children.map((child) => (
            <CategoryItem key={child.id} node={child} depth={depth + 1} />
          ))}
        </ul>
      </li>
    );
  }

  // For submenu items, show nested dropdown on hover
  if (hasChildren) {
    return (
      <li className="relative group">
        <Link
          href={`/categorias/${node.slug}`}
          className={clsx(
            "flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs",
            "text-[var(--foreground-muted)] transition-colors",
            "hover:bg-[var(--surface)] hover:text-[var(--foreground)]"
          )}
        >
          {node.name}
          <svg
            className="h-3 w-3 rotate-[-90deg]"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M19 9l-7 7-7-7"
            />
          </svg>
        </Link>
        {/* Nested submenu - appears on hover */}
        <ul className="absolute left-full top-0 z-50 ml-1 min-w-[180px] rounded-lg border border-[var(--border-subtle)] bg-[var(--background)] p-1 opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
          {node.children.map((child) => (
            <CategoryItem key={child.id} node={child} depth={depth + 1} />
          ))}
        </ul>
      </li>
    );
  }

  // No children - simple link
  return (
    <li>
      <Link
        href={`/categorias/${node.slug}`}
        className={clsx(
          "flex w-full rounded-md px-2 py-1.5 text-xs",
          "text-[var(--foreground-muted)] transition-colors",
          "hover:bg-[var(--surface)] hover:text-[var(--foreground)]"
        )}
      >
        {node.name}
      </Link>
    </li>
  );
}

export function CategoryDropdown({
  categories = [],
  className,
}: CategoryDropdownProps) {
  // El árbol sale de la base: las categorías borradas (soft delete) quedan
  // afuera y las que se agregan en runtime aparecen sin tocar el código.
  const categoryTree = useMemo(
    () => buildNavigationTree(categories),
    [categories]
  );

  return (
    // Use flex directly on ul instead of nav wrapper to avoid triggering dropdowns when hovering between items
    <ul className={clsx("flex flex-wrap items-center gap-1", className)}>
      {categoryTree.map((node, idx) => (
        <CategoryItem key={node.id} node={node} depth={0} isLast={idx === categoryTree.length - 1} />
      ))}
    </ul>
  );
}