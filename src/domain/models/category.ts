export type CategorySource = "supplier" | "manual";

export interface Category {
  id: string;
  name: string;
  slug: string;
  description?: string;
  /** Parent ObjectId serialized as a string. Legacy documents may contain a parent slug. */
  parentId?: string | null;
  /** Materialized path containing the category and its ancestors. */
  path: string;
  /** Root categories have depth 1. */
  depth: number;
  /** Inherited from the root catalog. */
  source: CategorySource;
  /** Order among siblings. */
  position: number;
  isVisible: boolean;
  deletedAt?: Date | null;
  productCount?: number;
  supplierId?: string;
  supplierCategoryId?: number;
  defaultProfitMargin?: number;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface CategoryTreeNode extends Category {
  children: CategoryTreeNode[];
}

/** Builds a multilevel category tree from ObjectId parents or legacy parent slugs. */
export function buildCategoryTree(categories: Category[]): CategoryTreeNode[] {
  const categoryMap = new Map<string, CategoryTreeNode>();
  const slugMap = new Map<string, CategoryTreeNode>();

  categories.forEach((cat) => {
    const node: CategoryTreeNode = { ...cat, children: [] };
    categoryMap.set(cat.id, node);
    slugMap.set(cat.slug, node);
  });

  const roots: CategoryTreeNode[] = [];

  categories.forEach((cat) => {
    const node = categoryMap.get(cat.id)!;
    const parent = cat.parentId
      ? categoryMap.get(cat.parentId) ?? slugMap.get(cat.parentId)
      : undefined;

    if (parent && parent !== node) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  });

  const sortSiblings = (nodes: CategoryTreeNode[]) => {
    nodes.sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
    nodes.forEach((node) => sortSiblings(node.children));
  };
  sortSiblings(roots);

  return roots;
}

export interface CategoryResponseDTO {
  id: string;
  name: string;
  slug: string;
  description?: string;
  parentId?: string | null;
  path: string;
  depth: number;
  source: CategorySource;
  defaultProfitMargin?: number;
  position: number;
  isVisible: boolean;
  deletedAt?: string | null;
  productCount?: number;
  children?: CategoryResponseDTO[];
  createdAt: string;
  updatedAt: string;
}
