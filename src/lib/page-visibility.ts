import { cache } from "react";
import { unstable_cache } from "next/cache";
import { notFound } from "next/navigation";
import { createPublicClient } from "@/lib/supabase/public";
import { isHrefHidden } from "@/lib/page-paths";

export const PAGE_VISIBILITY_TAG = "page-visibility";

// PostgREST / Postgres : "cette table n'existe pas" (migration 0044 pas
// encore appliquée).
export function isMissingTable(error: { code?: string } | null): boolean {
  return error?.code === "PGRST205" || error?.code === "42P01";
}

// Mise en cache entre requêtes, comme le menu : le dashboard invalide
// l'étiquette à chaque bascule Visible / Masquée. Une erreur passagère est
// levée (donc jamais mise en cache) pour ne pas figer "rien n'est masqué".
const getCachedHiddenPaths = unstable_cache(
  async (): Promise<string[]> => {
    const supabase = createPublicClient();
    const { data, error } = await supabase.from("hidden_pages").select("path");
    if (error && !isMissingTable(error)) throw new Error(error.message);
    return (data ?? []).map((row) => row.path as string);
  },
  ["hidden-pages"],
  { tags: [PAGE_VISIBILITY_TAG] },
);

export const getHiddenPaths = cache(async (): Promise<string[]> => {
  try {
    return await getCachedHiddenPaths();
  } catch (error) {
    console.error("getHiddenPaths", error);
    return [];
  }
});

export async function isPageHidden(path: string): Promise<boolean> {
  return isHrefHidden(path, await getHiddenPaths());
}

// À appeler en tête de chaque page masquable (et de son generateMetadata
// quand le titre dépend du contenu) : renvoie une vraie 404, que Next marque
// aussi "noindex". Dans la page plutôt que dans un layout, car un layout
// n'est pas réévalué lors d'une navigation entre deux pages sœurs.
export async function requireVisiblePage(path: string): Promise<void> {
  if (await isPageHidden(path)) notFound();
}
