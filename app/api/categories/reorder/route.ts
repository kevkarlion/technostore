import { NextRequest, NextResponse } from "next/server";
import {
  categoryController,
  parseJsonBody,
} from "@/api/controllers/category.controller";
import { HttpError, internalServerError } from "@/api/errors/http-error";
import { requireAdmin } from "@/lib/auth/admin-authorization";

export async function POST(req: NextRequest) {
  const authorization = await requireAdmin(req);
  if (!authorization.ok) return authorization.response;

  try {
    const body = await parseJsonBody(req);
    return NextResponse.json(await categoryController.reorder(body), { status: 200 });
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json(
        { message: error.message, details: error.details },
        { status: error.status }
      );
    }
    const fallback = internalServerError();
    console.error("Error reordering categories:", error);
    return NextResponse.json({ message: fallback.message }, { status: 500 });
  }
}
