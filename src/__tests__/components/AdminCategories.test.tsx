import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import AdminCategories from "@/components/admin/sections/AdminCategories";

const categories = [
  {
    id: "root-capelletti",
    name: "Capelletti",
    slug: "capelletti",
    description: "Catálogo del proveedor",
    parentId: null,
    path: "capelletti",
    depth: 1,
    source: "supplier",
    position: 0,
    isVisible: true,
    productCount: 30,
    children: [
      {
        id: "cat-monitores",
        name: "Monitores",
        slug: "monitores",
        description: "Pantallas",
        parentId: "root-capelletti",
        path: "capelletti/monitores",
        depth: 2,
        source: "supplier",
        position: 0,
        isVisible: true,
        productCount: 12,
        children: [
          {
            id: "cat-gaming",
            name: "Gaming",
            slug: "monitores-gaming",
            parentId: "cat-monitores",
            path: "capelletti/monitores/gaming",
            depth: 3,
            source: "supplier",
            position: 0,
            isVisible: true,
            productCount: 5,
          },
        ],
      },
    ],
  },
  {
    id: "root-importados",
    name: "Importados",
    slug: "importados",
    parentId: null,
    path: "importados",
    depth: 1,
    source: "manual",
    position: 1,
    isVisible: true,
    productCount: 3,
    children: [
      {
        id: "cat-importados-hardware",
        name: "Hardware",
        slug: "importados-hardware",
        parentId: "root-importados",
        path: "importados/hardware",
        depth: 2,
        source: "manual",
        position: 0,
        isVisible: true,
        productCount: 19,
        children: [
          {
            id: "cat-importados-placas",
            name: "Placas de Video",
            slug: "importados-placas-de-video",
            parentId: "cat-importados-hardware",
            path: "importados/hardware/placas-de-video",
            depth: 3,
            source: "manual",
            position: 0,
            isVisible: true,
            productCount: 19,
          },
        ],
      },
    ],
  },
];

function response(data: unknown) {
  return Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve(data),
  });
}

describe("AdminCategories", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders the category tree loaded from the API", async () => {
    const fetch = vi.fn().mockReturnValue(response({ items: categories, total: 2 }));
    vi.stubGlobal("fetch", fetch);

    render(<AdminCategories />);

    await waitFor(() => {
      expect(screen.getByText("Capelletti")).toBeInTheDocument();
      expect(screen.getByText("Importados")).toBeInTheDocument();
    });

    expect(fetch).toHaveBeenCalledWith(
      "/api/categories?tree=1&includeDeleted=1"
    );
    expect(screen.getByText(/\/monitores · Nivel 2/)).toBeInTheDocument();
    expect(screen.getAllByText(/Nivel 2/).length).toBeGreaterThan(0);
    expect(screen.getByText("12 productos")).toBeInTheDocument();
  });

  it("shows impact counts in the delete confirmation", async () => {
    const fetch = vi.fn((url: string | URL | Request, options?: RequestInit) => {
      const href = typeof url === "string" ? url : url.toString();
      if (href.includes("/impact")) {
        return response({ children: 2, descendants: 5, products: 3 });
      }
      return response({ items: categories, total: 2 });
    });
    vi.stubGlobal("fetch", fetch);

    render(<AdminCategories />);

    await waitFor(() => expect(screen.getByText("Capelletti")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Eliminar Hardware" }));

    await waitFor(() => {
      expect(screen.getByText(/2 hijos/i)).toBeInTheDocument();
      expect(screen.getByText(/5 descendientes/i)).toBeInTheDocument();
      expect(screen.getByText(/3 productos se ven afectados/i)).toBeInTheDocument();
      expect(screen.getByText(/no se eliminan/i)).toBeInTheDocument();
    });
  });

  it("does not delete when the impact confirmation is cancelled", async () => {
    const fetch = vi.fn((url: string | URL | Request, options?: RequestInit) => {
      const href = typeof url === "string" ? url : url.toString();
      if (href.includes("/impact")) {
        return response({ children: 1, descendants: 1, products: 2 });
      }
      return response({ items: categories, total: 2 });
    });
    vi.stubGlobal("fetch", fetch);

    render(<AdminCategories />);

    await waitFor(() => expect(screen.getByText("Capelletti")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Eliminar Hardware" }));

    await waitFor(() => expect(screen.getByRole("button", { name: "Cancelar" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(
      fetch.mock.calls.some(([, options]) => options?.method === "DELETE")
    ).toBe(false);
  });

  it("shows the Capelletti branch as read only", async () => {
    const fetch = vi.fn().mockReturnValue(response({ items: categories, total: 2 }));
    vi.stubGlobal("fetch", fetch);

    render(<AdminCategories />);

    await waitFor(() => expect(screen.getByText("Capelletti")).toBeInTheDocument());

    // El scraper es el dueño de la taxonomia de Capelletti: no hay acciones
    // de edicion, movimiento, baja ni reordenamiento en esa rama.
    expect(screen.queryByRole("button", { name: "Editar Monitores" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Mover Monitores" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Eliminar Monitores" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Subir Monitores" })
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Nueva subcategoría de Monitores" })
    ).toBeNull();

    // En Importados, en cambio, todas las acciones estan disponibles.
    expect(
      screen.getByRole("button", { name: "Editar Hardware" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Mover Hardware" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Eliminar Hardware" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Nueva subcategoría de Hardware" })
    ).toBeInTheDocument();
  });
});
