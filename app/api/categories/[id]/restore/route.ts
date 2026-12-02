import { NextRequest, NextResponse } from "next/server";
import { categoryController } from "@/api/controllers/category.controller";
import { HttpError, internalServerError } from "@/api/errors/http-error";
import { requireAdmin } from "@/lib/auth/admin-authorization";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function POST(req: NextRequest, { params }: RouteParams) {
  const authorization = await requireAdmin(req);
  if (!authorization.ok) return authorization.response;

  try {
    const { id } = await params;
    return NextResponse.json(await categoryController.restore(id), { status: 200 });
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json(
        { message: error.message, details: error.details },
        { status: error.status }
      );
    }
    const fallback = internalServerError();
    console.error("Error restoring category:", error);
    return NextResponse.json({ message: fallback.message }, { status: 500 });
  }
}
