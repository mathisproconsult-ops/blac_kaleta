"use client";

import { useState } from "react";
import { formatPrice } from "@/lib/currency";
import {
  resolvePriceCategory,
  type PriceMode,
  type PricedCategory,
  type ProductPriceSource,
} from "@/lib/category-pricing";

const INPUT_CLASS =
  "border border-zinc-300 px-3 py-2 text-sm focus:border-black focus:outline-none dark:border-zinc-700 dark:focus:border-zinc-100";

export function PriceField({
  defaultPrice,
  source,
  pricedCategories,
  checkedCategoryIds,
  isPrintify,
}: {
  defaultPrice: number | null;
  // Absent pour un nouveau produit.
  source?: ProductPriceSource;
  pricedCategories: PricedCategory[];
  checkedCategoryIds: number[];
  isPrintify: boolean;
}) {
  const [requestedMode, setRequestedMode] = useState<PriceMode>(source?.price_mode ?? "category");
  const [preferredId, setPreferredId] = useState<number | null>(source?.price_category_id ?? null);
  const [customPrice, setCustomPrice] = useState(defaultPrice === null ? "" : String(defaultPrice));

  const eligible = pricedCategories.filter(
    (category) => checkedCategoryIds.includes(category.id) && category.default_price !== null,
  );
  const category = isPrintify
    ? null
    : resolvePriceCategory(pricedCategories, checkedCategoryIds, preferredId);
  // Sans prix de catégorie disponible, seul un prix personnalisé a un sens.
  const mode: PriceMode = category ? requestedMode : "custom";
  const effectivePrice =
    mode === "category" && category ? category.default_price : customPrice === "" ? null : Number(customPrice);

  return (
    <fieldset className="flex flex-col gap-3 border border-zinc-200 p-4 sm:col-span-2 dark:border-zinc-800">
      <legend className="px-1 text-xs uppercase tracking-wide text-zinc-500">Prix (FCFA)</legend>
      <input type="hidden" name="price_mode" value={mode} />
      <input type="hidden" name="price_category_id" value={mode === "category" && category ? category.id : ""} />

      <p className="text-sm">
        Prix effectif :{" "}
        <strong>
          {effectivePrice === null || Number.isNaN(effectivePrice) ? "aucun" : formatPrice(effectivePrice)}
        </strong>{" "}
        <span className="text-zinc-500">
          {isPrintify
            ? "(Printify)"
            : mode === "category" && category
              ? `(prix de la catégorie « ${category.name} »)`
              : "(prix personnalisé)"}
        </span>
      </p>

      {isPrintify ? (
        <p className="text-xs text-zinc-500">
          Le prix vient de Printify et il est remplacé à chaque synchronisation. Le prix de la
          catégorie ne s&apos;applique pas à ce produit.
        </p>
      ) : (
        <div className="flex flex-col gap-2 text-sm">
          <label className={`flex items-center gap-2 ${category ? "" : "text-zinc-400"}`}>
            <input
              type="radio"
              name="price_mode_choice"
              checked={mode === "category"}
              disabled={!category}
              onChange={() => setRequestedMode("category")}
            />
            Prix de la catégorie
            {category ? ` (${formatPrice(category.default_price ?? 0)})` : ""}
          </label>
          {!category ? (
            <p className="text-xs text-zinc-500">
              Pour l&apos;utiliser, coche plus bas une catégorie qui a un prix par défaut (à définir
              dans Vente → Catégories).
            </p>
          ) : null}
          {mode === "category" && eligible.length > 1 ? (
            <label className="ml-6 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
              Catégorie qui donne le prix
              <select
                value={category?.id ?? ""}
                onChange={(event) => setPreferredId(Number(event.target.value))}
                className={INPUT_CLASS}
              >
                {eligible.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name} ({formatPrice(option.default_price ?? 0)})
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="price_mode_choice"
              checked={mode === "custom"}
              onChange={() => {
                // Part du prix actuel plutôt que d'un champ vide.
                if (customPrice === "" && category) setCustomPrice(String(category.default_price));
                setRequestedMode("custom");
              }}
            />
            Prix personnalisé
          </label>
        </div>
      )}

      {mode === "custom" ? (
        <div className="flex flex-wrap items-center gap-3">
          <input
            name="price"
            type="number"
            min="0"
            step="0.01"
            aria-label="Prix personnalisé (FCFA)"
            value={customPrice}
            onChange={(event) => setCustomPrice(event.target.value)}
            className={INPUT_CLASS}
          />
          {category ? (
            <button
              type="button"
              onClick={() => setRequestedMode("category")}
              className="text-sm text-zinc-600 underline hover:text-black dark:text-zinc-400 dark:hover:text-zinc-100"
            >
              Revenir au prix de la catégorie ({formatPrice(category.default_price ?? 0)})
            </button>
          ) : null}
        </div>
      ) : (
        <input type="hidden" name="price" value={category?.default_price ?? ""} />
      )}
    </fieldset>
  );
}
