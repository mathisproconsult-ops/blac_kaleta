import type { SupabaseClient } from "@supabase/supabase-js";

export type PriceMode = "custom" | "category";

export type PricedCategory = { id: number; name: string; default_price: number | null };

export type ProductPriceSource = { price_mode: PriceMode; price_category_id: number | null };

// Règle quand un produit a plusieurs catégories : la première cochée, dans
// l'ordre de la page Catégories, qui a un prix par défaut. L'admin peut en
// désigner une autre ; ce choix est respecté tant qu'elle reste cochée.
export function resolvePriceCategory<T extends PricedCategory>(
  orderedCategories: T[],
  checkedIds: number[],
  preferredId: number | null,
): T | null {
  const eligible = orderedCategories.filter(
    (category) => checkedIds.includes(category.id) && category.default_price !== null,
  );
  return eligible.find((category) => category.id === preferredId) ?? eligible[0] ?? null;
}

// Requêtes séparées et best-effort : les colonnes peuvent ne pas encore
// exister (migration 0045) — sans elles, tout reste "personnalisé".
export async function getCategoryPrices(supabase: SupabaseClient): Promise<PricedCategory[]> {
  const { data } = await supabase
    .from("categories")
    .select("id, name, default_price")
    .order("position", { ascending: true });
  return (data ?? []) as PricedCategory[];
}

export async function getProductPriceSources(
  supabase: SupabaseClient,
  productIds: number[],
): Promise<Map<number, ProductPriceSource>> {
  if (productIds.length === 0) return new Map();
  const { data } = await supabase
    .from("products")
    .select("id, price_mode, price_category_id")
    .in("id", productIds);
  return new Map(
    ((data ?? []) as ({ id: number } & ProductPriceSource)[]).map(({ id, ...source }) => [
      id,
      source,
    ]),
  );
}
