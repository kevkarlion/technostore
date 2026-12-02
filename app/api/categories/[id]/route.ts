import { NextRequest, NextResponse } from "next/server";
import {
  categoryController,
  parseJsonBody,
} from "@/api/controllers/category.controller";
import { HttpError, internalServerError } from "@/api/errors/http-error";
import { requireAdmin } from "@/lib/auth/admin-authorization";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function GET(_req: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params;
    return NextResponse.json(await categoryController.getById(id), { status: 200 });
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json(
        { message: error.message, details: error.details },
        { status: error.status }
      );
    }
    const fallback = internalServerError();
    console.error("Error fetching category:", error);
    return NextResponse.json({ message: fallback.message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, { params }: RouteParams) {
  const authorization = await requireAdmin(req);
  if (!authorization.ok) return authorization.response;

  try {
    const { id } = await params;
    const body = await parseJsonBody(req);
    return NextResponse.json(await categoryController.update(id, body), { status: 200 });
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json(
        { message: error.message, details: error.details },
        { status: error.status }
      );
    }
    const fallback = internalServerError();
    console.error("Error updating category:", error);
    return NextResponse.json({ message: fallback.message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: RouteParams) {
  const authorization = await requireAdmin(req);
  if (!authorization.ok) return authorization.response;

  try {
    const { id } = await params;
    const text = await req.text();
    const body = text.trim() ? JSON.parse(text) : {};
    return NextResponse.json(await categoryController.softDelete(id, body), { status: 200 });
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json(
        { message: error.message, details: error.details },
        { status: error.status }
      );
    }
    if (error instanceof SyntaxError) {
      return NextResponse.json({ message: "Invalid JSON body" }, { status: 400 });
    }
    const fallback = internalServerError();
    console.error("Error deleting category:", error);
    return NextResponse.json({ message: fallback.message }, { status: 500 });
  }
}
