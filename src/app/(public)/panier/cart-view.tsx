"use client";

import Link from "next/link";
import { useCart } from "@/lib/cart-context";
import { formatPrice } from "@/lib/currency";
import { PriceNotice } from "./price-notice";
import { useCurrentPrices } from "./use-current-prices";

export function CartView() {
  const { items, removeItem, setQuantity, subtotal, shopHidden } = useCart();
  const { priceChanged, problems } = useCurrentPrices();

  if (items.length === 0) {
    return (
      <p className="mt-8 text-sm text-zinc-500">
        Votre panier est vide.{" "}
        {shopHidden ? null : (
          <Link href="/boutique" className="underline">
            Voir la boutique
          </Link>
        )}
      </p>
    );
  }

  return (
    <>
      <PriceNotice priceChanged={priceChanged} problems={problems} />
      <ul className="mt-8 divide-y divide-zinc-100 border-t border-zinc-100 dark:border-zinc-800">
        {items.map((item, index) => (
          <li
            key={`${item.productId}-${index}`}
            className="flex flex-wrap items-center gap-4 py-4"
          >
            {item.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={item.image}
                alt={item.title}
                loading="lazy"
                className="h-16 w-16 flex-none object-cover"
              />
            ) : (
              <div className="h-16 w-16 flex-none bg-zinc-100 dark:bg-zinc-800" />
            )}
            <div className="min-w-[140px] flex-1">
              {shopHidden ? (
                <span className="text-sm font-medium">{item.title}</span>
              ) : (
                <Link
                  href={`/boutique/${item.productId}`}
                  className="text-sm font-medium hover:underline"
                >
                  {item.title}
                </Link>
              )}
              {item.selectedOptions.length > 0 ? (
                <p className="text-xs text-zinc-500">
                  {item.selectedOptions.map((option) => option.label).join(", ")}
                </p>
              ) : null}
              <p className="text-xs text-zinc-500">
                {item.price !== null ? (
                  <span data-no-translate>{formatPrice(item.price)}</span>
                ) : (
                  "Sur demande"
                )}{" "}
                / unité
              </p>
            </div>
            {item.stock > 1 ? (
              <input
                type="number"
                min={1}
                max={item.stock}
                value={item.quantity}
                onChange={(event) =>
                  setQuantity(item.productId, Number(event.target.value) || 1, item.selectedOptions)
                }
                className="w-16 border border-zinc-300 px-2 py-1 text-sm focus:border-black focus:outline-none dark:border-zinc-700 dark:focus:border-zinc-100"
              />
            ) : (
              <p className="text-sm text-zinc-600 dark:text-zinc-400">Qté : 1</p>
            )}
            <p className="w-24 text-right text-sm font-medium" data-no-translate>
              {item.price !== null
                ? formatPrice(item.price * item.quantity)
                : "—"}
            </p>
            <button
              type="button"
              onClick={() => removeItem(item.productId, item.selectedOptions)}
              className="text-sm text-red-600 hover:underline dark:text-red-400"
            >
              Retirer
            </button>
          </li>
        ))}
      </ul>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-zinc-200 pt-6 dark:border-zinc-800">
        <p className="text-lg font-semibold">
          Total : <span data-no-translate>{formatPrice(subtotal)}</span>
        </p>
        <Link
          href="/panier/commande"
          className="bg-black px-6 py-3 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
        >
          Passer la commande
        </Link>
      </div>
    </>
  );
}
