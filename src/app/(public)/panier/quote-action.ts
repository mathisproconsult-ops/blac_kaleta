"use server";

import { createPublicClient } from "@/lib/supabase/public";
import { parseCartLines, priceCartLines } from "@/lib/cart-pricing";

export type CartQuote = {
  productId: number;
  optionChoiceIds: number[];
  title: string;
  // null : article indisponible (voir problem).
  unitPrice: number | null;
  stock: number;
  problem: string | null;
};

// Prix et stock actuels des articles d'un panier, relus en base. null si la
// lecture échoue : le panier garde alors les prix déjà affichés, qui seront
// de toute façon revérifiés à la confirmation.
export async function quoteCart(lines: unknown): Promise<CartQuote[] | null> {
  const parsed = parseCartLines(lines);
  if (parsed.length === 0) return [];
  try {
    const priced = await priceCartLines(createPublicClient(), parsed);
    return priced.map((entry) => ({
      productId: entry.line.productId,
      optionChoiceIds: entry.line.optionChoiceIds,
      title: entry.title,
      unitPrice: entry.unitPrice,
      stock: entry.stock,
      problem: entry.problem,
    }));
  } catch (error) {
    console.error("quoteCart", error);
    return null;
  }
}
