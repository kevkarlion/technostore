"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import {
  ChevronDown,
  ChevronRight,
  Edit3,
  Folder,
  Loader2,
  Move,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";

interface Category {
  id: string;
  name: string;
  slug: string;
  description?: string;
  parentId?: string | null;
  path: string;
  depth: number;
  source: "supplier" | "manual";
  defaultProfitMargin?: number;
  position: number;
  isVisible: boolean;
  deletedAt?: string | null;
  productCount?: number;
  children?: Category[];
}

interface Impact {
  children: number;
  descendants: number;
  products: number;
}

type FormMode = "create" | "edit";
type CategoryForm = {
  name: string;
  description: string;
  defaultProfitMargin: string;
  isVisible: boolean;
};

const emptyForm: CategoryForm = {
  name: "",
  description: "",
  defaultProfitMargin: "",
  isVisible: true,
};

function flattenTree(nodes: Category[]): Category[] {
  return nodes.flatMap((node) => [node, ...flattenTree(node.children ?? [])]);
}

function descendantIds(node: Category): Set<string> {
  return new Set(
    flattenTree(node.children ?? []).map((child) => child.id)
  );
}

export default function AdminCategories() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const [formMode, setFormMode] = useState<FormMode | null>(null);
  const [formParent, setFormParent] = useState<Category | null>(null);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [form, setForm] = useState<CategoryForm>(emptyForm);
  const [saving, setSaving] = useState(false);

  const [movingCategory, setMovingCategory] = useState<Category | null>(null);
  const [moveParentId, setMoveParentId] = useState("");

  const [pendingDelete, setPendingDelete] = useState<Category | null>(null);
  const [impact, setImpact] = useState<Impact | null>(null);
  const [loadingImpact, setLoadingImpact] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const loadCategories = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(
        "/api/categories?tree=1&includeDeleted=1"
      );
      if (!response.ok) throw new Error("Error al cargar categorías");
      const data = await response.json();
      const items: Category[] = data.items || [];
      setCategories(items);
      setExpandedIds(
        new Set(
          flattenTree(items)
            .filter((item) => (item.children?.length ?? 0) > 0)
            .map((item) => item.id)
        )
      );
    } catch (err) {
      console.error("[AdminCategories] Error loading categories:", err);
      setError(err instanceof Error ? err.message : "Error al cargar categorías");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  const allCategories = useMemo(
    () => flattenTree(categories),
    [categories]
  );

  const toggleExpanded = (id: string) => {
    setExpandedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openCreate = (parent: Category) => {
    setFormMode("create");
    setFormParent(parent);
    setEditingCategory(null);
    setForm(emptyForm);
  };

  const openEdit = (category: Category) => {
    setFormMode("edit");
    setFormParent(null);
    setEditingCategory(category);
    setForm({
      name: category.name,
      description: category.description ?? "",
      defaultProfitMargin:
        category.defaultProfitMargin != null
          ? String(category.defaultProfitMargin)
          : "",
      isVisible: category.isVisible,
    });
  };

  const closeForm = () => {
    setFormMode(null);
    setFormParent(null);
    setEditingCategory(null);
    setForm(emptyForm);
  };

  const saveCategory = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.name.trim()) {
      toast.error("El nombre es obligatorio");
      return;
    }

    setSaving(true);
    try {
      const margin = form.defaultProfitMargin.trim();
      const payload = {
        name: form.name.trim(),
        description: form.description.trim(),
        defaultProfitMargin: margin === "" ? undefined : Number(margin),
        isVisible: form.isVisible,
      };

      const url =
        formMode === "edit" && editingCategory
          ? `/api/categories/${editingCategory.id}`
          : "/api/categories";
      const response = await fetch(url, {
        method: formMode === "edit" ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...payload,
          ...(formMode === "create" && formParent
            ? { parentId: formParent.id }
            : {}),
        }),
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.message || "Error al guardar categoría");
      }

      toast.success(
        formMode === "edit" ? "Categoría actualizada" : "Categoría creada"
      );
      closeForm();
      await loadCategories();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Error al guardar categoría"
      );
    } finally {
      setSaving(false);
    }
  };

  const prepareDelete = async (category: Category) => {
    setPendingDelete(category);
    setImpact(null);
    setLoadingImpact(true);
    try {
      const response = await fetch(`/api/categories/${category.id}/impact`);
      if (!response.ok) throw new Error("Error al calcular el impacto");
      setImpact(await response.json());
    } catch (err) {
      console.error("[AdminCategories] Error loading impact:", err);
      setPendingDelete(null);
      toast.error("Error al calcular el impacto de la categoría");
    } finally {
      setLoadingImpact(false);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      const response = await fetch(`/api/categories/${pendingDelete.id}`, {
        method: "DELETE",
      });
      if (!response.ok) throw new Error("Error al eliminar categoría");
      toast.success("Categoría eliminada");
      setPendingDelete(null);
      setImpact(null);
      await loadCategories();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Error al eliminar categoría"
      );
    } finally {
      setDeleting(false);
    }
  };

  const restoreCategory = async (category: Category) => {
    try {
      const response = await fetch(`/api/categories/${category.id}/restore`, {
        method: "POST",
      });
      if (!response.ok) throw new Error("Error al restaurar categoría");
      toast.success("Categoría restaurada");
      await loadCategories();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Error al restaurar categoría"
      );
    }
  };

  const openMove = (category: Category) => {
    setMovingCategory(category);
    setMoveParentId(category.parentId ?? "");
  };

  const moveCategory = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!movingCategory || !moveParentId) return;
    try {
      const response = await fetch(
        `/api/categories/${movingCategory.id}/move`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ parentId: moveParentId }),
        }
      );
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.message || "Error al mover categoría");
      }
      toast.success("Categoría movida");
      setMovingCategory(null);
      await loadCategories();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error al mover categoría");
    }
  };

  const reorder = async (
    category: Category,
    direction: -1 | 1
  ): Promise<void> => {
    const siblings = allCategories.filter(
      (candidate) => candidate.parentId === category.parentId
    );
    const index = siblings.findIndex((candidate) => candidate.id === category.id);
    const target = siblings[index + direction];
    if (!target) return;

    try {
      const response = await fetch("/api/categories/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: [
            { id: category.id, position: target.position },
            { id: target.id, position: category.position },
          ],
        }),
      });
      if (!response.ok) throw new Error("Error al reordenar categorías");
      await loadCategories();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Error al reordenar categorías"
      );
    }
  };

  const renderCategory = (
    category: Category,
    depth: number,
    siblings: Category[]
  ) => {
    const children = category.children ?? [];
    const hasChildren = children.length > 0;
    const expanded = expandedIds.has(category.id);
    const isRoot = !category.parentId;
    const isDeleted = Boolean(category.deletedAt);
    const siblingIndex = siblings.findIndex(
      (sibling) => sibling.id === category.id
    );
    // The supplier taxonomy belongs to the scraper: it is shown, but it is
    // not editable from the admin, so the next sync cannot undo the change.
    const isReadOnly = category.source === "supplier";

    return (
      <div key={category.id}>
        <div
          className={`flex flex-col gap-2 rounded-lg border bg-slate-900/30 px-4 py-3 transition-colors hover:bg-slate-900/50 sm:flex-row sm:items-center sm:justify-between ${
            isDeleted
              ? "border-rose-900/60 bg-rose-950/20 opacity-70"
              : "border-slate-800/50"
          }`}
          style={{ paddingLeft: `${depth * 24 + 16}px` }}
        >
          <div className="flex min-w-0 items-center gap-3">
            {hasChildren ? (
              <button
                type="button"
                aria-label={`${expanded ? "Contraer" : "Expandir"} ${category.name}`}
                onClick={() => toggleExpanded(category.id)}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-[var(--foreground-muted)] transition-colors hover:text-[var(--foreground)]"
              >
                {expanded ? (
                  <ChevronDown className="h-4 w-4" />
                ) : (
                  <ChevronRight className="h-4 w-4" />
                )}
              </button>
            ) : (
              <div className="w-7 shrink-0" />
            )}
            <Folder className="h-5 w-5 shrink-0 text-[var(--accent)]" />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-[var(--foreground)]">
                {category.name}
              </p>
              <p className="truncate text-xs text-[var(--foreground-muted)]">
                /{category.slug} · Nivel {category.depth}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pl-9 sm:pl-0">
            <div className="flex flex-wrap items-center justify-end gap-1">
              <Badge tone="default">
                {category.productCount ?? 0} productos
              </Badge>
              {!category.isVisible && <Badge tone="warning">Oculta</Badge>}
              {isDeleted && <Badge tone="danger">Eliminada</Badge>}
            </div>
            <div className="flex shrink-0 gap-1">
              {!isDeleted && !isReadOnly && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-9 w-9 p-0"
                  title="Nueva subcategoría"
                  aria-label={`Nueva subcategoría de ${category.name}`}
                  onClick={() => openCreate(category)}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              )}
              {!isReadOnly && !isRoot && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-9 w-9 p-0"
                  title="Editar categoría"
                  aria-label={`Editar ${category.name}`}
                  onClick={() => openEdit(category)}
                >
                  <Edit3 className="h-4 w-4" />
                </Button>
              )}
              {!isRoot && !isDeleted && !isReadOnly && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-9 w-9 p-0"
                  title="Mover categoría"
                  aria-label={`Mover ${category.name}`}
                  onClick={() => openMove(category)}
                >
                  <Move className="h-4 w-4" />
                </Button>
              )}
              {isDeleted ? (
                !isReadOnly && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-9 w-9 p-0 text-emerald-400"
                    title="Restaurar categoría"
                    aria-label={`Restaurar ${category.name}`}
                    onClick={() => restoreCategory(category)}
                  >
                    <RotateCcw className="h-4 w-4" />
                  </Button>
                )
              ) : (
                !isRoot && !isReadOnly && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-9 w-9 p-0 text-rose-400 hover:text-rose-300"
                    title="Eliminar categoría"
                    aria-label={`Eliminar ${category.name}`}
                    onClick={() => prepareDelete(category)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )
              )}
              {!isReadOnly && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-9 w-9 p-0"
                  title="Subir categoría"
                  aria-label={`Subir ${category.name}`}
                  disabled={siblingIndex <= 0}
                  onClick={() => reorder(category, -1)}
                >
                  <ChevronDown className="h-4 w-4" />
                </Button>
              )}
              {!isReadOnly && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-9 w-9 p-0"
                  title="Bajar categoría"
                  aria-label={`Bajar ${category.name}`}
                  disabled={siblingIndex < 0 || siblingIndex >= siblings.length - 1}
                  onClick={() => reorder(category, 1)}
                >
                  <ChevronDown className="h-4 w-4 -rotate-180" />
                </Button>
              )}
            </div>
          </div>
        </div>
        {hasChildren && expanded && (
          <div className="mt-1 space-y-1">
            {children.map((child) =>
              renderCategory(child, depth + 1, children)
            )}
          </div>
        )}
      </div>
    );
  };

  const moveCandidates = movingCategory
    ? allCategories.filter((candidate) => {
        if (candidate.source !== movingCategory.source) return false;
        if (candidate.deletedAt) return false;
        if (candidate.id === movingCategory.id) return false;
        return !descendantIds(movingCategory).has(candidate.id);
      })
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--foreground)]">
            Categorías
          </h1>
          <p className="mt-1 text-sm text-[var(--foreground-muted)]">
            {allCategories.length} categorías en 2 catálogos
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => loadCategories()}
          disabled={loading}
          iconLeft={<RefreshCw className="h-4 w-4" />}
        >
          Actualizar
        </Button>
      </div>

      <div className="rounded-xl border border-amber-800/50 bg-amber-950/20 p-4">
        <p className="text-sm font-medium text-amber-200">
          Dos catálogos, dos reglas distintas
        </p>
        <ul className="mt-2 space-y-1 text-xs text-[var(--foreground-muted)]">
          <li>
            <span className="font-medium text-[var(--foreground)]">Capelletti</span>: la
            taxonomía la gestiona el scraper, por eso es de solo lectura. Editarla
            se perdería en la próxima sincronización.
          </li>
          <li>
            <span className="font-medium text-[var(--foreground)]">Importados</span>: la
            gestionás vos. Podés crear, renombrar, mover, reordenar, dar de baja y
            restaurar hijos y nietos.
          </li>
        </ul>
      </div>

      {loading && categories.length === 0 ? (
        <div className="flex items-center justify-center rounded-xl border border-slate-800 bg-slate-950/50 py-12">
          <Loader2 className="h-6 w-6 animate-spin text-[var(--foreground-muted)]" />
          <span className="ml-3 text-sm text-[var(--foreground-muted)]">
            Cargando categorías...
          </span>
        </div>
      ) : error ? (
        <div className="rounded-xl border border-rose-800/50 bg-rose-950/20 py-12 text-center">
          <p className="text-sm text-rose-400">{error}</p>
          <Button className="mt-4" onClick={() => loadCategories()}>
            Reintentar
          </Button>
        </div>
      ) : (
        <div className="space-y-1">
          {categories.map((category) =>
            renderCategory(category, 0, categories)
          )}
        </div>
      )}

      {!loading && !error && categories.length === 0 && (
        <div className="flex flex-col items-center justify-center rounded-xl border border-slate-800 bg-slate-950/50 py-12">
          <Folder className="h-12 w-12 text-[var(--foreground-muted)]" />
          <p className="mt-4 text-sm text-[var(--foreground-muted)]">
            No hay categorías todavía
          </p>
        </div>
      )}

      {formMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            onClick={closeForm}
          />
          <form
            onSubmit={saveCategory}
            className="relative z-10 w-full max-w-md space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-[var(--foreground)]">
                {formMode === "edit"
                  ? "Editar categoría"
                  : `Nueva subcategoría de ${formParent?.name ?? ""}`}
              </h2>
              <button type="button" onClick={closeForm} aria-label="Cerrar">
                <X className="h-5 w-5 text-[var(--foreground-muted)]" />
              </button>
            </div>
            <div>
              <label className="mb-1 block text-sm text-[var(--foreground)]">
                Nombre *
              </label>
              <Input
                value={form.name}
                onChange={(event) =>
                  setForm((current) => ({ ...current, name: event.target.value }))
                }
                autoFocus
              />
            </div>
            <div>
              <label className="mb-1 block text-sm text-[var(--foreground)]">
                Descripción
              </label>
              <textarea
                value={form.description}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    description: event.target.value,
                  }))
                }
                rows={3}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-[var(--foreground)] focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm text-[var(--foreground)]">
                Margen por defecto (%)
              </label>
              <Input
                type="number"
                min="0"
                step="0.1"
                value={form.defaultProfitMargin}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    defaultProfitMargin: event.target.value,
                  }))
                }
              />
            </div>
            <label className="flex items-center gap-2 text-sm text-[var(--foreground)]">
              <input
                type="checkbox"
                checked={form.isVisible}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    isVisible: event.target.checked,
                  }))
                }
                className="accent-emerald-500"
              />
              Visible en el catálogo
            </label>
            <div className="flex justify-end gap-3">
              <Button type="button" variant="outline" onClick={closeForm}>
                Cancelar
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? "Guardando..." : "Guardar"}
              </Button>
            </div>
          </form>
        </div>
      )}

      {movingCategory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setMovingCategory(null)}
          />
          <form
            onSubmit={moveCategory}
            className="relative z-10 w-full max-w-md space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-[var(--foreground)]">
                Mover categoría
              </h2>
              <button
                type="button"
                aria-label="Cerrar"
                onClick={() => setMovingCategory(null)}
              >
                <X className="h-5 w-5 text-[var(--foreground-muted)]" />
              </button>
            </div>
            <p className="text-sm text-[var(--foreground-muted)]">
              Elegí la categoría padre de “{movingCategory.name}”.
            </p>
            <select
              value={moveParentId}
              onChange={(event) => setMoveParentId(event.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-[var(--foreground)] focus:border-emerald-500 focus:outline-none"
            >
              <option value="">Seleccionar padre</option>
              {moveCandidates.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.name} (/{candidate.slug})
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => setMovingCategory(null)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={!moveParentId}>
                Mover categoría
              </Button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(pendingDelete && impact)}
        title="Eliminar categoría"
        message={
          impact
            ? `Se eliminarán ${impact.children} hijos y ${impact.descendants} descendientes. ${impact.products} productos se ven afectados, pero los productos NO se eliminan: quedan visibles sin una categoría.`
            : ""
        }
        confirmLabel={deleting ? "Eliminando..." : "Eliminar"}
        cancelLabel="Cancelar"
        variant="danger"
        onConfirm={confirmDelete}
        onCancel={() => {
          setPendingDelete(null);
          setImpact(null);
        }}
      />

      {loadingImpact && (
        <div className="fixed bottom-4 right-4 z-50 flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--foreground-muted)] shadow-xl">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          Calculando impacto...
        </div>
      )}
    </div>
  );
}
