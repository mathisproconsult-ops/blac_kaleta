"use server";

import { revalidatePath, updateTag } from "next/cache";
import { slugify } from "@/lib/page-blocks";
import { normalizePath } from "@/lib/page-paths";
import { isMissingTable, PAGE_VISIBILITY_TAG } from "@/lib/page-visibility";
import { MAX_SKETCHBOOK_PAGES, SKETCHBOOK_TAG, sketchbookPath } from "@/lib/sketchbook-shared";
import { createClient } from "@/lib/supabase/server";

type SupabaseClient = Awaited<ReturnType<typeof createClient>>;
export type ActionResult = { error: string | null };

const MAX_TITLE_LENGTH = 120;
const MAX_CAPTION_LENGTH = 500;
const FILE_COLUMNS = "original_path, path, thumbnail_path, high_quality_path";

type PageFiles = {
  original_path: string;
  path: string;
  thumbnail_path: string;
  high_quality_path: string;
};

async function requireAdmin(): Promise<SupabaseClient> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) throw new Error("Non autorisé.");
  return supabase;
}

function describe(error: { code?: string; message: string }, status?: number): string {
  if (isMissingTable(error) || status === 404) {
    return "La migration 0046 n'a pas encore été exécutée dans Supabase (SQL Editor).";
  }
  return error.message;
}

function refresh() {
  updateTag(SKETCHBOOK_TAG);
  revalidatePath("/admin/sketchbook", "layout");
}

// Les lignes sont supprimées avant leurs fichiers : au pire, il reste un
// fichier inutile, jamais une page sans image.
async function removeFiles(supabase: SupabaseClient, pages: PageFiles[]) {
  if (pages.length === 0) return;
  const results = await Promise.all([
    supabase.storage
      .from("products")
      .remove(pages.flatMap((page) => [page.path, page.thumbnail_path, page.high_quality_path])),
    supabase.storage.from("artwork-originals").remove(pages.map((page) => page.original_path)),
  ]);
  for (const { error } of results) if (error) console.error("sketchbook removeFiles", error);
}

// Créé masqué : personne ne voit le carnet avant qu'il soit prêt.
export async function createSketchbook(
  title: string,
): Promise<{ id: number; error: null } | { id: null; error: string }> {
  const cleanTitle = typeof title === "string" ? title.trim().slice(0, MAX_TITLE_LENGTH) : "";
  if (!cleanTitle) return { id: null, error: "Donne un titre au carnet." };
  const supabase = await requireAdmin();

  const base = slugify(cleanTitle) || "carnet";
  const { data: taken, error: readError } = await supabase
    .from("sketchbooks")
    .select("slug")
    .like("slug", `${base}%`);
  if (readError) return { id: null, error: describe(readError) };
  const used = new Set((taken ?? []).map((row) => row.slug));
  let slug = base;
  for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;

  const { error: hideError, status } = await supabase
    .from("hidden_pages")
    .upsert({ path: sketchbookPath(slug) }, { onConflict: "path", ignoreDuplicates: true });
  if (hideError) return { id: null, error: describe(hideError, status) };

  const { data: book, error } = await supabase
    .from("sketchbooks")
    .insert({ title: cleanTitle, slug })
    .select("id")
    .single();
  if (error) {
    await supabase.from("hidden_pages").delete().eq("path", sketchbookPath(slug));
    return { id: null, error: describe(error) };
  }
  updateTag(PAGE_VISIBILITY_TAG);
  refresh();
  return { id: book.id, error: null };
}

// L'adresse du carnet ne change pas avec son titre : les liens déjà partagés
// restent valables.
export async function renameSketchbook(id: number, title: string): Promise<ActionResult> {
  const cleanTitle = typeof title === "string" ? title.trim().slice(0, MAX_TITLE_LENGTH) : "";
  if (!cleanTitle) return { error: "Le titre ne peut pas être vide." };
  const supabase = await requireAdmin();
  const { data, error } = await supabase
    .from("sketchbooks")
    .update({ title: cleanTitle })
    .eq("id", id)
    .select("id");
  if (error) return { error: describe(error) };
  if (data.length === 0) return { error: "Ce carnet n'existe plus." };
  refresh();
  return { error: null };
}

export async function deleteSketchbook(id: number): Promise<ActionResult> {
  const supabase = await requireAdmin();
  const { data: pages, error: pagesError } = await supabase
    .from("sketchbook_pages")
    .select(FILE_COLUMNS)
    .eq("sketchbook_id", id)
    .returns<PageFiles[]>();
  if (pagesError) return { error: describe(pagesError) };

  const { data: deleted, error } = await supabase
    .from("sketchbooks")
    .delete()
    .eq("id", id)
    .select("slug");
  if (error) return { error: describe(error) };
  if (deleted.length === 0) return { error: "Ce carnet n'existe plus." };

  const path = sketchbookPath(deleted[0].slug);
  await removeFiles(supabase, pages ?? []);
  await supabase.from("hidden_pages").delete().eq("path", path);
  // L'entrée de menu mènerait à une page introuvable.
  const { data: menuItems } = await supabase.from("menu_items").select("id, href");
  const obsolete = (menuItems ?? []).filter((item) => normalizePath(item.href) === path);
  if (obsolete.length > 0) {
    await supabase
      .from("menu_items")
      .delete()
      .in("id", obsolete.map((item) => item.id));
    updateTag("menu");
  }
  updateTag(PAGE_VISIBILITY_TAG);
  refresh();
  revalidatePath("/", "layout");
  return { error: null };
}

