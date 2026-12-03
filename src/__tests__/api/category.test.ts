import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  findOne: vi.fn(),
  find: vi.fn(),
  insertOne: vi.fn(),
  updateOne: vi.fn(),
  updateMany: vi.fn(),
  deleteOne: vi.fn(),
  countDocuments: vi.fn(),
  bulkWrite: vi.fn(),
  createIndex: vi.fn(),
  aggregate: vi.fn(),
  toArray: vi.fn(),
  sort: vi.fn(),
}));

vi.mock("@/config/db", () => ({
  getDb: vi.fn().mockResolvedValue({
    collection: vi.fn().mockReturnValue({
      findOne: mocks.findOne,
      find: mocks.find,
      insertOne: mocks.insertOne,
      updateOne: mocks.updateOne,
      updateMany: mocks.updateMany,
      deleteOne: mocks.deleteOne,
      countDocuments: mocks.countDocuments,
      bulkWrite: mocks.bulkWrite,
      createIndex: mocks.createIndex,
      aggregate: mocks.aggregate,
      sort: mocks.sort,
      toArray: mocks.toArray,
    }),
  }),
}));

vi.mock("@/lib/auth/jwt", () => ({
  verifyToken: vi.fn(),
}));

import { categoryRepository } from "@/api/repository/category.repository";
import { categoryService } from "@/api/services/category.service";
import { HttpError } from "@/api/errors/http-error";
import {
  GET as GET_CATEGORIES,
  POST,
} from "../../../app/api/categories/route";
import { verifyToken } from "@/lib/auth/jwt";
import type { Category } from "@/domain/models/category";

function makeCategory(overrides: Partial<Category> = {}): Category {
  return {
    id: "507f1f77bcf86cd799439011",
    name: "Importados",
    slug: "importados",
    path: "importados",
    depth: 1,
    source: "manual",
    position: 0,
    isVisible: true,
    ...overrides,
  };
}

