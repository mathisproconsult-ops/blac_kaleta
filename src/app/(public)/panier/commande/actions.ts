"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { deriveStatus } from "@/app/admin/(dashboard)/products/status";
import { formatPrice } from "@/lib/currency";
import { parseCartLines, priceCartLines, type CartLine, type PricedLine } from "@/lib/cart-pricing";
import type { CartQuote } from "../quote-action";

export type CheckoutState = {
  success: boolean;
  error: string | null;
  accessToken: string | null;
  // Renseigné quand un prix affiché n'était plus à jour : le navigateur
  // corrige son panier et le visiteur confirme de nouveau.
  quotes: CartQuote[] | null;
  // Saisie renvoyée en cas d'erreur : React vide le formulaire après chaque
  // envoi, le visiteur n'a pas à tout retaper.
  values: { name: string; email: string; phone: string; address: string } | null;
};

function parseCart(formData: FormData): CartLine[] {
  const raw = formData.get("cart");
  if (typeof raw !== "string" || !raw) return [];
  try {
    return parseCartLines(JSON.parse(raw));
  } catch {
    return [];
  }
}

export async function createCartOrder(
  _prevState: CheckoutState,
  formData: FormData,
): Promise<CheckoutState> {
  const name = formData.get("name");
  const email = formData.get("email");
  const phone = formData.get("phone");
  const address = formData.get("address");
  const cartLines = parseCart(formData);

  const text = (value: FormDataEntryValue | null) => (typeof value === "string" ? value : "");
  function failure(error: string, quotes: CartQuote[] | null = null): CheckoutState {
    return {
      success: false,
      error,
      accessToken: null,
      quotes,
      values: { name: text(name), email: text(email), phone: text(phone), address: text(address) },
    };
  }

  if (typeof name !== "string" || !name.trim()) {
    return failure("Merci de renseigner ton nom.");
  }
  if (typeof email !== "string" || !email.trim()) {
    return failure("Merci de renseigner ton email.");
  }
  if (cartLines.length === 0) {
    return failure("Ton panier est vide.");
  }

  // Un visiteur n'a (volontairement) ni le droit de relire une commande ni
  // celui de modifier un stock : ces écritures passent par le client à
  // privilèges élevés, après les vérifications ci-dessous. Sans la clé
  // service_role, on garde le client de la session.
  const supabase = process.env.SUPABASE_SERVICE_ROLE_KEY
    ? createAdminClient()
    : await createClient();

  let priced: PricedLine[];
  try {
    priced = await priceCartLines(supabase, cartLines);
  } catch (error) {
    console.error("createCartOrder pricing", error);
    return failure("Impossible de vérifier les prix pour le moment, réessaie.");
  }

  const problems = Array.from(
    new Set(priced.map((entry) => entry.problem).filter((problem): problem is string => !!problem)),
  );
  if (problems.length > 0) {
    return failure(`Ton panier a besoin d'être ajusté avant de continuer : ${problems.join(" ")}`);
  }

  const changed = priced.filter(
    (entry) => entry.line.shownPrice !== null && entry.line.shownPrice !== entry.unitPrice,
  );
  if (changed.length > 0) {
    const details = changed
      .map((entry) => `« ${entry.title} » est maintenant à ${formatPrice(entry.unitPrice ?? 0)}.`)
      .join(" ");
    return failure(
      `Un prix a changé pendant ta commande : ${details} Vérifie le total puis confirme de nouveau.`,
      priced.map((entry) => ({
        productId: entry.line.productId,
        optionChoiceIds: entry.line.optionChoiceIds,
        title: entry.title,
        unitPrice: entry.unitPrice,
        stock: entry.stock,
        problem: entry.problem,
      })),
    );
  }

  const { data: order, error: orderError } = await supabase
    .from("orders")
    .insert({
      customer_name: name.trim(),
      customer_email: email.trim(),
      customer_phone: typeof phone === "string" && phone.trim() ? phone.trim() : null,
      shipping_address: typeof address === "string" && address.trim() ? address.trim() : null,
    })
    .select("id")
    .single();

  if (orderError || !order) {
    console.error("createCartOrder order", orderError);
    return failure("Impossible d'enregistrer la commande, réessaie.");
  }

  // Le prix est recopié sur la commande : une modification ultérieure du
  // produit ou de sa catégorie ne la touche plus.
  const { error: itemsError } = await supabase.from("order_items").insert(
    priced.map((entry) => ({
      order_id: order.id,
      product_id: entry.line.productId,
      product_title: entry.title,
      unit_price: entry.unitPrice,
      quantity: entry.line.quantity,
      selected_options: entry.options.length > 0 ? entry.options : null,
    })),
  );
  if (itemsError) {
    console.error("createCartOrder items", itemsError);
    // Ne laisse pas une commande vide dans le dashboard.
    await supabase.from("orders").delete().eq("id", order.id);
    return failure("Impossible d'enregistrer la commande, réessaie.");
  }

  const quantityByProduct = new Map<number, { quantity: number; stock: number }>();
  for (const entry of priced) {
    const current = quantityByProduct.get(entry.line.productId);
    quantityByProduct.set(entry.line.productId, {
      quantity: (current?.quantity ?? 0) + entry.line.quantity,
      stock: entry.stock,
    });
  }
  for (const [productId, { quantity, stock }] of quantityByProduct) {
    // Dernier exemplaire d'une pièce unique vendu : marqué "Réservé" plutôt
    // que "Épuisé", pour distinguer au dashboard une pièce à confirmer
    // "Vendu" après livraison d'un simple réapprovisionnement à venir.
    // Sinon, toujours dérivé du nouveau stock (jamais laissé tel quel), pour
    // que stock et statut ne puissent plus diverger (voir deriveStatus).
    const newStock = stock - quantity;
    const status =
      stock === 1 && newStock <= 0 ? "reserved" : deriveStatus("available", newStock);
    const { error } = await supabase
      .from("products")
      .update({ stock: newStock, status })
      .eq("id", productId);
    if (error) console.error("createCartOrder stock", productId, error);
    revalidatePath(`/boutique/${productId}`);
  }

  revalidatePath("/admin/orders");
  revalidatePath("/admin");
  revalidatePath("/boutique");
  revalidatePath("/oeuvres-recentes");
  revalidatePath("/", "layout");

  // Requête séparée et best-effort : la colonne peut ne pas encore exister
  // si la migration 0036 n'a pas été appliquée — dans ce cas, la commande
  // est quand même confirmée, simplement sans lien de suivi affiché.
  const { data: tokenRow } = await supabase
    .from("orders")
    .select("access_token")
    .eq("id", order.id)
    .maybeSingle();

  return {
    success: true,
    error: null,
    accessToken: (tokenRow as { access_token: string | null } | null)?.access_token ?? null,
    quotes: null,
    values: null,
  };
}
