import { NextRequest, NextResponse } from "next/server";
import { categoryController } from "@/api/controllers/category.controller";
import { HttpError, internalServerError } from "@/api/errors/http-error";
import { requireAdmin } from "@/lib/auth/admin-authorization";

export async function GET(req: NextRequest) {
  try {
    return NextResponse.json(await categoryController.list(req), { status: 200 });
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json(
        { message: error.message, details: error.details },
        { status: error.status }
      );
    }
    console.error("Error fetching categories:", error);
    const fallback = internalServerError();
    return NextResponse.json({ message: fallback.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const authorization = await requireAdmin(req);
  if (!authorization.ok) return authorization.response;

  try {
    const category = await categoryController.create(req);
    return NextResponse.json(category, { status: 201 });
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json(
        { message: error.message, details: error.details },
        { status: error.status }
      );
    }
    console.error("Error creating category:", error);
    const fallback = internalServerError();
    return NextResponse.json({ message: fallback.message }, { status: 500 });
  }
}