function request(body?: unknown, token?: string) {
  const headers = new Headers();
  if (token) headers.set("cookie", `admin-token=${token}`);
  if (body !== undefined) headers.set("content-type", "application/json");
  return new NextRequest(new URL("http://localhost/api/categories"), {
    method: "POST",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.find.mockReturnValue({
    sort: mocks.sort,
    toArray: mocks.toArray,
  });
  mocks.sort.mockReturnThis();
  mocks.toArray.mockResolvedValue([]);
  mocks.aggregate.mockReturnValue({
    toArray: vi.fn().mockResolvedValue([]),
  });
});

describe("categoryRepository.findAll", () => {
  it("filters soft-deleted categories by default", async () => {
    await categoryRepository.findAll();

    const [filter] = mocks.find.mock.calls[0];
    expect(filter.deletedAt).toBeNull();
  });

  it("includes soft-deleted categories when requested", async () => {
    await categoryRepository.findAll({ includeDeleted: true });

    const [filter] = mocks.find.mock.calls[0];
    expect(filter).not.toHaveProperty("deletedAt");
  });

  it("upserts supplier-owned fields without touching tree fields", async () => {
    mocks.updateOne.mockResolvedValue({ upsertedId: null, modifiedCount: 1 });

    await categoryRepository.upsertMany([
      {
        name: "Teclados",
        slug: "teclados",
        description: "Supplier description",
        supplierId: "jotakp",
        supplierCategoryId: 12,
      },
    ]);

    const [, update] = mocks.updateOne.mock.calls[0];
    expect(Object.keys(update.$set).sort()).toEqual([
      "description",
      "name",
      "supplierCategoryId",
      "supplierId",
      "updatedAt",
    ]);
    expect(update.$set).not.toHaveProperty("parentId");
    expect(update.$set).not.toHaveProperty("path");
    expect(update.$set).not.toHaveProperty("depth");
    expect(update.$set).not.toHaveProperty("source");
    expect(update.$set).not.toHaveProperty("position");
    expect(update.$set).not.toHaveProperty("isVisible");
    expect(update.$set).not.toHaveProperty("deletedAt");
  });
});

describe("categoryService", () => {
  it("counts the products of every category with a single query", async () => {
    mocks.toArray.mockResolvedValue([
      {
        _id: "507f1f77bcf86cd799439011",
        name: "Importados",
        slug: "importados",
        path: "importados",
        depth: 1,
        source: "manual",
        position: 0,
        isVisible: true,
      },
      {
        _id: "507f1f77bcf86cd799439012",
        name: "Hardware",
        slug: "importados-hardware",
        parentId: "507f1f77bcf86cd799439011",
        path: "importados/hardware",
        depth: 2,
        source: "manual",
        position: 0,
        isVisible: true,
      },
    ]);
    mocks.aggregate.mockReturnValue({
      toArray: vi.fn().mockResolvedValue([{ _id: "importados", count: 7 }]),
    });

    const result = (await categoryService.list({})) as Category[];

    expect(mocks.aggregate).toHaveBeenCalledTimes(1);
    expect(mocks.countDocuments).not.toHaveBeenCalled();
    expect(result[0].productCount).toBe(7);
    expect(result[1].productCount).toBe(0);
  });

  it("rejects a name that already exists under the same parent", async () => {
    vi.spyOn(categoryRepository, "findById").mockResolvedValue(
      makeCategory({ id: "root-importados", source: "manual", slug: "importados" })
    );
    vi.spyOn(categoryRepository, "findChildren").mockResolvedValue([
      makeCategory({ id: "child-1", name: "Hardware", parentId: "root-importados" }),
    ]);

    await expect(
      categoryService.create({ name: " hardware ", parentId: "root-importados" })
    ).rejects.toThrow(/already a category named/i);
  });

  it("rejects creating a child under the supplier taxonomy", async () => {
    vi.spyOn(categoryRepository, "findById").mockResolvedValue(
      makeCategory({ id: "root-capelletti", source: "supplier", slug: "capelletti" })
    );

    await expect(
      categoryService.create({ name: "Monitor nuevo", parentId: "root-capelletti" })
    ).rejects.toThrow(/managed by the scraper/i);
  });

  it("rejects renaming a category to a name that already exists", async () => {
    vi.spyOn(categoryRepository, "findById").mockResolvedValue(
      makeCategory({ id: "child-1", name: "Hardware", parentId: "root-importados", source: "manual" })
    );
    vi.spyOn(categoryRepository, "findChildren").mockResolvedValue([
      makeCategory({ id: "child-2", name: "Audio", parentId: "root-importados" }),
    ]);

    await expect(
      categoryService.update("child-1", { name: "Audio" })
    ).rejects.toThrow(/already a category named/i);
  });

  it("rejects editing a category of the supplier taxonomy", async () => {
    vi.spyOn(categoryRepository, "findById").mockResolvedValue(
      makeCategory({ id: "cat-monitores", name: "Monitores", source: "supplier" })
    );

    await expect(
      categoryService.update("cat-monitores", { name: "Pantallas" })
    ).rejects.toThrow(/managed by the scraper/i);
  });

  it("rejects a create without parentId", async () => {
    await expect(
      categoryService.create({ name: "Sin padre" })
    ).rejects.toBeInstanceOf(HttpError);
  });

  it("inherits source from the parent", async () => {
    const parent = makeCategory({ id: "parent", source: "manual" });
    vi.spyOn(categoryRepository, "findById").mockResolvedValue(parent);
    vi.spyOn(categoryRepository, "findChildren").mockResolvedValue([]);
    const create = vi
      .spyOn(categoryRepository, "create")
      .mockResolvedValue(makeCategory({ source: "manual" }));

    await categoryService.create({ name: "Child", parentId: "parent" });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ parentId: "parent", source: "manual" })
    );
  });

  it("rejects moving a node under its own descendant", async () => {
    vi.spyOn(categoryRepository, "findById").mockResolvedValue(
      makeCategory({ id: "node", path: "importados/node" })
    );
    vi.spyOn(categoryRepository, "findDescendants").mockResolvedValue([
      makeCategory({ id: "descendant", path: "importados/node/descendant" }),
    ]);

    await expect(
      categoryService.move("node", { parentId: "descendant" })
    ).rejects.toBeInstanceOf(HttpError);
  });

  it("cascades a soft delete to descendants without touching products", async () => {
    vi.spyOn(categoryRepository, "findById").mockResolvedValue(
      makeCategory({ id: "node" })
    );
    const countProducts = vi.spyOn(categoryRepository, "countProducts");
    const softDelete = vi
      .spyOn(categoryRepository, "softDelete")
      .mockResolvedValue(2);

    await categoryService.softDelete("node");

    expect(softDelete).toHaveBeenCalledWith("node");
    expect(countProducts).not.toHaveBeenCalled();
  });

  it("restores the node and its descendants", async () => {
    vi.spyOn(categoryRepository, "findById").mockResolvedValue(
      makeCategory({ id: "node" })
    );
    const restore = vi.spyOn(categoryRepository, "restore").mockResolvedValue(2);

    await categoryService.restore("node");

    expect(restore).toHaveBeenCalledWith("node");
  });
});

