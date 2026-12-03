import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import ProductFormModal from "@/components/admin/ProductFormModal";
import NewProductModal from "@/components/admin/NewProductModal";

function mockProductApi() {
  return vi.fn((url: string | URL | Request, options?: RequestInit) => {
    const href = typeof url === "string" ? url : url.toString();

    if (href.includes("/api/categories")) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ items: [] }),
      });
    }

    if (href.includes("/api/products") && options?.method === "POST") {
      return Promise.resolve({
        ok: true,
        status: 201,
        json: () => Promise.resolve({ id: "created-product" }),
      });
    }

    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ items: [] }),
    });
  });
}

const importedTree = [
  {
    id: "root",
    name: "Importados",
    slug: "importados",
    parentId: null,
    path: "importados",
    depth: 1,
    source: "manual" as const,
    position: 0,
    isVisible: true,
    children: [
      {
        id: "hardware",
        name: "Hardware",
        slug: "importados-hardware",
        parentId: "root",
        path: "importados/hardware",
        depth: 2,
        source: "manual" as const,
        position: 0,
        isVisible: true,
      },
    ],
  },
];

function mockProductApiWithTree(items: unknown[]) {
  return vi.fn((url: string | URL | Request, options?: RequestInit) => {
    const href = typeof url === "string" ? url : url.toString();

    if (href.includes("/api/categories")) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ items }),
      });
    }

    if (href.includes("/api/products") && options?.method === "POST") {
      return Promise.resolve({
        ok: true,
        status: 201,
        json: () => Promise.resolve({ id: "created-product" }),
      });
    }

    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ items: [] }),
    });
  });
}

describe("ProductFormModal", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("requests the imported catalog for a new manual product", async () => {
    const fetch = mockProductApi();
    vi.stubGlobal("fetch", fetch);

    render(
      <ProductFormModal open onClose={vi.fn()} onSuccess={vi.fn()} />
    );

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        "/api/categories?tree=1&source=manual"
      );
    });
  });

  it("requests the supplier catalog when editing a supplier product", async () => {
    const fetch = mockProductApi();
    vi.stubGlobal("fetch", fetch);

    render(
      <ProductFormModal
        open
        onClose={vi.fn()}
        onSuccess={vi.fn()}
        editProduct={{
          id: "supplier-product",
          name: "Producto del proveedor",
          price: 100,
          currency: "USD",
          stock: 1,
          inStock: true,
          status: "active",
          categories: [],
          imageUrls: [],
          origin: "supplier",
        }}
      />
    );

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        "/api/categories?tree=1&source=supplier"
      );
    });
  });

  it("warns about storefront visibility when an imported category is selected", async () => {
    const fetch = mockProductApiWithTree(importedTree);
    vi.stubGlobal("fetch", fetch);

    render(
      <ProductFormModal open onClose={vi.fn()} onSuccess={vi.fn()} />
    );

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        "/api/categories?tree=1&source=manual"
      );
    });

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Seleccionar categorías" })
      ).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Seleccionar categorías" })
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Hardware" }));

    await waitFor(() => {
      expect(
        screen.getByText(/todavía no se verá en las categorías del storefront/i)
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("checkbox", { name: "Hardware" }));

    await waitFor(() => {
      expect(
        screen.queryByText(/todavía no se verá en las categorías del storefront/i)
      ).not.toBeInTheDocument();
    });
  });

  it("sends the entered cost price when creating a product", async () => {
    const fetch = mockProductApi();
    vi.stubGlobal("fetch", fetch);

    render(
      <ProductFormModal open onClose={vi.fn()} onSuccess={vi.fn()} />
    );

    fireEvent.change(screen.getByPlaceholderText("Nombre del producto"), {
      target: { value: "Producto manual" },
    });
    fireEvent.change(screen.getByPlaceholderText("0.00"), {
      target: { value: "42.50" },
    });
    fireEvent.change(screen.getAllByPlaceholderText("0")[0], {
      target: { value: "25" },
    });
    fireEvent.change(screen.getAllByPlaceholderText("0")[1], {
      target: { value: "3" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Crear Producto" }));

    await waitFor(() => {
      const createCall = fetch.mock.calls.find(
        ([url, options]) =>
          typeof url === "string" &&
          url.endsWith("/api/products") &&
          options?.method === "POST"
      );
      expect(createCall).toBeDefined();

      const body = JSON.parse(
        (createCall?.[1] as RequestInit).body as string
      );
      expect(body).toMatchObject({
        name: "Producto manual",
        costPrice: 42.5,
        profitMargin: 25,
        stock: 3,
        inStock: true,
      });
    });
  });
});

// The creation form lives in its own file, but this file is the allowed
// surface for the product form tests of this feature.
describe("NewProductModal", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("warns about storefront visibility when an imported category is selected", async () => {
    const fetch = mockProductApiWithTree(importedTree);
    vi.stubGlobal("fetch", fetch);

    render(
      <NewProductModal open onClose={vi.fn()} onSuccess={vi.fn()} />
    );

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        "/api/categories?tree=1&source=manual"
      );
    });

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Seleccionar categorías" })
      ).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Seleccionar categorías" })
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Hardware" }));

    await waitFor(() => {
      expect(
        screen.getByText(/todavía no se verá en las categorías del storefront/i)
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("checkbox", { name: "Hardware" }));

    await waitFor(() => {
      expect(
        screen.queryByText(/todavía no se verá en las categorías del storefront/i)
      ).not.toBeInTheDocument();
    });
  });
});

describe("ProductFormModal — origen del producto", () => {
  const scraped = {
    id: "prod-scrapeado",
    name: "Disco SSD Hiksemi",
    price: 100,
    costPrice: 80,
    profitMargin: 25,
    currency: "USD",
    stock: 3,
    inStock: true,
    status: "active",
    categories: ["memorias"],
    imageUrls: [],
    cloudinaryUrls: [],
    origin: "supplier" as const,
  };

  it("no deja elegir categoría en un producto del scrapeo", async () => {
    const fetch = vi.fn((url: string | URL | Request) => {
      const href = typeof url === "string" ? url : url.toString();
      if (href.includes("/api/categories")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              items: [
                {
                  id: "cat-capelletti",
                  name: "Capelletti",
                  slug: "capelletti",
                  path: "capelletti",
                  depth: 1,
                  source: "supplier",
                  position: 0,
                  isVisible: true,
                  children: [
                    {
                      id: "cat-memorias",
                      name: "Memorias",
                      slug: "memorias",
                      path: "capelletti/memorias",
                      depth: 2,
                      source: "supplier",
                      position: 0,
                      isVisible: true,
                      children: [],
                    },
                  ],
                },
              ],
              total: 1,
            }),
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(scraped),
      });
    });
    vi.stubGlobal("fetch", fetch);

    render(<ProductFormModal open onClose={() => {}} onSuccess={() => {}} editProduct={scraped} />);

    await waitFor(() => {
      expect(screen.getByText(/la define el proveedor/i)).toBeInTheDocument();
    });

    // No hay selector de categorías: la del scrapeo no se toca.
    expect(
      screen.queryByRole("button", { name: /Seleccionar categorías/i })
    ).toBeNull();
    expect(screen.getByText("Memorias")).toBeInTheDocument();
  });
});
