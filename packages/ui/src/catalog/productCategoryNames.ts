import type { ProductCardData } from "./ProductCard.tsx";

export function productCategoryNames(product: ProductCardData): string[] {
  return [...new Set([...(product.categoryNames || []), ...(product.category ? [product.category] : [])])];
}

export function matchesProductCategory(product: ProductCardData, category: string): boolean {
  return !category || productCategoryNames(product).includes(category);
}