export async function addSketchbookToMenu(id: number): Promise<ActionResult> {
  const supabase = await requireAdmin();
  const { data: book, error: bookError } = await supabase
    .from("sketchbooks")
    .select("title, slug")
    .eq("id", id)
    .maybeSingle();
  if (bookError) return { error: describe(bookError) };
  if (!book) return { error: "Ce carnet n'existe plus." };

  const path = sketchbookPath(book.slug);
  const { data: items, error: menuError } = await supabase
    .from("menu_items")
    .select("href, position");
  if (menuError) return { error: menuError.message };
  if (!items.some((item) => normalizePath(item.href) === path)) {
    const position = Math.max(-1, ...items.map((item) => item.position)) + 1;
    const { error } = await supabase
      .from("menu_items")
      .insert({ label: book.title, href: path, position });
    if (error) return { error: error.message };
  }
  updateTag("menu");
  revalidatePath("/", "layout");
  return { error: null };
}

export async function saveCaption(pageId: number, caption: string): Promise<ActionResult> {
  if (typeof caption !== "string") return { error: "Légende invalide." };
  const supabase = await requireAdmin();
  const { data, error } = await supabase
    .from("sketchbook_pages")
    .update({ caption: caption.trim().slice(0, MAX_CAPTION_LENGTH) })
    .eq("id", pageId)
    .select("id");
  if (error) return { error: describe(error) };
  if (data.length === 0) return { error: "Cette page n'existe plus." };
  refresh();
  return { error: null };
}

export async function reorderPages(bookId: number, pageIds: number[]): Promise<ActionResult> {
  if (!Array.isArray(pageIds) || !pageIds.every(Number.isInteger)) {
    return { error: "Ordre invalide." };
  }
  const supabase = await requireAdmin();
  const { error } = await supabase.rpc("reorder_sketchbook_pages", {
    book_id: bookId,
    page_ids: pageIds,
  });
  if (error) return { error: describe(error) };
  refresh();
  return { error: null };
}

export async function deletePage(pageId: number): Promise<ActionResult> {
  const supabase = await requireAdmin();
  const { data, error } = await supabase
    .from("sketchbook_pages")
    .delete()
    .eq("id", pageId)
    .select(FILE_COLUMNS)
    .returns<PageFiles[]>();
  if (error) return { error: describe(error) };
  await removeFiles(supabase, data ?? []);
  refresh();
  return { error: null };
}

// Ouvre un import, ou reprend celui du même fichier : renvoie les pages déjà
// enregistrées, que le navigateur ne renverra pas.
export async function startImport(
  bookId: number,
  source: { key: string; name: string; total: number },
): Promise<{ done: number[]; error: null } | { done: null; error: string }> {
  const { key, name, total } = source ?? {};
  if (typeof key !== "string" || !key || typeof name !== "string" || !Number.isInteger(total) || total < 1) {
    return { done: null, error: "Import invalide." };
  }
  const supabase = await requireAdmin();
  const [{ data: book, error: bookError }, { data: pages, error: pagesError }] = await Promise.all([
    supabase.from("sketchbooks").select("import_key, import_base").eq("id", bookId).maybeSingle(),
    supabase
      .from("sketchbook_pages")
      .select("position, import_key, source_page")
      .eq("sketchbook_id", bookId)
      .eq("is_cover", false),
  ]);
  const readError = bookError ?? pagesError;
  if (readError) return { done: null, error: describe(readError) };
  if (!book) return { done: null, error: "Ce carnet n'existe plus." };

  const imported = (pages ?? []).filter((page) => page.import_key === key);
  const others = (pages ?? []).length - imported.length;
  if (others + total > MAX_SKETCHBOOK_PAGES) {
    return {
      done: null,
      error:
        others > 0
          ? `Ce fichier a ${total} pages et le carnet en contient déjà ${others} : le plafond est de ${MAX_SKETCHBOOK_PAGES} pages par carnet.`
          : `Ce fichier a ${total} pages : le plafond est de ${MAX_SKETCHBOOK_PAGES} pages par carnet. Découpe-le en plusieurs carnets.`,
    };
  }

  const isResume = book.import_key === key && imported.length > 0;
  const { error } = await supabase
    .from("sketchbooks")
    .update({
      import_key: key,
      import_name: name.slice(0, 200),
      import_total: total,
      import_finished_at: null,
      ...(isResume
        ? {}
        : { import_base: Math.max(0, ...(pages ?? []).map((page) => page.position)) }),
    })
    .eq("id", bookId);
  if (error) return { done: null, error: describe(error) };
  return { done: imported.map((page) => page.source_page as number), error: null };
}

// Import terminé, ou reprise abandonnée.
export async function finishImport(bookId: number): Promise<ActionResult> {
  const supabase = await requireAdmin();
  const { error } = await supabase
    .from("sketchbooks")
    .update({ import_finished_at: new Date().toISOString() })
    .eq("id", bookId);
  if (error) return { error: describe(error) };
  refresh();
  return { error: null };
}
