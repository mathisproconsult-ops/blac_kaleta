"use client";

import { useEffect, useRef, useState } from "react";
import { useCart } from "@/lib/cart-context";
import { quoteCart } from "./quote-action";

// Le panier vit dans le navigateur, avec le prix du jour de l'ajout. À
// l'ouverture du panier ou de la commande, on relit une fois les prix
// actuels : le total affiché est celui qui sera réellement enregistré.
export function useCurrentPrices(): { priceChanged: boolean; problems: string[] } {
  const { items, applyQuotes, hydrated } = useCart();
  const requestedRef = useRef(false);
  const [priceChanged, setPriceChanged] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);

  useEffect(() => {
    if (!hydrated || requestedRef.current || items.length === 0) return;
    requestedRef.current = true;
    const shown = items;
    quoteCart(
      shown.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
        optionChoiceIds: item.selectedOptions.map((option) => option.choiceId),
      })),
    )
      .then((quotes) => {
        if (!quotes) return;
        setPriceChanged(
          quotes.some(
            (quote, index) => quote.unitPrice !== null && quote.unitPrice !== shown[index]?.price,
          ),
        );
        setProblems(
          Array.from(
            new Set(quotes.map((quote) => quote.problem).filter((text): text is string => !!text)),
          ),
        );
        applyQuotes(quotes);
      })
      .catch(() => {
        // Hors ligne : les prix seront revérifiés à la confirmation.
      });
  }, [hydrated, items, applyQuotes]);

  return { priceChanged, problems };
}
