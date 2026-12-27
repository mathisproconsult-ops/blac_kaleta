import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getCategoryPrices } from "@/lib/category-pricing";
import { SubmitButton } from "@/components/submit-button";
import { ProductFields } from "../product-fields";
import { createProduct } from "../actions";

export const metadata: Metadata = {
  title: "Ajouter un produit — Admin Blac_Kaleta",
};

export const maxDuration = 60;

export default async function NewProductPage() {
  const supabase = await createClient();
  const [
    { data: categories },
    { data: techniques },
    { data: unclaimedMedia },
    { data: optionGroups },
    { data: recentWorkCategories },
    pricedCategories,
  ] = await Promise.all([
    supabase.from("categories").select("id, name").order("position", { ascending: true }),
    supabase.from("techniques").select("id, name").order("position", { ascending: true }),
    supabase
      .from("media")
      .select("id, filename, url")
      .is("product_id", null)
      .is("deleted_at", null)
      .in("kind", ["image", "gif"])
      .order("created_at", { ascending: false }),
    supabase
      .from("option_groups")
      .select("id, name, selection_type")
      .order("position", { ascending: true }),
    // Best-effort : la table peut ne pas encore exister (migration 0031).
    supabase.from("recent_work_categories").select("id, name").order("position", { ascending: true }),
    getCategoryPrices(supabase),
  ]);

  return (
    <div>
      <Link href="/admin/products" className="text-sm text-zinc-500 hover:underline">
        ← Produits
      </Link>
      <h1 className="mt-2 text-2xl font-semibold uppercase tracking-wide">
        Ajouter un produit
      </h1>

      <form
        action={createProduct}
        className="mt-6 flex flex-col gap-4 border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900"
      >
        <ProductFields
          categories={categories ?? []}
          techniques={techniques ?? []}
          recentWorkCategories={recentWorkCategories ?? []}
          availableMedia={unclaimedMedia ?? []}
          optionGroups={optionGroups ?? []}
          pricedCategories={pricedCategories}
        />
        <SubmitButton
          pendingText="Ajout…"
          className="self-start bg-black px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
        >
          Ajouter le produit
        </SubmitButton>
      </form>
    </div>
  );
}
