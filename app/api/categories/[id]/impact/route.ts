import { NextRequest, NextResponse } from "next/server";
import { categoryController } from "@/api/controllers/category.controller";
import { HttpError, internalServerError } from "@/api/errors/http-error";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function GET(_req: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params;
    return NextResponse.json(await categoryController.impact(id), { status: 200 });
  } catch (error) {
    if (error instanceof HttpError) {
      return NextResponse.json(
        { message: error.message, details: error.details },
        { status: error.status }
      );
    }
    const fallback = internalServerError();
    console.error("Error calculating category impact:", error);
    return NextResponse.json({ message: fallback.message }, { status: 500 });
  }
}
