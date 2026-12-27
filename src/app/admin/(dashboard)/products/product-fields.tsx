"use client";

import { useState } from "react";
import type { PricedCategory, ProductPriceSource } from "@/lib/category-pricing";
import { ImageUploadField } from "./image-upload-field";
import { PriceField } from "./price-field";

type Category = { id: number; name: string };
type Technique = { id: number; name: string };
type RecentWorkCategory = { id: number; name: string };
type AvailableMedia = { id: number; filename: string; url: string };
type OptionGroup = { id: number; name: string; selection_type: "single" | "multiple" };

export function ProductFields({
  categories,
  techniques,
  recentWorkCategories,
  defaultValues,
  selectedCategoryIds,
  availableMedia,
  optionGroups,
  selectedOptionGroupIds,
  pricedCategories = [],
  priceSource,
  isPrintify = false,
}: {
  categories: Category[];
  techniques: Technique[];
  recentWorkCategories?: RecentWorkCategory[];
  defaultValues?: {
    title: string;
    price: number | null;
    stock: number;
    description: string | null;
    year: number | null;
    technique_id: number | null;
    is_for_sale: boolean;
    show_in_recent_works: boolean;
    featured_home: boolean;
    recent_work_category_id?: number | null;
    age_restricted?: boolean;
    is_digital_book?: boolean;
    digital_file_name?: string | null;
  };
  selectedCategoryIds?: number[];
  availableMedia?: AvailableMedia[];
  optionGroups?: OptionGroup[];
  selectedOptionGroupIds?: number[];
  pricedCategories?: PricedCategory[];
  priceSource?: ProductPriceSource;
  isPrintify?: boolean;
}) {
  const [checkedCategoryIds, setCheckedCategoryIds] = useState(selectedCategoryIds ?? []);

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <fieldset className="flex flex-col gap-2 sm:col-span-2">
        <legend className="text-xs uppercase tracking-wide text-zinc-500">
          Visibilité
        </legend>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="is_for_sale"
            defaultChecked={defaultValues ? defaultValues.is_for_sale : true}
          />
          En vente (apparaît dans la Boutique, avec prix et stock)
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="show_in_recent_works"
            defaultChecked={defaultValues?.show_in_recent_works ?? false}
          />
          Afficher dans Œuvres récentes
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="featured_home"
            defaultChecked={defaultValues?.featured_home ?? false}
          />
          Mettre en avant sur l&apos;accueil
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="age_restricted"
            defaultChecked={defaultValues?.age_restricted ?? false}
          />
          Contenu +18 (s&apos;affiche flouté dans Œuvres récentes jusqu&apos;à vérification d&apos;âge)
        </label>
      </fieldset>
      <div className="flex flex-col gap-1">
        <label className="text-xs uppercase tracking-wide text-zinc-500">
          Titre
        </label>
        <input
          name="title"
          required
          defaultValue={defaultValues?.title}
          className="border border-zinc-300 px-3 py-2 text-sm focus:border-black focus:outline-none dark:border-zinc-700 dark:focus:border-zinc-100"
        />
      </div>
      <div className="flex flex-col gap-1">
        <label className="text-xs uppercase tracking-wide text-zinc-500">
          Stock
        </label>
        <input
          name="stock"
          type="number"
          min="0"
          step="1"
          defaultValue={defaultValues?.stock ?? 0}
          className="border border-zinc-300 px-3 py-2 text-sm focus:border-black focus:outline-none dark:border-zinc-700 dark:focus:border-zinc-100"
        />
      </div>
      <PriceField
        defaultPrice={defaultValues?.price ?? null}
        source={priceSource}
        pricedCategories={pricedCategories}
        checkedCategoryIds={checkedCategoryIds}
        isPrintify={isPrintify}
      />
      <div className="flex flex-col gap-1">
        <label className="text-xs uppercase tracking-wide text-zinc-500">
          Année (pour Œuvres récentes)
        </label>
        <input
          name="year"
          type="number"
          min="1900"
          max="2100"
          step="1"
          defaultValue={defaultValues?.year ?? undefined}
          className="border border-zinc-300 px-3 py-2 text-sm focus:border-black focus:outline-none dark:border-zinc-700 dark:focus:border-zinc-100"
        />
      </div>
      <div className="flex flex-col gap-1">
        <label className="text-xs uppercase tracking-wide text-zinc-500">
          Technique (pour Œuvres récentes)
        </label>
        <select
          name="technique_id"
          defaultValue={defaultValues?.technique_id ?? ""}
          className="border border-zinc-300 px-3 py-2 text-sm focus:border-black focus:outline-none dark:border-zinc-700 dark:focus:border-zinc-100"
        >
          <option value="">Aucune</option>
          {techniques.map((technique) => (
            <option key={technique.id} value={technique.id}>
              {technique.name}
            </option>
          ))}
        </select>
        {techniques.length === 0 ? (
          <p className="text-xs text-zinc-500">
            Aucune technique — crée-en une dans Techniques.
          </p>
        ) : null}
      </div>
      {recentWorkCategories && recentWorkCategories.length > 0 ? (
        <div className="flex flex-col gap-1">
          <label className="text-xs uppercase tracking-wide text-zinc-500">
            Catégorie Œuvres récentes
          </label>
          <select
            name="recent_work_category_id"
            defaultValue={defaultValues?.recent_work_category_id ?? ""}
            className="border border-zinc-300 px-3 py-2 text-sm focus:border-black focus:outline-none dark:border-zinc-700 dark:focus:border-zinc-100"
          >
            <option value="">—</option>
            {recentWorkCategories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <ImageUploadField />
      {availableMedia && availableMedia.length > 0 ? (
        <fieldset className="flex flex-col gap-1 sm:col-span-2">
          <legend className="text-xs uppercase tracking-wide text-zinc-500">
            Ou choisir depuis la Médiathèque
          </legend>
          <div className="flex flex-wrap gap-3">
            {availableMedia.map((media) => (
              <label key={media.id} className="flex flex-col items-center gap-1 text-xs">
                <input type="checkbox" name="mediaIds" value={media.id} className="self-start" />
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
      <div className="flex flex-col gap-1 sm:col-span-2">
        <label className="text-xs uppercase tracking-wide text-zinc-500">
          Description (optionnelle)
        </label>
        <textarea
          name="description"
          rows={3}
          defaultValue={defaultValues?.description ?? ""}
          className="border border-zinc-300 px-3 py-2 text-sm focus:border-black focus:outline-none dark:border-zinc-700 dark:focus:border-zinc-100"
        />
      </div>
      {optionGroups && optionGroups.length > 0 ? (
        <fieldset className="flex flex-col gap-1 sm:col-span-2">
          <legend className="text-xs uppercase tracking-wide text-zinc-500">
            Groupes d&apos;options applicables
          </legend>
          <div className="flex flex-wrap gap-3">
            {optionGroups.map((group) => (
              <label key={group.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="optionGroupIds"
                  value={group.id}
                  defaultChecked={selectedOptionGroupIds?.includes(group.id)}
                />
                {group.name}{" "}
                <span className="text-xs text-zinc-400">
                  ({group.selection_type === "single" ? "choix unique" : "choix multiples"})
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      <fieldset className="flex flex-col gap-2 sm:col-span-2">
        <legend className="text-xs uppercase tracking-wide text-zinc-500">
          Livre numérique
        </legend>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="is_digital_book"
            defaultChecked={defaultValues?.is_digital_book ?? false}
          />
          Ce produit est un livre numérique (PDF)
        </label>
        <p className="text-xs text-zinc-500">
          Le fichier n&apos;est jamais accessible par une URL publique. Une fois la commande créée,
          il reste verrouillé pour le client jusqu&apos;à ce que tu coches « Paiement vérifié » sur
          la commande.
        </p>
        {defaultValues?.digital_file_name ? (
          <p className="text-xs text-zinc-600 dark:text-zinc-400">
            Fichier actuel : {defaultValues.digital_file_name}
          </p>
        ) : null}
        <input type="file" name="digital_file" accept="application/pdf" className="text-sm" />
      </fieldset>
      <fieldset className="flex flex-col gap-1 sm:col-span-2">
        <legend className="text-xs uppercase tracking-wide text-zinc-500">
          Catégories
        </legend>
        {categories.length === 0 ? (
          <p className="text-sm text-zinc-500">
            Aucune catégorie — crée-en une dans Catégories.
          </p>
        ) : (
          <div className="flex flex-wrap gap-3">
            {categories.map((category) => (
              <label
                key={category.id}
                className="flex items-center gap-2 text-sm"
              >
                <input
                  type="checkbox"
                  name="categoryIds"
                  value={category.id}
                  checked={checkedCategoryIds.includes(category.id)}
                  onChange={(event) => {
                    const { checked } = event.target;
                    setCheckedCategoryIds((current) =>
                      checked
                        ? [...current, category.id]
                        : current.filter((id) => id !== category.id),
                    );
                  }}
                />
                {category.name}
              </label>
            ))}
          </div>
        )}
      </fieldset>
    </div>
  );
}
