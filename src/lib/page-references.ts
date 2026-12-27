import type { createClient } from "@/lib/supabase/server";
import { isUnderPath, normalizePath } from "@/lib/page-paths";

type SupabaseClient = Awaited<ReturnType<typeof createClient>>;

type Reference = { path: string; description: string };

// Tout ce qui, dans le dashboard, pointe vers une page du site : sert à
// prévenir l'admin avant de masquer une page encore utilisée ailleurs.
export async function getPageReferences(supabase: SupabaseClient): Promise<Reference[]> {
  const [{ data: menuItems }, { data: footerLinks }, { data: popups }] = await Promise.all([
    supabase.from("menu_items").select("label, href").order("position"),
    supabase.from("footer_links").select("label, href").order("position"),
    supabase
      .from("popups")
      .select("title, button_url, scope, scope_page_path, is_active")
      .order("position"),
  ]);

  const references: Reference[] = [];
  function add(href: string | null, description: string) {
    const path = normalizePath(href);
    if (path) references.push({ path, description });
  }

  for (const item of menuItems ?? []) add(item.href, `Menu : « ${item.label} »`);
  for (const link of footerLinks ?? []) add(link.href, `Pied de page : « ${link.label} »`);
  for (const popup of popups ?? []) {
    const state = popup.is_active ? "" : ", désactivée";
    add(popup.button_url, `Popup « ${popup.title} » (son bouton mène à cette page${state})`);
    if (popup.scope === "page") {
      add(popup.scope_page_path, `Popup « ${popup.title} » (affichée sur cette page${state})`);
    }
  }
  return references;
}

export function referencesTo(references: Reference[], path: string): string[] {
  return references
    .filter((reference) => isUnderPath(reference.path, path))
    .map((reference) => reference.description);
}
