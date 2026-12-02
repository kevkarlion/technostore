import { categoryRepository } from "@/api/repository/category.repository";
import { ScrollNavbar } from "./scroll-navbar";

/**
 * Loads the category tree on the server and passes it to the ScrollNavbar.
 *
 * The navbar used to render a hardcoded taxonomy; it now shows the same
 * tree as the main header, with the Capelletti and Importados roots.
 * Soft-deleted categories are already filtered out by the repository.
 */
export async function ScrollNavbarServer() {
  const categories = await categoryRepository.findAll();

  return <ScrollNavbar categories={categories} />;
}
