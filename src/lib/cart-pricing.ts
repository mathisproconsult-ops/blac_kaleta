import type { SupabaseClient } from "@supabase/supabase-js";

// Calcul du prix d'un panier, côté serveur uniquement : le navigateur
// n'envoie que des identifiants et des quantités. Partagé entre le panier
// (affichage à jour) et la confirmation de commande (prix enregistré), pour
// que les deux donnent toujours le même résultat.
//
// products.price est déjà le prix effectif : prix personnalisé, ou prix de la
// catégorie tenu à jour en base (migration 0045).

export type CartLine = {
  productId: number;
  quantity: number;
  optionChoiceIds: number[];
  // Prix unitaire affiché au visiteur, uniquement pour détecter un écart.
  shownPrice: number | null;
};

export type PricedLine = {
  line: CartLine;
  title: string;
  stock: number;
  unitPrice: number | null;
  options: { label: string; priceDelta: number }[];
  problem: string | null;
};

const MAX_LINES = 100;

export function parseCartLines(value: unknown): CartLine[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, MAX_LINES)
    .map((item) => ({
      productId: Number(item?.productId),
      quantity: Number(item?.quantity),
      optionChoiceIds: Array.isArray(item?.optionChoiceIds)
        ? Array.from(
            new Set<number>(
              item.optionChoiceIds.map(Number).filter((id: number) => Number.isInteger(id)),
            ),
          )
        : [],
      shownPrice: typeof item?.shownPrice === "number" ? item.shownPrice : null,
    }))
    .filter(
      (item) =>
        Number.isInteger(item.productId) && Number.isInteger(item.quantity) && item.quantity > 0,
    );
}

type OptionChoiceRow = {
  id: number;
  label: string;
  price_delta: number;
  group_id: number;
  option_groups:
    | { name: string; selection_type: string }[]
    | { name: string; selection_type: string }
    | null;
};

export async function priceCartLines(
  supabase: SupabaseClient,
  lines: CartLine[],
): Promise<PricedLine[]> {
  const productIds = Array.from(new Set(lines.map((line) => line.productId)));
  const choiceIds = Array.from(new Set(lines.flatMap((line) => line.optionChoiceIds)));

  const [productsResult, choicesResult, groupsResult] = await Promise.all([
    supabase
      .from("products")
      .select("id, title, price, stock, is_for_sale, is_visible, deleted_at")
      .in("id", productIds),
    choiceIds.length > 0
      ? supabase
          .from("option_choices")
          .select("id, label, price_delta, group_id, option_groups(name, selection_type)")
          .in("id", choiceIds)
      : Promise.resolve({ data: [], error: null }),
    choiceIds.length > 0
      ? supabase
          .from("product_option_groups")
          .select("product_id, group_id")
          .in("product_id", productIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const error = productsResult.error ?? choicesResult.error ?? groupsResult.error;
  if (error) throw new Error(error.message);

  const productsById = new Map((productsResult.data ?? []).map((product) => [product.id, product]));
  const choicesById = new Map(
    ((choicesResult.data ?? []) as unknown as OptionChoiceRow[]).map((choice) => [
      choice.id,
      choice,
    ]),
  );
  const productGroups = new Set(
    (groupsResult.data ?? []).map((row) => `${row.product_id}:${row.group_id}`),
  );

  // Un même produit peut occuper plusieurs lignes (options différentes) :
  // c'est leur total qui doit tenir dans le stock.
  const requested = new Map<number, number>();
  for (const line of lines) {
    requested.set(line.productId, (requested.get(line.productId) ?? 0) + line.quantity);
  }

  return lines.map((line) => {
    const product = productsById.get(line.productId);
    const title: string = product?.title ?? "un article";
    const unavailable = (problem: string): PricedLine => ({
      line,
      title,
      stock: product?.stock ?? 0,
      unitPrice: null,
      options: [],
      problem,
    });

    if (!product || !product.is_for_sale || !product.is_visible || product.deleted_at) {
      return unavailable(`« ${title} » n'est plus disponible à la vente.`);
    }
    if (product.price === null) {
      return unavailable(`« ${title} » n'a pas de prix, contacte-nous directement.`);
    }

    // Chaque option doit exister, appartenir à un groupe proposé pour CE
    // produit, et n'être choisie qu'une fois dans un groupe à choix unique :
    // sinon le prix envoyé par un navigateur modifié pourrait être faussé.
    const options: { label: string; priceDelta: number }[] = [];
    const singleGroupsSeen = new Set<number>();
    for (const choiceId of line.optionChoiceIds) {
      const choice = choicesById.get(choiceId);
      const group = Array.isArray(choice?.option_groups)
        ? choice.option_groups[0]
        : choice?.option_groups;
      const valid =
        choice !== undefined &&
        productGroups.has(`${product.id}:${choice.group_id}`) &&
        !singleGroupsSeen.has(choice.group_id);
      if (!valid) {
        return unavailable(
          `Une option choisie pour « ${title} » n'est plus proposée : retire l'article puis ajoute-le de nouveau.`,
        );
      }
      if (group?.selection_type === "single") singleGroupsSeen.add(choice.group_id);
      options.push({
        label: group?.name ? `${group.name} : ${choice.label}` : choice.label,
        priceDelta: Number(choice.price_delta),
      });
    }

    const unitPrice = options.reduce((sum, option) => sum + option.priceDelta, Number(product.price));
    const total = requested.get(product.id) ?? line.quantity;
    return {
      line,
      title,
      stock: product.stock,
      unitPrice,
      options,
      problem:
        total > product.stock
          ? `Il ne reste que ${product.stock} exemplaire${product.stock > 1 ? "s" : ""} de « ${title} » (tu en as demandé ${total}).`
          : null,
    };
  });
}
