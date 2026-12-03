import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import CategoryDropdown, { sortBySpecificity } from "@/components/admin/CategoryDropdown";

const categories = [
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
        children: [
          {
            id: "gpu",
            name: "Placas de video",
            slug: "importados-placas-de-video",
            parentId: "hardware",
            path: "importados/hardware/placas-de-video",
            depth: 3,
            source: "manual" as const,
            position: 0,
            isVisible: true,
          },
          {
            id: "cpu",
            name: "Procesadores",
            slug: "importados-procesadores",
            parentId: "hardware",
            path: "importados/hardware/procesadores",
            depth: 3,
            source: "manual" as const,
            position: 1,
            isVisible: true,
          },
        ],
      },
    ],
  },
];

const supplierCategories = [
  {
    id: "capelletti-root",
    name: "Capelletti",
    slug: "capelletti",
    parentId: null,
    path: "capelletti",
    depth: 1,
    source: "supplier" as const,
    position: 0,
    isVisible: true,
    children: [
      {
        id: "notebooks",
        name: "Notebooks",
        slug: "notebooks",
        parentId: "capelletti-root",
        path: "capelletti/notebooks",
        depth: 2,
        source: "supplier" as const,
        position: 0,
        isVisible: true,
      },
    ],
  },
];

function openDropdown() {
  fireEvent.click(
    screen.getByRole("button", {
      name: /seleccionar categorías|categorías seleccionadas/i,
    })
  );
}

