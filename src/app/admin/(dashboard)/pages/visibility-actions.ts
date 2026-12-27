"use server";

import { revalidatePath, updateTag } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { NATIVE_PAGES } from "@/lib/page-paths";
import { isMissingTable, PAGE_VISIBILITY_TAG } from "@/lib/page-visibility";
import { SKETCHBOOK_TAG } from "@/lib/sketchbook-shared";

export type VisibilityResult = { error: string | null };

export async function setPageVisibility(path: string, visible: boolean): Promise<VisibilityResult> {
  if (typeof path !== "string" || typeof visible !== "boolean") {
    return { error: "Demande invalide." };
  }
  if (path === "/") return { error: "La page d'accueil ne peut pas être masquée." };

  const supabase = await createClient();

  const sketchbookSlug = path.startsWith("/sketchbook/") ? path.slice("/sketchbook/".length) : null;
  if (sketchbookSlug !== null) {
    const { data: book } = await supabase
      .from("sketchbooks")
      .select("id")
      .eq("slug", sketchbookSlug)
      .maybeSingle();
    if (!book) return { error: "Ce carnet n'existe plus." };
  } else if (!NATIVE_PAGES.some((page) => page.path === path)) {
    const { data: page } = await supabase
      .from("pages")
      .select("id")
      .eq("slug", path.slice(1))
      .maybeSingle();
    if (!page) return { error: "Cette page n'existe plus." };
  }

  const { data: changed, error, status } = visible
    ? await supabase.from("hidden_pages").delete().eq("path", path).select("path")
    : await supabase.from("hidden_pages").insert({ path }).select("path");

  // 23505 : la page était déjà masquée (double clic, deux onglets ouverts).
  if (error && error.code !== "23505") {
    console.error("setPageVisibility", path, error);
    return {
      error: isMissingTable(error) || status === 404
        ? "La migration 0044 n'a pas encore été exécutée dans Supabase (SQL Editor)."
        : `Impossible de changer la visibilité : ${error.message}`,
    };
  }
  // Sans droit d'écriture, Supabase ne supprime rien et ne renvoie aucune
  // erreur : on vérifie que la page est bien redevenue visible.
  if (visible && changed?.length === 0) {
    const { data: remaining } = await supabase.from("hidden_pages").select("path").eq("path", path);
    if (remaining && remaining.length > 0) {
      return { error: "La page n'a pas pu être rendue visible. Reconnecte-toi puis réessaie." };
    }
  }

  // updateTag : expiration immédiate, le prochain visiteur lit la nouvelle
  // valeur. revalidatePath : régénère aussi les pages pré-rendues (Contact).
  updateTag(PAGE_VISIBILITY_TAG);
  if (sketchbookSlug !== null) updateTag(SKETCHBOOK_TAG);
  revalidatePath("/", "layout");
  return { error: null };
}
