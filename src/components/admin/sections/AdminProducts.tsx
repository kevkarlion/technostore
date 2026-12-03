"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAdminStore } from "@/store/admin-store";
import {
  Search,
  Edit2,
  Save,
  X,
  Plus,
  Image as ImageIcon,
  Package,
  AlertTriangle,
  RefreshCw,
  Power,
  Trash2,
} from "lucide-react";
import { Toaster, toast } from "sonner";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import ProductFormModal from "../ProductFormModal";
import { cleanProductName } from "@/domain/mappers/product-to-presentation";
import { ExchangeRateCard } from "@/components/admin/exchange-rate-card";

interface Product {
  id: string;
  name: string;
  price: number;
  costPrice?: number;
  profitMargin?: number;
  stock: number;
  inStock: boolean;
  category: string;
  /** Slugs de las categorías del producto (la hoja viene primero) */
  categories?: string[];
  status: string;
  imageUrl?: string;
  /** Origen explícito del producto */
  origin?: "manual" | "supplier";
  /** Nombre del proveedor (solo productos scrapeados) */
  supplier?: string;
  /** Precio de venta en pesos, con la cotizacion del catalogo del producto */
  priceARS?: number;
  /** Cotizacion aplicada: valor, casa (oficial/cripto) y frescura */
  rateApplied?: number | null;
  rateHouse?: "oficial" | "cripto" | null;
  rateFreshness?: "actualizado" | "desactualizado" | "sin-dato";
  /** Que cotizacion falta cuando no se pudo convertir */
  rateMissing?: string | null;
}

/**
 * Etiquetas legibles de los proveedores conocidos. El identificador técnico
 * viene del dominio del proveedor (jotakp.dyndns.org); el nombre comercial
 * es el que se muestra en el badge.
 */
const SUPPLIER_LABELS: Record<string, string> = {
  jotakp: "Cappelletti",
};

/**
 * Nombre legible de la categoría principal del producto (la hoja).
 * Si el árbol todavía no está cargado, cae al slug.
 */
function productCategoryName(
  product: { category?: string; categories?: string[] },
  names: Record<string, string>
): string {
  const slug =
    product.categories?.[0] ?? product.category ?? "";
  if (!slug) return "Sin categoría";
  return names[slug] ?? slug;
}

/**
 * Precio final en pesos, con la cotizacion que se aplico.
 * Si el producto no tiene cotizacion (ej. un manual sin dolar cripto), se
 * avisa en vez de mostrar un numero inventado.
 */
function productPriceArs(product: {
  priceARS?: number;
  rateHouse?: string | null;
  rateFreshness?: string | null;
  rateMissing?: string | null;
}) {
  if (typeof product.priceARS === "number" && product.priceARS > 0) {
    return {
      value: `$${product.priceARS.toLocaleString("es-AR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`,
      hint:
        product.rateFreshness === "desactualizado"
          ? `${product.rateHouse === "cripto" ? "cripto" : "oficial"} desactualizado`
          : product.rateHouse === "cripto"
            ? "dólar cripto"
            : "dólar oficial",
      stale: product.rateFreshness === "desactualizado",
    };
  }

  return {
    value: "—",
    hint: product.rateMissing
      ? `sin ${product.rateMissing.toLowerCase()}`
      : "sin cotización",
    stale: false,
  };
}

function originBadgeLabel(origin?: string, supplier?: string): string {
  if (origin === "manual") return "Manual";
  const key = (supplier || "").toLowerCase();
  return SUPPLIER_LABELS[key] || supplier || "Scraped";
}

function OriginBadge({
  origin,
  supplier,
}: {
  origin?: string;
  supplier?: string;
}) {
  const isManual = origin === "manual";
  return (
    <Badge
      tone={isManual ? "warning" : "default"}
      className="mt-1 w-fit"
      data-testid="product-origin-badge"
    >
      {originBadgeLabel(origin, supplier)}
    </Badge>
  );
}