describe("CategoryDropdown", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("renders a multilevel tree grouped by catalog", () => {
    render(
      <CategoryDropdown
        categories={categories}
        selected={new Set()}
        onChange={vi.fn()}
      />
    );

    openDropdown();

    expect(screen.getByText("Importados")).toBeInTheDocument();
    expect(screen.getByText("Hardware")).toBeInTheDocument();
    expect(screen.getByText("Placas de video")).toBeInTheDocument();
  });

  it("selects a leaf by slug together with its ancestor chain", () => {
    const onChange = vi.fn();
    render(
      <CategoryDropdown
        categories={categories}
        selected={new Set()}
        onChange={onChange}
      />
    );

    openDropdown();
    fireEvent.click(screen.getByRole("checkbox", { name: "Placas de video" }));

    expect(onChange).toHaveBeenCalledWith(
      new Set(["importados-placas-de-video", "importados-hardware"])
    );
  });

  it("selects the whole subtree of a parent", () => {
    const onChange = vi.fn();
    render(
      <CategoryDropdown
        categories={categories}
        selected={new Set()}
        onChange={onChange}
      />
    );

    openDropdown();
    fireEvent.click(
      screen.getByRole("button", { name: "Seleccionar todo el subárbol (2)" })
    );

    expect(onChange).toHaveBeenCalledWith(
      new Set([
        "importados-placas-de-video",
        "importados-procesadores",
        "importados-hardware",
      ])
    );
  });

  it("selects a grandchild together with its parent child", () => {
    const onChange = vi.fn();
    render(
      <CategoryDropdown
        categories={categories}
        selected={new Set()}
        onChange={onChange}
      />
    );

    openDropdown();
    fireEvent.click(screen.getByRole("checkbox", { name: "Placas de video" }));

    expect(onChange).toHaveBeenCalledWith(
      new Set(["importados-placas-de-video", "importados-hardware"])
    );
  });

  it("does not select the catalog root when selecting a parent", () => {
    const onChange = vi.fn();
    render(
      <CategoryDropdown
        categories={categories}
        selected={new Set()}
        onChange={onChange}
      />
    );

    openDropdown();
    fireEvent.click(screen.getByRole("checkbox", { name: "Hardware" }));

    expect(onChange).toHaveBeenCalled();
    const selection = onChange.mock.calls[0][0] as Set<string>;
    expect(selection.has("importados")).toBe(false);
    expect(selection.has("importados-hardware")).toBe(true);
    expect(selection.has("importados-placas-de-video")).toBe(true);
  });

  it("removes the node, its descendants and its ancestors when deselecting", () => {
    const onChange = vi.fn();
    render(
      <CategoryDropdown
        categories={categories}
        selected={new Set([
          "importados-hardware",
          "importados-placas-de-video",
          "importados-procesadores",
        ])}
        onChange={onChange}
      />
    );

    openDropdown();
    fireEvent.click(screen.getByRole("checkbox", { name: "Placas de video" }));

    expect(onChange).toHaveBeenCalledWith(
      new Set(["importados-procesadores"])
    );
  });

  it("offers the quick creation control for the imported tree", () => {
    render(
      <CategoryDropdown
        categories={categories}
        selected={new Set()}
        onChange={vi.fn()}
      />
    );

    openDropdown();

    expect(
      screen.getByRole("button", { name: "+ Nueva categoría / subcategoría" })
    ).toBeInTheDocument();
  });

  it("does not offer the quick creation control for the supplier tree", () => {
    render(
      <CategoryDropdown
        categories={supplierCategories}
        selected={new Set()}
        onChange={vi.fn()}
      />
    );

    openDropdown();

    expect(
      screen.queryByRole("button", { name: "+ Nueva categoría / subcategoría" })
    ).not.toBeInTheDocument();
  });

  it("creates a category with the chosen parent and reports it", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: () =>
        Promise.resolve({
          id: "new-category",
          name: "Placas de video",
          slug: "importados-placas-de-video-2",
          parentId: "hardware",
        }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const onCategoryCreated = vi.fn();

    render(
      <CategoryDropdown
        categories={categories}
        selected={new Set()}
        onChange={vi.fn()}
        onCategoryCreated={onCategoryCreated}
      />
    );

    openDropdown();
    fireEvent.click(
      screen.getByRole("button", { name: "+ Nueva categoría / subcategoría" })
    );
    fireEvent.change(screen.getByLabelText("Nombre de la nueva categoría"), {
      target: { value: "  Placas de video  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Crear categoría" }));

    await waitFor(() => {
      expect(onCategoryCreated).toHaveBeenCalledWith({
        id: "new-category",
        name: "Placas de video",
        slug: "importados-placas-de-video-2",
        parentId: "hardware",
      });
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/categories",
      expect.objectContaining({ method: "POST" })
    );
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body).toEqual({
      name: "Placas de video",
      parentId: "root",
    });
  });

  it("offers the children of Importados as parents of a subcategory", () => {
    render(
      <CategoryDropdown
        categories={categories}
        selected={new Set()}
        onChange={vi.fn()}
      />
    );

    openDropdown();
    fireEvent.click(
      screen.getByRole("button", { name: "+ Nueva categoría / subcategoría" })
    );
    fireEvent.click(screen.getByRole("tab", { name: "Nueva subcategoría" }));

    const group = screen.getByRole("radiogroup", {
      name: "Categoría padre de la subcategoría",
    });
    const labels = Array.from(group.querySelectorAll("label")).map(
      (label) => label.textContent?.trim()
    );
    expect(labels).toEqual(["Hardware", "+ Crear una categoría padre…"]);
  });

  it("creates a subcategory under the chosen child", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: () =>
        Promise.resolve({
          id: "new-subcategory",
          name: "Placas de video",
          slug: "importados-placas-de-video",
          parentId: "hardware",
        }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const onCategoryCreated = vi.fn();

    render(
      <CategoryDropdown
        categories={categories}
        selected={new Set()}
        onChange={vi.fn()}
        onCategoryCreated={onCategoryCreated}
      />
    );

    openDropdown();
    fireEvent.click(
      screen.getByRole("button", { name: "+ Nueva categoría / subcategoría" })
    );
    fireEvent.click(screen.getByRole("tab", { name: "Nueva subcategoría" }));
    fireEvent.click(screen.getByRole("radio", { name: "Hardware" }));
    fireEvent.change(
      screen.getByLabelText("Nombre de la nueva subcategoría"),
      { target: { value: "Placas de video" } }
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Crear subcategoría" })
    );

    await waitFor(() => {
      expect(onCategoryCreated).toHaveBeenCalledWith(
        expect.objectContaining({ slug: "importados-placas-de-video" })
      );
    });

    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body).toEqual({
      name: "Placas de video",
      parentId: "hardware",
    });
  });

  it("creates the missing parent first and then the subcategory", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        json: () =>
          Promise.resolve({
            id: "new-parent",
            name: "Hardware",
            slug: "importados-hardware",
            parentId: "importados",
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        json: () =>
          Promise.resolve({
            id: "new-child",
            name: "Placas de video",
            slug: "importados-placas-de-video",
            parentId: "new-parent",
          }),
      });
    vi.stubGlobal("fetch", fetchMock);
    const onCategoryCreated = vi.fn();

    render(
      <CategoryDropdown
        categories={categories}
        selected={new Set()}
        onChange={vi.fn()}
        onCategoryCreated={onCategoryCreated}
      />
    );

    openDropdown();
    fireEvent.click(
      screen.getByRole("button", { name: "+ Nueva categoría / subcategoría" })
    );
    fireEvent.click(screen.getByRole("tab", { name: "Nueva subcategoría" }));
    fireEvent.click(
      screen.getByRole("radio", { name: "+ Crear una categoría padre…" })
    );
    fireEvent.change(
      screen.getByLabelText("Nombre de la nueva categoría padre"),
      { target: { value: "Hardware" } }
    );
    fireEvent.change(
      screen.getByLabelText("Nombre de la nueva subcategoría"),
      { target: { value: "Placas de video" } }
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Crear subcategoría" })
    );

    await waitFor(() => {
      expect(onCategoryCreated).toHaveBeenCalledWith(
        expect.objectContaining({ id: "new-child" })
      );
    });

    // Dos llamadas: primero el padre (hijo de Importados), después el nieto.
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toEqual({
      name: "Hardware",
      parentId: "root",
    });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body as string)).toEqual({
      name: "Placas de video",
      parentId: "new-parent",
    });
  });

  it("shows a readable message when the backend rejects the name", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        json: () =>
          Promise.resolve({
            message:
              'There is already a category named "Placas de video" under this parent',
          }),
      })
    );

    render(
      <CategoryDropdown
        categories={categories}
        selected={new Set()}
        onChange={vi.fn()}
        onCategoryCreated={vi.fn()}
      />
    );

    openDropdown();
    fireEvent.click(
      screen.getByRole("button", { name: "+ Nueva categoría / subcategoría" })
    );
    fireEvent.change(screen.getByLabelText("Nombre de la nueva categoría"), {
      target: { value: "Placas de video" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Crear categoría" }));

    await waitFor(() => {
      expect(
        screen.getByText("Ya existe una categoría con ese nombre bajo este padre")
      ).toBeInTheDocument();
    });
  });

  it("does not submit an empty name", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    render(
      <CategoryDropdown
        categories={categories}
        selected={new Set()}
        onChange={vi.fn()}
      />
    );

    openDropdown();
    fireEvent.click(
      screen.getByRole("button", { name: "+ Nueva categoría / subcategoría" })
    );
    fireEvent.click(screen.getByRole("button", { name: "Crear categoría" }));

    await waitFor(() => {
      expect(
        screen.getByText("Escribe un nombre para la categoría")
      ).toBeInTheDocument();
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("sortBySpecificity", () => {
  const tree = [
    {
      id: "1",
      name: "Importados",
      slug: "importados",
      depth: 1,
      children: [
        {
          id: "2",
          name: "Hardware",
          slug: "importados-hardware",
          depth: 2,
          children: [
            {
              id: "3",
              name: "Placas de Video",
              slug: "importados-placas-de-video",
              depth: 3,
              children: [],
            },
          ],
        },
      ],
    },
  ];

  it("ordena la hoja primero y despues los ancestros", () => {
    expect(
      sortBySpecificity(
        ["importados-hardware", "importados-placas-de-video"],
        tree
      )
    ).toEqual(["importados-placas-de-video", "importados-hardware"]);
  });

  it("deja intacto un orden que ya es correcto", () => {
    expect(
      sortBySpecificity(
        ["importados-placas-de-video", "importados-hardware"],
        tree
      )
    ).toEqual(["importados-placas-de-video", "importados-hardware"]);
  });
});

