"use client";

import { useState, useTransition } from "react";
import { formatPrice } from "@/lib/currency";
import { countInheritingProducts, updateCategoryPrice } from "./price-actions";

export function CategoryPriceForm({
  categoryId,
  categoryName,
  defaultPrice,
  inheritingCount,
}: {
  categoryId: number;
  categoryName: string;
  defaultPrice: number | null;
  inheritingCount: number;
}) {
  const [value, setValue] = useState(defaultPrice === null ? "" : String(defaultPrice));
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const nextPrice = value.trim() === "" ? null : Number(value);
    if (nextPrice === defaultPrice) {
      setMessage({ text: "Ce prix est déjà enregistré.", isError: false });
      return;
    }
    setMessage(null);
    startTransition(async () => {
      try {
        // Recompté au moment du clic : la page peut être ouverte depuis un
        // moment.
        const { count, error: countError } = await countInheritingProducts(categoryId);
        if (countError) {
          setMessage({ text: countError, isError: true });
          return;
        }
        if (count > 0) {
          const products = count > 1 ? `${count} produits héritent` : "1 produit hérite";
          const confirmed = window.confirm(
            nextPrice === null
              ? `${products} du prix de « ${categoryName} ».\n\nSi tu retires ce prix, ${count > 1 ? "ils garderont leur prix actuel et passeront" : "il gardera son prix actuel et passera"} en prix personnalisé.\n\nContinuer ?`
              : `${products} du prix de « ${categoryName} » et ${count > 1 ? "passeront" : "passera"} à ${formatPrice(nextPrice)}.\n\nLes produits à prix personnalisé et les commandes déjà passées ne changent pas.\n\nContinuer ?`,
          );
          if (!confirmed) return;
        }
        const { error } = await updateCategoryPrice(categoryId, nextPrice);
        setMessage(
          error
            ? { text: error, isError: true }
            : {
                text:
                  count > 0
                    ? `Enregistré, ${count} produit${count > 1 ? "s" : ""} mis à jour.`
                    : "Enregistré. Aucun produit n'utilisait ce prix : aucun prix n'a changé.",
                isError: false,
              },
        );
      } catch {
        setMessage({ text: "Le prix n'a pas pu être enregistré, réessaie.", isError: true });
      }
    });
  }

  return (
    <form onSubmit={submit} className="mt-2 flex flex-wrap items-center gap-3 pl-[52px]">
      <label className="flex items-center gap-2 text-xs uppercase tracking-wide text-zinc-500">
        Prix par défaut (FCFA)
        <input
          type="number"
          min="0"
          step="0.01"
          value={value}
          placeholder="Aucun"
          aria-label={`Prix par défaut de ${categoryName}`}
          onChange={(event) => setValue(event.target.value)}
          className="w-32 border border-zinc-300 px-2 py-1 text-sm focus:border-black focus:outline-none dark:border-zinc-700 dark:focus:border-zinc-100"
        />
      </label>
      <button
        type="submit"
        disabled={pending}
        className="text-sm text-zinc-600 hover:underline disabled:opacity-50 dark:text-zinc-400"
      >
        {pending ? "Enregistrement…" : "Enregistrer le prix"}
      </button>
      <span className="text-xs text-zinc-500">
        {inheritingCount === 0
          ? "Aucun produit n'utilise ce prix"
          : `${inheritingCount} produit${inheritingCount > 1 ? "s" : ""} à ce prix`}
      </span>
      {message ? (
        <p
          role="status"
          className={`w-full text-xs ${message.isError ? "text-red-600 dark:text-red-400" : "text-zinc-600 dark:text-zinc-400"}`}
        >
          {message.text}
        </p>
      ) : null}
    </form>
  );
}
