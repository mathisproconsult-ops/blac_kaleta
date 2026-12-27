"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

const MISSING_MIGRATION =
  "La migration 0045 n'a pas encore été exécutée dans Supabase (SQL Editor).";
// Plafond de la colonne numeric(10, 2).
const MAX_PRICE = 99_999_999.99;

// Colonne inconnue (Postgres / PostgREST).
function isMissingColumn(error: { code?: string }): boolean {
  return error.code === "42703" || error.code === "PGRST204";
}

export async function countInheritingProducts(
  categoryId: number,
): Promise<{ count: number; error: string | null }> {
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("products")
    .select("id", { count: "exact" })
    .eq("price_mode", "category")
    .eq("price_category_id", categoryId)
    .limit(1);
  if (error) {
    console.error("countInheritingProducts", error);
    return {
      count: 0,
      error: isMissingColumn(error) ? MISSING_MIGRATION : `Erreur : ${error.message}`,
    };
  }
  return { count: count ?? 0, error: null };
}

// La mise à jour des produits qui héritent est faite par la base elle-même,
// dans la même opération (déclencheur categories_propagate_price, migration
// 0045) : soit tout change, soit rien.
export async function updateCategoryPrice(
  categoryId: number,
  price: number | null,
): Promise<{ error: string | null }> {
  if (price !== null && (typeof price !== "number" || !(price >= 0 && price <= MAX_PRICE))) {
    return { error: "Prix invalide." };
  }
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("categories")
    .update({ default_price: price })
    .eq("id", categoryId)
    .select("id");
  if (error) {
    console.error("updateCategoryPrice", error);
    return { error: isMissingColumn(error) ? MISSING_MIGRATION : `Erreur : ${error.message}` };
  }
  if (data.length === 0) {
    return { error: "Prix non enregistré : catégorie introuvable ou session expirée." };
  }

  revalidatePath("/admin/categories");
  revalidatePath("/admin/products");
  revalidatePath("/boutique", "layout");
  return { error: null };
}
