import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { categoryRepository } from "@/api/repository/category.repository";
import { productRepository } from "@/api/repository/product.repository";
import { toPresentationProduct } from "@/domain/mappers/product-to-presentation";
import { getExchangeRateServer } from "@/lib/exchange-rate-server";
import { CategoryProductsClient } from "./category-products-client";

interface CategoryPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ 
    page?: string;
    priceMin?: string;
    priceMax?: string;
    brands?: string;
  }>;
}

const PRODUCTS_PER_PAGE = 20;

export async function generateStaticParams() {
  const categories = await categoryRepository.findAll();
  return categories.map((category) => ({ slug: category.slug }));
}

export async function generateMetadata({
  params,
}: CategoryPageProps): Promise<Metadata> {
  const { slug } = await params;
  const category = await categoryRepository.findBySlug(slug);
  if (!category) {
    return {
      title: "Category not found",
    };
  }

  return {
    title: category.name,
    description:
      category.description ??
      `Browse ${category.name.toLowerCase()} at TechnoStore.`,
  };
}

export default async function CategoryPage({ params, searchParams }: CategoryPageProps) {
  const { slug } = await params;
  const { page, priceMin, priceMax, brands } = await searchParams;
  const currentPage = Math.max(1, parseInt(page || "1", 10));
  
  // Parse filters
  const filters = {
    priceMin: priceMin ? parseInt(priceMin, 10) : undefined,
    priceMax: priceMax ? parseInt(priceMax, 10) : undefined,
    brands: brands ? brands.split(",").filter(Boolean) : undefined,
  };
  
  const category = await categoryRepository.findBySlug(slug);
  if (!category) return notFound();

  // Subcategorías directas del nodo: se listan arriba de los productos.
  const subcategories = await categoryRepository.findChildren(category.id);

  // El listado cubre el nodo Y su subárbol: los productos de una categoría
  // padre son los de la categoría y los de sus descendientes. El subárbol se
  // resuelve con el `path` materializado, que es catalog-scoped (no puede
  // cruzar de Capelletti a Importados).
  const [result, priceRange, availableBrands, exchangeRateData] = await Promise.all([
    productRepository.findByCategoryPath(category.path, {
      page: currentPage,
      limit: PRODUCTS_PER_PAGE,
      filters,
    }),
    productRepository.getPriceRangeByCategoryPath(category.path),
    productRepository.getBrandsByCategoryPath(category.path),
    getExchangeRateServer(),
  ]);

  const exchangeRate = exchangeRateData?.venta ?? null;

  // Convert database products to presentation format for UI components
  const products = result.items.map(p => toPresentationProduct(p, exchangeRate ?? undefined));

  return (
    <CategoryProductsClient
      category={category}
      subcategories={subcategories.map((sub) => ({
        id: sub.id,
        name: sub.name,
        slug: sub.slug,
      }))}
      products={products}
      result={result}
      currentPage={currentPage}
      baseUrl={`/categorias/${slug}`}
      categorySlug={slug}
      priceRange={priceRange}
      brands={availableBrands}
      filters={{
        priceMin: filters.priceMin || priceRange.min,
        priceMax: filters.priceMax || priceRange.max,
        brands: filters.brands || [],
      }}
    />
  );
}