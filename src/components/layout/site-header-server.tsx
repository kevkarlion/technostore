import { categoryRepository } from "@/api/repository/category.repository";
import { SiteHeader } from "./site-header";
import type { Category } from "@/domain/models/category";

interface SiteHeaderServerProps {
  categories?: Category[];
}

// This component fetches categories on the server and passes them to the client SiteHeader
export async function SiteHeaderServer() {
  // Fetch categories on the server only.
  // La navegación del navbar sale de acá: findAll() excluye las categorías
  // borradas (soft delete) y devuelve el árbol completo de los dos catálogos
  // (Capelletti e Importados).
  const categories = await categoryRepository.findAll();
  
  return <SiteHeader categories={categories} />;
}
