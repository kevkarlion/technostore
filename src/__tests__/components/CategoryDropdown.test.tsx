import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import CategoryDropdown from "@/components/admin/CategoryDropdown";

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

describe("CategoryDropdown", () => {
  it("renders a multilevel tree grouped by catalog", () => {
    render(
      <CategoryDropdown
        categories={categories}
        selected={new Set()}
        onChange={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /seleccionar categorías/i }));

    expect(screen.getByText("Importados")).toBeInTheDocument();
    expect(screen.getByText("Hardware")).toBeInTheDocument();
    expect(screen.getByText("Placas de video")).toBeInTheDocument();
  });

  it("selects a leaf by slug", () => {
    const onChange = vi.fn();
    render(
      <CategoryDropdown
        categories={categories}
        selected={new Set()}
        onChange={onChange}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /seleccionar categorías/i }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Placas de video" }));

    expect(onChange).toHaveBeenCalledWith(
      new Set(["importados-placas-de-video"])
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

    fireEvent.click(screen.getByRole("button", { name: /seleccionar categorías/i }));
    fireEvent.click(
      screen.getByRole("button", { name: "Seleccionar todo el subárbol (2)" })
    );

    expect(onChange).toHaveBeenCalledWith(
      new Set(["importados-placas-de-video", "importados-procesadores"])
    );
  });
});