interface FetchResponse {
  items: Product[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

const ITEMS_PER_PAGE = 15;

type OriginFilter = "all" | "manual" | "supplier";

export default function AdminProducts() {
  const [products, setProducts] = useState<Product[]>([]);
  // Inicializar el input desde el store para que un deep-link ?q=... muestre
  // la búsqueda en el box (la URL es la fuente de verdad).
  const [searchInput, setSearchInput] = useState(
    () => useAdminStore.getState().navState.products.search
  );
  const [totalItems, setTotalItems] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  // Status y paginación viven dentro de la sección para que cambiar un filtro
  // no dispare una navegación global del dashboard.
  const [statusFilter, setStatusFilter] = useState(
    () => useAdminStore.getState().navState.products.status
  );
  // Filtro por origen: "all" | "manual" | "supplier"
  const [originFilter, setOriginFilter] = useState<OriginFilter>("all");
  const [currentPage, setCurrentPage] = useState(
    () => useAdminStore.getState().navState.products.page
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editingStock, setEditingStock] = useState<string | null>(null);
  const [stockValue, setStockValue] = useState<number>(0);
  const [showProductForm, setShowProductForm] = useState(false);
  const [editProduct, setEditProduct] = useState<{
    id: string;
    name: string;
    description?: string;
    price: number;
    currency: string;
    stock: number;
    inStock: boolean;
    status: string;
    categories: string[];
    imageUrls: string[];
    cloudinaryUrls?: string[];
    costPrice?: number;
    profitMargin?: number;
    /** Origen del producto: define si sus categorías las elige el admin */
    origin?: "manual" | "supplier";
  } | null>(null);
  const [loadingEdit, setLoadingEdit] = useState(false);
  // Nombres de las categorías: la lista muestra el nombre y no el slug.
  const [categoryNames, setCategoryNames] = useState<Record<string, string>>({});
  const [toggleLoading, setToggleLoading] = useState<string | null>(null);
  const [pendingToggle, setPendingToggle] = useState<Product | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Product | null>(null);
  const [deletingProductId, setDeletingProductId] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Estado de navegación sincronizado con la URL (la URL es la fuente de verdad)
  const searchQuery = useAdminStore((s) => s.navState.products.search);
  const setNavState = useAdminStore((s) => s.setNavState);

  // Mantener el input alineado con el store cuando cambia por hydration,
  // back/forward o reset de sección. Ajuste de estado durante el render
  // (patrón oficial de React) para no pisar lo que escribe el usuario:
  // searchInput se actualiza localmente en onChange antes del debounce.
  const [prevSearch, setPrevSearch] = useState(searchQuery);
  if (searchQuery !== prevSearch) {
    setPrevSearch(searchQuery);
    setSearchInput(searchQuery);
    setCurrentPage(1);
  }

  const fetchProducts = useCallback(async (search: string, page: number, status: string, origin: OriginFilter) => {
    // Cancel any in-flight request
    if (abortRef.current) {
      try {
        abortRef.current.abort();
      } catch {
        // Already aborted, ignore
      }
    }
    abortRef.current = new AbortController();
    
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("limit", String(ITEMS_PER_PAGE));
      params.set("page", String(page));
      if (status === "all") {
        params.set("allStatuses", "true");
      } else if (status && (status === "active" || status === "discontinued" || status === "draft" || status === "inactive")) {
        params.set("status", status);
      }
      if (search.trim()) params.set("search", search.trim());
      if (origin && origin !== "all") params.set("origin", origin);

      const res = await fetch(`/api/products?${params.toString()}`, {
        signal: abortRef.current.signal,
      });
      if (!res.ok) {
        const text = await res.text();
        console.error("[AdminProducts] API error:", res.status, text);
        throw new Error(`Error al cargar productos (${res.status})`);
      }
      const data: FetchResponse = await res.json();

      const mapped: Product[] = (data.items || []).map((p: any) => ({
        id: p.id || p._id,
        name: p.name || "Sin nombre",
        price: p.price ?? 0,
        costPrice: p.costPrice,
        profitMargin: p.profitMargin,
        stock: p.stock ?? p.stockQuantity ?? 0,
        inStock: p.inStock ?? false,
        category: p.categories?.[0] || "Sin categoría",
        categories: p.categories ?? [],
        status: p.status || "active",
        origin: p.origin,
        supplier: p.supplier,
        priceARS: p.priceARS,
        rateApplied: p.rateApplied,
        rateHouse: p.rateHouse,
        rateFreshness: p.rateFreshness,
        rateMissing: p.rateMissing,
        imageUrl: p.images?.[0]?.src || p.imageUrls?.[0] || p.cloudinaryUrls?.[0],
      }));

      setProducts(mapped);
      setTotalItems(data.total);
      setTotalPages(data.totalPages);
    } catch (err) {
      // Ignore abort errors - they're expected when cancelling requests
      if (err instanceof Error && err.name === 'AbortError') {
        console.log("[AdminProducts] Request cancelled");
        return;
      }
      console.error("[AdminProducts] Error:", err);
      setError(
        err instanceof Error ? err.message : "Error al cargar productos"
      );
    } finally {
      setLoading(false);
    }
  }, []);

  // Debounce del input de búsqueda
  const handleSearchChange = (value: string) => {
    setSearchInput(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setCurrentPage(1);
      setNavState("products", { search: value, page: 1 });
    }, 350);
  };

