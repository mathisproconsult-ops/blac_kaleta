import { revalidateTag } from "next/cache";
import { protectStoredOriginal } from "@/lib/artwork-storage";
import { isMissingTable } from "@/lib/page-visibility";
import {
  MAX_SKETCHBOOK_PAGES,
  SKETCHBOOK_TAG,
  sketchbookFolder,
  type AddPageRequest,
  type AddPageResponse,
} from "@/lib/sketchbook-shared";
import { createClient } from "@/lib/supabase/server";

// Enregistre UNE page de carnet dont l'original vient d'être envoyé par le
// navigateur dans le bucket privé : filigrane, versions redimensionnées, ligne
// en base. Une requête par page, donc loin des limites de Vercel ; et une
// route plutôt qu'une action serveur, car les actions s'exécutent une par une.
export const maxDuration = 60;

function reply(body: AddPageResponse, status = 200) {
  return Response.json(body, { status });
}

function fail(error: string, status: number, retry = false) {
  return reply({ ok: false, error, retry }, status);
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims) return fail("Ta session a expiré : reconnecte-toi, puis reprends l'import.", 401);

  const input = (await request.json().catch(() => null)) as AddPageRequest | null;
  const bookId = input?.bookId;
  const originalPath = input?.originalPath;
  if (
    !input ||
    typeof bookId !== "number" ||
    !Number.isInteger(bookId) ||
    typeof originalPath !== "string" ||
    !new RegExp(`^${sketchbookFolder(bookId)}/[a-z0-9-]+\\.(jpg|png|webp)$`).test(originalPath)
  ) {
    return fail("Demande invalide.", 400);
  }
  const isCover = input.isCover === true;
  const { importKey, sourcePage } = input;
  if (!isCover && (typeof importKey !== "string" || !Number.isInteger(sourcePage) || sourcePage! < 1)) {
    return fail("Demande invalide.", 400);
  }

  const originals = supabase.storage.from("artwork-originals");

  const { data: book, error: bookError } = await supabase
    .from("sketchbooks")
    .select("id, import_key, import_base")
    .eq("id", bookId)
    .maybeSingle();
  if (bookError) {
    return isMissingTable(bookError)
      ? fail("La migration 0046 n'a pas encore été exécutée dans Supabase (SQL Editor).", 400)
      : fail(`Lecture du carnet impossible : ${bookError.message}`, 503, true);
  }
  if (!book) return fail("Ce carnet n'existe plus.", 404);

  if (!isCover) {
    if (book.import_key !== importKey) {
      return fail("Un autre import a été lancé sur ce carnet : recharge la page.", 409);
    }
    const { count, error: countError } = await supabase
      .from("sketchbook_pages")
      .select("id", { count: "exact", head: true })
      .eq("sketchbook_id", bookId)
      .eq("is_cover", false);
    if (countError) return fail(`Lecture du carnet impossible : ${countError.message}`, 503, true);
    if ((count ?? 0) >= MAX_SKETCHBOOK_PAGES) {
      return fail(`Le carnet a atteint le plafond de ${MAX_SKETCHBOOK_PAGES} pages.`, 400);
    }
    const { data: existing } = await supabase
      .from("sketchbook_pages")
      .select("id, original_path")
      .eq("sketchbook_id", bookId)
      .eq("import_key", importKey)
      .eq("source_page", sourcePage!)
      .maybeSingle();
    if (existing) {
      // Réponse précédente perdue en route : la page est déjà là.
      if (existing.original_path !== originalPath) await originals.remove([originalPath]);
      return reply({ ok: true, alreadyImported: true });
    }
  }

  let stored;
  try {
    stored = await protectStoredOriginal(supabase, sketchbookFolder(bookId), originalPath);
  } catch (error) {
    console.error("sketchbook page", bookId, sourcePage, error);
    return fail(error instanceof Error ? error.message : "Traitement de l'image impossible.", 503, true);
  }
  const newFiles = [stored.path, stored.thumbnail_path, stored.high_quality_path];

  // La nouvelle couverture est prête : l'ancienne peut laisser sa place.
  if (isCover) {
    const { data: previous, error: previousError } = await supabase
      .from("sketchbook_pages")
      .delete()
      .eq("sketchbook_id", bookId)
      .eq("is_cover", true)
      .select("original_path, path, thumbnail_path, high_quality_path");
    if (previousError) {
      await supabase.storage.from("products").remove(newFiles);
      return fail(`Remplacement impossible : ${previousError.message}`, 503, true);
    }
    for (const old of previous ?? []) {
      await originals.remove([old.original_path]);
      await supabase.storage
        .from("products")
        .remove([old.path, old.thumbnail_path, old.high_quality_path]);
    }
  }

  const { error: insertError } = await supabase.from("sketchbook_pages").insert({
    ...stored,
    sketchbook_id: bookId,
    is_cover: isCover,
    position: isCover ? 0 : book.import_base + sourcePage!,
    import_key: isCover ? null : importKey,
    source_page: isCover ? null : sourcePage,
  });
  if (insertError) {
    await supabase.storage.from("products").remove(newFiles);
    // 23505 : la même page vient d'être enregistrée par une autre requête.
    if (insertError.code === "23505") {
      await originals.remove([originalPath]);
      return reply({ ok: true, alreadyImported: true });
    }
    return fail(`Enregistrement impossible : ${insertError.message}`, 503, true);
  }

  revalidateTag(SKETCHBOOK_TAG, { expire: 0 });
  return reply({ ok: true });
}