describe("categoryRepository.restore", () => {
  it("keeps the original path and depth of the restored node", async () => {
    const nodeId = "6a689997c88b1396de8bcbe5";
    const parentId = "6b1084cd67d4719fd97116a7";

    // Un test anterior espia categoryRepository.restore: hay que usar el metodo
    // real para comprobar el recalculo del path.
    vi.mocked(categoryRepository.restore).mockRestore?.();

    vi.spyOn(categoryRepository, "findById")
      .mockResolvedValueOnce({
        id: nodeId,
        name: "Placas de Video",
        slug: "placas-de-video",
        path: "capelletti/hardware/placas-de-video",
        depth: 3,
        parentId,
        source: "supplier",
        position: 10,
        isVisible: true,
        deletedAt: new Date(),
      } as any)
      .mockResolvedValueOnce({
        id: parentId,
        name: "Hardware",
        slug: "hardware",
        path: "capelletti/hardware",
        depth: 2,
        parentId: "6b1084cd67d4719fd97116a8",
        source: "supplier",
        position: 7,
        isVisible: true,
        deletedAt: null,
      } as any);
    mocks.find.mockReturnValue({
      sort: mocks.sort,
      toArray: vi.fn().mockResolvedValue([]),
    });

    await categoryRepository.restore(nodeId);

    const [, update] = mocks.updateOne.mock.calls[0];
    expect(update.$set.path).toBe("capelletti/hardware/placas-de-video");
    expect(update.$set.depth).toBe(3);
    expect(update.$set.deletedAt).toBeNull();
  });
});

describe("category route", () => {
  it("keeps the public list response backward compatible", async () => {
    vi.spyOn(categoryRepository, "findAll").mockResolvedValue([
      makeCategory(),
    ]);
    vi.spyOn(categoryRepository, "countProducts").mockResolvedValue(0);

    const response = await GET_CATEGORIES(
      new NextRequest(new URL("http://localhost/api/categories"))
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ total: 1 });
    expect(body.items[0]).toMatchObject({
      id: expect.any(String),
      name: expect.any(String),
      slug: expect.any(String),
      path: expect.any(String),
      depth: expect.any(Number),
      source: expect.any(String),
      position: expect.any(Number),
      isVisible: expect.any(Boolean),
    });
  });

  it("rejects an invalid payload with 400", async () => {
    vi.mocked(verifyToken).mockResolvedValue({
      userId: "admin-1",
      role: "admin",
    } as never);

    const response = await POST(request({ name: "Missing parent" }, "token"));

    expect(response.status).toBe(400);
  });

  it("rejects an unauthenticated write with 401", async () => {
    const response = await POST(request({ name: "Child", parentId: "parent" }));

    expect(response.status).toBe(401);
  });
});
