import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { SubmitButton } from "@/components/submit-button";
import { getCategoryPrices } from "@/lib/category-pricing";
import { Disclosure } from "@/components/disclosure";
import { CategoryPriceForm } from "./category-price-form";
import {
  createCategory,
  deleteCategory,
  moveCategory,
  renameCategory,
  toggleCategoryVisibility,
  updateCategoryCover,
} from "./actions";

export const metadata: Metadata = {
  title: "Catégories — Admin Blac_Kaleta",
};

export default async function CategoriesPage() {
  const supabase = await createClient();
  const [{ data: categories, error }, { data: media }] = await Promise.all([
    supabase
      .from("categories")
      .select("id, name, position, cover_image_url")
      .order("position", { ascending: true }),
    supabase
      .from("media")
      .select("id, filename, url")
      .is("deleted_at", null)
      .in("kind", ["image", "gif"])
      .order("created_at", { ascending: false }),
  ]);

  const list = categories ?? [];
  const mediaList = media ?? [];

  // Requête séparée et best-effort : la colonne peut ne pas encore exister
  // si la migration 0041 n'a pas été appliquée — dans ce cas, toutes les
  // catégories sont simplement traitées comme visibles.
  const { data: visibilityRows } = await supabase.from("categories").select("id, is_visible");
  const visibleById = new Map(
    ((visibilityRows ?? []) as { id: number; is_visible?: boolean }[]).map((row) => [
      row.id,
      row.is_visible ?? true,
    ]),
  );

  // Best-effort (migration 0045), comme ci-dessus.
  const [pricedCategories, { data: inheritingRows }] = await Promise.all([
    getCategoryPrices(supabase),
    supabase.from("products").select("price_category_id").eq("price_mode", "category"),
  ]);
  const priceById = new Map(
    pricedCategories.map((category) => [category.id, category.default_price]),
  );
  const inheritingById = new Map<number, number>();
  for (const row of (inheritingRows ?? []) as { price_category_id: number }[]) {
    inheritingById.set(row.price_category_id, (inheritingById.get(row.price_category_id) ?? 0) + 1);
  }

  return (
    <div>
      <h1 className="text-2xl font-semibold uppercase tracking-wide">
        Catégories
      </h1>
      <p className="mt-2 max-w-2xl text-sm text-zinc-600 dark:text-zinc-400">
        Le prix par défaut est facultatif. Il s&apos;applique aux produits réglés sur « prix de la
        catégorie », jamais aux produits à prix personnalisé.
      </p>

      {error ? (
        <p className="mt-4 text-sm text-red-600 dark:text-red-400">
          Erreur de chargement : {error.message}
        </p>
      ) : null}

      <form action={createCategory} className="mt-6 flex gap-2">
        <input
          name="name"
          placeholder="Nom de la catégorie"
          required
          className="flex-1 max-w-sm border border-zinc-300 px-3 py-2 text-sm focus:border-black focus:outline-none dark:border-zinc-700 dark:focus:border-zinc-100"
        />
        <SubmitButton
          pendingText="Ajout…"
          className="bg-black px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
        >
          + Ajouter
        </SubmitButton>
      </form>

      {list.length === 0 ? (
        <p className="mt-8 text-sm text-zinc-500">Aucune catégorie pour l&apos;instant.</p>
      ) : (
        <ul className="mt-8 divide-y divide-zinc-100 border-t border-zinc-100 dark:border-zinc-800">
          {list.map((category, index) => (
            <li key={category.id} className="py-3">
              <div className="flex flex-wrap items-center gap-3">
                {category.cover_image_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={category.cover_image_url}
                    alt={category.name}
                    className="h-10 w-10 flex-none object-cover"
                  />
                ) : (
                  <div className="h-10 w-10 flex-none bg-zinc-100 dark:bg-zinc-800" />
                )}
                <form
                  action={renameCategory.bind(null, category.id)}
                  className="flex flex-1 flex-wrap items-center gap-3"
                >
                  <div className="flex flex-col">
                    <SubmitButton
                      formAction={moveCategory.bind(null, category.id, "up")}
                      disabled={index === 0}
                      aria-label="Monter"
                      className="text-xs text-zinc-500 hover:text-black disabled:opacity-20 dark:hover:text-zinc-100"
                    >
                      ▲
                    </SubmitButton>
                    <SubmitButton
                      formAction={moveCategory.bind(null, category.id, "down")}
                      disabled={index === list.length - 1}
                      aria-label="Descendre"
                      className="text-xs text-zinc-500 hover:text-black disabled:opacity-20 dark:hover:text-zinc-100"
                    >
                      ▼
                    </SubmitButton>
                  </div>
                  <div className="flex flex-1 items-center gap-2">
                    <input
                      name="name"
                      defaultValue={category.name}
                      className="flex-1 max-w-sm border border-transparent px-2 py-1 text-sm hover:border-zinc-300 focus:border-black focus:outline-none dark:hover:border-zinc-600 dark:focus:border-zinc-100"
                    />
                    {!visibleById.get(category.id) ? (
                      <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                        Masquée
                      </span>
                    ) : null}
                  </div>
                  <SubmitButton
                    pendingText="Enregistrement…"
                    className="text-sm text-zinc-600 hover:underline dark:text-zinc-400"
                  >
                    Enregistrer
                  </SubmitButton>
                  <SubmitButton
                    formAction={deleteCategory.bind(null, category.id)}
                    pendingText="Suppression…"
                    className="text-sm text-red-600 hover:underline dark:text-red-400"
                  >
                    Supprimer
                  </SubmitButton>
                </form>
                <form action={toggleCategoryVisibility.bind(null, category.id, visibleById.get(category.id) ?? true)}>
                  <SubmitButton
                    pendingText="…"
                    className="text-sm text-zinc-600 hover:underline dark:text-zinc-400"
                  >
                    {visibleById.get(category.id) ? "Masquer" : "Afficher"}
                  </SubmitButton>
                </form>
              </div>

              <CategoryPriceForm
                categoryId={category.id}
                categoryName={category.name}
                defaultPrice={priceById.get(category.id) ?? null}
                inheritingCount={inheritingById.get(category.id) ?? 0}
              />

              <Disclosure label="Image de couverture" closeLabel="Fermer" className="mt-2">
                <form
                  action={updateCategoryCover.bind(null, category.id)}
                  className="flex flex-col gap-3 border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
                >
                  {category.cover_image_url ? (
                    <label className="flex items-center gap-2 text-sm text-red-600 dark:text-red-400">
                      <input type="checkbox" name="remove_cover" />
                      Retirer l&apos;image de couverture actuelle
                    </label>
                  ) : null}
                  <div className="flex flex-col gap-1">
                    <label className="text-xs uppercase tracking-wide text-zinc-500">
                      Nouvelle image
                    </label>
                    <input
                      type="file"
                      name="cover_file"
                      accept="image/*"
                      className="text-sm"
                    />
                  </div>
                  {mediaList.length > 0 ? (
                    <fieldset className="flex flex-col gap-1">
                      <legend className="text-xs uppercase tracking-wide text-zinc-500">
                        Ou choisir depuis la Médiathèque
                      </legend>
                      <div className="flex flex-wrap gap-3">
                        {mediaList.map((media) => (
                          <label
                            key={media.id}
                            className="flex flex-col items-center gap-1 text-xs"
                          >
                            <input type="radio" name="mediaId" value={media.id} />
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={media.url}
                              alt={media.filename}
                              className="h-16 w-16 object-cover"
                            />
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  ) : null}
                  <SubmitButton
                    pendingText="Enregistrement…"
                    className="self-start bg-black px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
                  >
                    Enregistrer
                  </SubmitButton>
                </form>
              </Disclosure>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