  // Los nombres de las categorías se cargan una vez: la lista los muestra
  // en vez de mostrar el slug crudo.
  useEffect(() => {
    let cancelled = false;

    const loadCategoryNames = async () => {
      try {
        const response = await fetch("/api/categories?tree=1");
        if (!response.ok) return;
        const data = await response.json();
        const names: Record<string, string> = {};

        const walk = (nodes: any[]) => {
          for (const node of nodes ?? []) {
            names[node.slug] = node.name;
            if (node.children) walk(node.children);
          }
        };
        walk(data.items || []);

        if (!cancelled) setCategoryNames(names);
      } catch (err) {
        console.error("[AdminProducts] Error loading category names:", err);
      }
    };

    loadCategoryNames();
    return () => {
      cancelled = true;
    };
  }, []);

  // Fetch cuando cambia searchQuery, currentPage, statusFilter u originFilter
  useEffect(() => {
    fetchProducts(searchQuery, currentPage, statusFilter, originFilter);
  }, [searchQuery, currentPage, statusFilter, originFilter, fetchProducts]);

  // Cleanup del debounce y abort controller
  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      // Mark abort controller as done - don't actually abort on unmount
      // to avoid "signal is aborted without reason" error
      abortRef.current = null;
    };
  }, []);

  const handleStockSave = async (productId: string, newStock: number) => {
    try {
      const res = await fetch(`/api/products/${productId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stock: newStock,
          inStock: newStock > 0,
        }),
      });

      if (!res.ok) throw new Error("Error al actualizar stock");

      setProducts((prev) =>
        prev.map((p) =>
          p.id === productId
            ? { ...p, stock: newStock, inStock: newStock > 0 }
            : p
        )
      );

      setEditingStock(null);
      toast.success("Stock actualizado");
    } catch (err) {
      console.error("[AdminProducts] Stock update error:", err);
      toast.error("Error al actualizar stock");
    }
  };

  const handleToggleStatus = async (product: Product) => {
    setToggleLoading(product.id);
    const newStatus = product.status === "active" ? "discontinued" : "active";
    try {
      const res = await fetch(`/api/products/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });

      if (!res.ok) throw new Error("Error al actualizar producto");

      setProducts((prev) =>
        prev.map((p) =>
          p.id === product.id ? { ...p, status: newStatus } : p
        )
      );

      toast.success(
        newStatus === "discontinued"
          ? "Producto dado de baja"
          : "Producto reactivado"
      );
    } catch (err) {
      console.error("[AdminProducts] Toggle status error:", err);
      toast.error("Error al actualizar producto");
    } finally {
      setToggleLoading(null);
      setPendingToggle(null);
    }
  };

  const handleDeleteProduct = async () => {
    if (!pendingDelete || deletingProductId) return;

    const productId = pendingDelete.id;
    setDeletingProductId(productId);

    try {
      const res = await fetch(`/api/products/${productId}`, {
        method: "DELETE",
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.message || "Error al borrar producto");
      }

      const remainingProducts = products.filter((product) => product.id !== productId);
      const nextTotal = Math.max(0, totalItems - 1);
      setProducts(remainingProducts);
      setTotalItems(nextTotal);
      setTotalPages(Math.ceil(nextTotal / ITEMS_PER_PAGE));
      setPendingDelete(null);
      toast.success("Producto borrado permanentemente");

      if (remainingProducts.length === 0 && currentPage > 1) {
        setCurrentPage(currentPage - 1);
      }
    } catch (err) {
      console.error("[AdminProducts] Delete product error:", err);
      toast.error(
        err instanceof Error ? err.message : "Error al borrar producto"
      );
    } finally {
      setDeletingProductId(null);
    }
  };

  const lowStockCount = products.filter((p) => p.stock > 0 && p.stock < 10).length;
  const outOfStockCount = products.filter((p) => p.stock === 0).length;

  if (error) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col items-center justify-center rounded-xl border border-rose-800/50 bg-rose-950/20 py-16">
          <AlertTriangle className="h-12 w-12 text-rose-400" />
          <p className="mt-4 text-sm text-rose-400">{error}</p>
          <Button onClick={() => fetchProducts(searchQuery, currentPage, statusFilter, originFilter)} className="mt-4">
            <RefreshCw className="mr-2 h-4 w-4" />
            Reintentar
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Toaster position="top-right" />
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--foreground)]">
            Productos
          </h1>
          <p className="mt-1 text-sm text-[var(--foreground-muted)]">
            {loading
              ? "Cargando..."
              : searchQuery
              ? `${totalItems} resultados para "${searchQuery}"`
              : `${totalItems} productos`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
          <div className="relative order-2 w-full sm:order-1 sm:w-auto sm:min-w-[200px] lg:w-64">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--foreground-muted)]" />
            <Input
              placeholder="Buscar productos..."
              value={searchInput}
              onChange={(e) => handleSearchChange(e.target.value)}
              className="w-full pl-9"
            />
          </div>
          <div className="order-1 flex gap-2 sm:order-2">
            <Button onClick={() => { setEditProduct(null); setShowProductForm(true); }}>
              <Plus className="mr-1.5 h-4 w-4" />
              <span className="hidden sm:inline">Nuevo</span>
              <span className="sm:hidden">Nuevo</span>
            </Button>
            <Button
              variant="outline"
              onClick={() => fetchProducts(searchQuery, currentPage, statusFilter, originFilter)}
              disabled={loading}
              className="px-3 sm:px-4"
            >
              <RefreshCw
                className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
              />
              <span className="ml-1.5 hidden sm:inline">Actualizar</span>
            </Button>
          </div>
        </div>
      </div>

      {/* Cotizaciones: la de cada catálogo (oficial para Capelletti, cripto
          para Importados) */}
      <ExchangeRateCard />

      {/* Status Filter + Origin Filter */}
      <div className="flex flex-wrap items-center gap-3">
        <div
          role="group"
          aria-label="Filtro por estado"
          className="flex gap-1 rounded-lg border border-slate-800 bg-slate-950/50 p-1 w-fit"
        >
          {(["all", "active", "discontinued"] as const).map((value) => (
            <button
              key={value}
              onClick={() => {
                setStatusFilter(value);
                setCurrentPage(1);
              }}
              className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition ${
                statusFilter === value
                  ? "bg-[var(--accent)] text-zinc-900 shadow-sm"
                  : "text-[var(--foreground-muted)] hover:text-[var(--foreground)]"
              }`}
            >
              {value === "all"
                ? "Todos"
                : value === "active"
                ? "Activos"
                : "Descontinuados"}
            </button>
          ))}
        </div>

        <div
          role="group"
          aria-label="Filtro por origen"
          className="flex gap-1 rounded-lg border border-slate-800 bg-slate-950/50 p-1 w-fit"
        >
          {(["all", "manual", "supplier"] as const).map((value) => (
            <button
              key={value}
              onClick={() => {
                setOriginFilter(value);
                setCurrentPage(1);
              }}
              className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition ${
                originFilter === value
                  ? "bg-[var(--accent)] text-zinc-900 shadow-sm"
                  : "text-[var(--foreground-muted)] hover:text-[var(--foreground)]"
              }`}
            >
              {value === "all" ? "Todos" : value === "manual" ? "Manual" : "Scraped"}
            </button>
          ))}
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-4">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-emerald-500/10 p-2">
              <Package className="h-5 w-5 text-emerald-400" />
            </div>
            <div>
              <p className="text-2xl font-semibold text-[var(--foreground)]">
                {totalItems}
              </p>
              <p className="text-xs text-[var(--foreground-muted)]">
                {statusFilter === "all"
                  ? "Total productos"
                  : statusFilter === "active"
                  ? "Productos activos"
                  : "Productos descontinuados"}
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-4">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-amber-500/10 p-2">
              <AlertTriangle className="h-5 w-5 text-amber-400" />
            </div>
            <div>
              <p className="text-2xl font-semibold text-[var(--foreground)]">
                {lowStockCount}
              </p>
              <p className="text-xs text-[var(--foreground-muted)]">
                Stock bajo (&lt;10)
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-4">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-rose-500/10 p-2">
              <X className="h-5 w-5 text-rose-400" />
            </div>
            <div>
              <p className="text-2xl font-semibold text-[var(--foreground)]">
                {outOfStockCount}
              </p>
              <p className="text-xs text-[var(--foreground-muted)]">
                Sin stock
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Products Table - Desktop */}
      <div className="hidden lg:block overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/50">
        <table className="w-full">
          <thead>
            <tr className="border-b border-slate-800">
              <th className="px-4 py-3 text-left text-xs font-medium uppercase text-[var(--foreground-muted)]">
                Producto
              </th>
              <th className="px-3 py-3 text-left text-xs font-medium uppercase text-[var(--foreground-muted)]">
                Categoría
              </th>
              <th className="px-3 py-3 text-left text-xs font-medium uppercase text-[var(--foreground-muted)]">
                Precio
              </th>
              <th className="px-3 py-3 text-left text-xs font-medium uppercase text-[var(--foreground-muted)]">
                Margen
              </th>
              <th className="px-3 py-3 text-left text-xs font-medium uppercase text-[var(--foreground-muted)]">
                Stock
              </th>
              <th className="px-3 py-3 text-left text-xs font-medium uppercase text-[var(--foreground-muted)]">
                Estado
              </th>
              <th className="px-4 py-3 text-right text-xs font-medium uppercase text-[var(--foreground-muted)] min-w-[160px]">
                Acciones
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/50">
            {loading ? (
              <tr>
                <td colSpan={7} className="px-4 py-12 text-center text-sm text-[var(--foreground-muted)]">
                  Cargando productos...
                </td>
              </tr>
            ) : products.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-12 text-center text-sm text-[var(--foreground-muted)]">
                  {searchQuery
                    ? `No se encontraron productos para "${searchQuery}"`
                    : "No hay productos cargados. Corré el scraper primero."}
                </td>
              </tr>
            ) : (
              products.map((product) => (
                <tr
                  key={product.id}
                  className="transition-colors hover:bg-slate-900/30"
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-lg bg-slate-800 shrink-0">
                        {product.imageUrl ? (
                          <img
                            src={product.imageUrl}
                            alt={product.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <ImageIcon className="h-5 w-5 text-[var(--foreground-muted)]" />
                        )}
                      </div>
                      <span className="max-w-xs truncate text-sm font-medium text-[var(--foreground)]">
                        {cleanProductName(product.name)}
                      </span>
                    </div>
                    <OriginBadge
                      origin={product.origin}
                      supplier={product.supplier}
                    />
                  </td>
                  <td className="px-3 py-3">
                    <span
                      className="text-sm text-[var(--foreground-muted)]"
                      title={product.categories?.join(" · ") || undefined}
                    >
                      {productCategoryName(product, categoryNames)}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <span className="block text-sm font-medium text-[var(--foreground)]">
                      ${product.price.toFixed(2)}
                    </span>
                    <span
                      className={`mt-0.5 block text-xs ${
                        productPriceArs(product).stale
                          ? "text-amber-300"
                          : "text-[var(--foreground-muted)]"
                      }`}
                      title="Precio final en pesos con la cotización del catálogo"
                    >
                      {productPriceArs(product).value}
                      <span className="ml-1 text-[10px] uppercase tracking-wide opacity-80">
                        {productPriceArs(product).hint}
                      </span>
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    {product.profitMargin != null ? (
                      <Badge
                        tone={
                          product.profitMargin > 30
                            ? "success"
                            : product.profitMargin >= 15
                            ? "warning"
                            : "danger"
                        }
                      >
                        {product.profitMargin.toFixed(1)}%
                      </Badge>
                    ) : (
                      <span className="text-sm text-[var(--foreground-muted)]">
                        —
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    {editingStock === product.id ? (
                      <div className="flex items-center gap-1">
                        <Input
                          type="number"
                          min={0}
                          value={stockValue}
                          onChange={(e) =>
                            setStockValue(parseInt(e.target.value) || 0)
                          }
                          className="h-8 w-20 text-sm"
                          autoFocus
                          onKeyDown={(e) => {
                            if (e.key === "Enter")
                              handleStockSave(product.id, stockValue);
                            if (e.key === "Escape") setEditingStock(null);
                          }}
                        />
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            handleStockSave(product.id, stockValue)
                          }
                          className="h-8 w-8 p-0 text-emerald-400"
                        >
                          <Save className="h-4 w-4" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setEditingStock(null)}
                          className="h-8 w-8 p-0 text-rose-400"
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ) : (
                      <button
                        onClick={() => {
                          setEditingStock(product.id);
                          setStockValue(product.stock);
                        }}
                        className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium transition hover:bg-slate-800 ${
                          product.stock === 0
                            ? "text-rose-400"
                            : product.stock < 10
                            ? "text-amber-400"
                            : "text-[var(--foreground)]"
                        }`}
                      >
                        <span>{product.stock}</span>
                        <Edit2 className="h-3 w-3 lg:opacity-0 lg:group-hover:opacity-100" />
                      </button>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <Badge
                      tone={
                        product.status === "active"
                          ? "success"
                          : product.status === "discontinued"
                          ? "danger"
                          : "warning"
                      }
                    >
                      {product.status === "active"
                        ? "Activo"
                        : product.status === "discontinued"
                        ? "Descontinuado"
                        : product.status}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={toggleLoading === product.id}
                        onClick={() => setPendingToggle(product)}
                        title={
                          product.status === "active"
                            ? "Dar de baja"
                            : "Reactivar"
                        }
                      >
                        <Power
                          className={`h-4 w-4 ${
                            product.status === "active"
                              ? "text-rose-400"
                              : "text-emerald-400"
                          }`}
                        />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={loadingEdit}
                        onClick={async () => {
                          setLoadingEdit(true);
                          try {
                            const res = await fetch(`/api/products/${product.id}`);
                            if (!res.ok) throw new Error("Error al cargar producto");
                            const data = await res.json();
                            setEditProduct({
                              id: data.id || data._id,
                              name: cleanProductName(data.name),
                              description: data.description,
                              price: data.price,
                              currency: data.currency || "USD",
                              stock: data.stock ?? 0,
                              inStock: data.inStock ?? false,
                              status: data.status || "active",
                              categories: data.categories || [],
                              imageUrls: data.imageUrls || [],
                              cloudinaryUrls: data.cloudinaryUrls || [],
                              costPrice: data.costPrice,
                              profitMargin: data.profitMargin,
                              origin:
                                data.origin === "supplier"
                                  ? "supplier"
                                  : "manual",
                            });
                            setShowProductForm(true);
                          } catch (err) {
                            console.error("[AdminProducts] Error fetching product:", err);
                            toast.error("Error al cargar producto para editar");
                          } finally {
                            setLoadingEdit(false);
                          }
                        }}
                      >
                        <Edit2 className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={deletingProductId === product.id}
                        onClick={() => setPendingDelete(product)}
                        title="Borrar producto"
                        className="text-rose-400 hover:text-rose-300"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Products Cards - Mobile */}
      <div className="space-y-3 lg:hidden">
        {loading ? (
          <div className="rounded-xl border border-slate-800 bg-slate-950/50 py-12 text-center text-sm text-[var(--foreground-muted)]">
            Cargando productos...
          </div>
        ) : products.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-slate-950/50 py-12 text-center text-sm text-[var(--foreground-muted)]">
            {searchQuery
              ? `No se encontraron productos para "${searchQuery}"`
              : "No hay productos cargados. Corré el scraper primero."}
          </div>
        ) : (
          products.map((product) => (
            <div
              key={product.id}
              className="rounded-xl border border-slate-800 bg-slate-950/50 p-4 transition-colors hover:bg-slate-900/30"
            >
              {/* Top row: image + name + actions */}
              <div className="flex items-start gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-800">
                  {product.imageUrl ? (
                    <img
                      src={product.imageUrl}
                      alt={product.name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <ImageIcon className="h-5 w-5 text-[var(--foreground-muted)]" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-[var(--foreground)] line-clamp-2">
                    {cleanProductName(product.name)}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--foreground-muted)]">
                    {productCategoryName(product, categoryNames)}
                  </p>
                  <OriginBadge
                    origin={product.origin}
                    supplier={product.supplier}
                  />
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="shrink-0 h-9 w-9 p-0"
                  disabled={toggleLoading === product.id}
                  onClick={() => setPendingToggle(product)}
                  title={
                    product.status === "active"
                      ? "Dar de baja"
                      : "Reactivar"
                  }
                >
                  <Power
                    className={`h-4 w-4 ${
                      product.status === "active"
                        ? "text-rose-400"
                        : "text-emerald-400"
                    }`}
                  />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="shrink-0 h-9 w-9 p-0"
                  disabled={loadingEdit}
                  onClick={async () => {
                    setLoadingEdit(true);
                    try {
                      const res = await fetch(`/api/products/${product.id}`);
                      if (!res.ok) throw new Error("Error al cargar producto");
                      const data = await res.json();
                      setEditProduct({
                        id: data.id || data._id,
                        name: cleanProductName(data.name),
                        description: data.description,
                        price: data.price,
                        currency: data.currency || "USD",
                        stock: data.stock ?? 0,
                        inStock: data.inStock ?? false,
                        status: data.status || "active",
                        categories: data.categories || [],
                        imageUrls: data.imageUrls || [],
                        cloudinaryUrls: data.cloudinaryUrls || [],
                        costPrice: data.costPrice,
                        profitMargin: data.profitMargin,
                      });
                      setShowProductForm(true);
                    } catch (err) {
                      console.error("[AdminProducts] Error fetching product:", err);
                      toast.error("Error al cargar producto para editar");
                    } finally {
                      setLoadingEdit(false);
                    }
                  }}
                >
                  <Edit2 className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="shrink-0 h-9 w-9 p-0 text-rose-400 hover:text-rose-300"
                  disabled={deletingProductId === product.id}
                  onClick={() => setPendingDelete(product)}
                  title="Borrar producto"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>

              {/* Info grid: price, margin, stock, status */}
              <div className="mt-3 grid grid-cols-4 gap-2">
                <div className="rounded-lg bg-slate-900/50 p-2.5">
                  <p className="text-[10px] font-medium uppercase tracking-wider text-[var(--foreground-muted)]">
                    Precio de venta
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-[var(--foreground)]">
                    ${product.price.toFixed(2)}
                  </p>
                  <p
                    className={`mt-0.5 text-[11px] ${
                      productPriceArs(product).stale
                        ? "text-amber-300"
                        : "text-[var(--foreground-muted)]"
                    }`}
                  >
                    {productPriceArs(product).value}
                    <span className="ml-1 text-[9px] uppercase tracking-wide opacity-80">
                      {productPriceArs(product).hint}
                    </span>
                  </p>
                </div>
                <div className="rounded-lg bg-slate-900/50 p-2.5">
                  <p className="text-[10px] font-medium uppercase tracking-wider text-[var(--foreground-muted)]">
                    Margen
                  </p>
                  <div className="mt-1">
                    {product.profitMargin != null ? (
                      <Badge
                        tone={
                          product.profitMargin > 30
                            ? "success"
                            : product.profitMargin >= 15
                            ? "warning"
                            : "danger"
                        }
                      >
                        {product.profitMargin.toFixed(1)}%
                      </Badge>
                    ) : (
                      <span className="text-sm text-[var(--foreground-muted)]">
                        —
                      </span>
                    )}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-900/50 p-2.5">
                  <p className="text-[10px] font-medium uppercase tracking-wider text-[var(--foreground-muted)]">
                    Stock
                  </p>
                  {editingStock === product.id ? (
                    <div className="mt-1 flex items-center gap-1">
                      <Input
                        type="number"
                        min={0}
                        value={stockValue}
                        onChange={(e) => setStockValue(parseInt(e.target.value) || 0)}
                        className="h-8 w-full text-sm"
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleStockSave(product.id, stockValue);
                          if (e.key === "Escape") setEditingStock(null);
                        }}
                      />
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleStockSave(product.id, stockValue)}
                        className="h-8 w-8 p-0 text-emerald-400 shrink-0"
                      >
                        <Save className="h-4 w-4" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditingStock(null)}
                        className="h-8 w-8 p-0 text-rose-400 shrink-0"
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  ) : (
                    <button
                      onClick={() => {
                        setEditingStock(product.id);
                        setStockValue(product.stock);
                      }}
                      className={`mt-0.5 flex items-center gap-1 text-sm font-semibold ${
                        product.stock === 0
                          ? "text-rose-400"
                          : product.stock < 10
                          ? "text-amber-400"
                          : "text-[var(--foreground)]"
                      }`}
                    >
                      {product.stock}
                      <Edit2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
                <div className="rounded-lg bg-slate-900/50 p-2.5">
                  <p className="text-[10px] font-medium uppercase tracking-wider text-[var(--foreground-muted)]">
                    Estado
                  </p>
                  <div className="mt-1">
                    <Badge
                      tone={
                        product.status === "active"
                          ? "success"
                          : product.status === "discontinued"
                          ? "danger"
                          : "warning"
                      }
                    >
                      {product.status === "active"
                        ? "Activo"
                        : product.status === "discontinued"
                        ? "Descontinuado"
                        : product.status}
                    </Badge>
                  </div>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Pagination */}
      {!loading && totalPages > 1 && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-center text-sm text-[var(--foreground-muted)] sm:text-left">
            Página {currentPage} de {totalPages}
            <span className="hidden sm:inline"> · {totalItems} productos</span>
          </span>
          <div className="flex justify-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
              disabled={currentPage === 1}
            >
              ← Anterior
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
              disabled={currentPage === totalPages}
            >
              Siguiente →
            </Button>
          </div>
        </div>
      )}

      <ProductFormModal
        open={showProductForm}
        onClose={() => { setShowProductForm(false); setEditProduct(null); }}
        onSuccess={() => fetchProducts(searchQuery, currentPage, statusFilter, originFilter)}
        editProduct={editProduct}
      />

      {/* Confirm toggle status modal */}
      <ConfirmModal
        open={!!pendingToggle}
        title={
          pendingToggle?.status === "active"
            ? "Dar de baja producto"
            : "Reactivar producto"
        }
        message={
          pendingToggle
            ? `¿Estás seguro de ${
                pendingToggle.status === "active"
                  ? "dar de baja"
                  : "reactivar"
              } "${cleanProductName(pendingToggle.name)}"?`
            : ""
        }
        confirmLabel={
          pendingToggle?.status === "active"
            ? "Dar de baja"
            : "Reactivar"
        }
        variant={pendingToggle?.status === "active" ? "danger" : "default"}
        onConfirm={() => {
          if (pendingToggle) handleToggleStatus(pendingToggle);
        }}
        onCancel={() => setPendingToggle(null)}
      />

      <ConfirmModal
        open={!!pendingDelete}
        title="Borrar producto"
        message={
          pendingDelete
            ? `Vas a borrar "${cleanProductName(pendingDelete.name)}". ${
                pendingDelete.origin === "manual"
                  ? "Es un producto cargado a mano: no vuelve con el próximo scrapeo del proveedor y esta acción no se puede deshacer."
                  : "Es un producto del proveedor: el próximo scrapeo lo vuelve a crear."
              } Las imágenes almacenadas en Cloudinary no se eliminan.`
            : ""
        }
        confirmLabel="Sí, borrar producto"
        variant="danger"
        onConfirm={handleDeleteProduct}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
