import { cache } from "react";
import { unstable_cache } from "next/cache";
import { createPublicClient } from "@/lib/supabase/public";
import { isMissingTable } from "@/lib/page-visibility";
import { SKETCHBOOK_TAG, type SketchbookPage } from "@/lib/sketchbook-shared";

export type Sketchbook = { id: number; title: string; slug: string; pages: SketchbookPage[] };
export type SketchbookSummary = {
  id: number;
  title: string;
  slug: string;
  cover: SketchbookPage | null;
};

// Colonnes ouvertes aux visiteurs par la migration 0046 : un "*" serait
// refusé, le chemin de l'original n'étant pas lisible publiquement.
const PAGE_COLUMNS =
  "id, is_cover, caption, url, thumbnail_url, high_quality_url, width, height, high_quality_width, high_quality_height";

type PageRow = {
  id: number;
  caption: string;
  url: string;
  thumbnail_url: string;
  high_quality_url: string;
  width: number;
  height: number;
  high_quality_width: number;
  high_quality_height: number;
};

function toPage(row: PageRow): SketchbookPage {
  return {
    id: row.id,
    caption: row.caption,
    url: row.url,
    thumbnailUrl: row.thumbnail_url,
    highQualityUrl: row.high_quality_url,
    width: row.width,
    height: row.height,
    highQualityWidth: row.high_quality_width,
    highQualityHeight: row.high_quality_height,
  };
}

// Client anonyme : la base ne renvoie que les carnets visibles. Une erreur
// passagère est levée, donc jamais mise en cache. Migration absente = aucun
// carnet.
const getCachedSketchbook = unstable_cache(
  async (slug: string): Promise<Sketchbook | null> => {
    const supabase = createPublicClient();
    const { data: book, error } = await supabase
      .from("sketchbooks")
      .select("id, title, slug")
      .eq("slug", slug)
      .maybeSingle();
    if (error) {
      if (isMissingTable(error)) return null;
      throw new Error(error.message);
    }
    if (!book) return null;

    const { data: pages, error: pagesError } = await supabase
      .from("sketchbook_pages")
      .select(PAGE_COLUMNS)
      .eq("sketchbook_id", book.id)
      .order("is_cover", { ascending: false })
      .order("position")
      .order("id")
      .returns<PageRow[]>();
    if (pagesError) throw new Error(pagesError.message);
    return { ...book, pages: (pages ?? []).map(toPage) };
  },
  ["sketchbook"],
  { tags: [SKETCHBOOK_TAG] },
);

export const getSketchbook = cache((slug: string) => getCachedSketchbook(slug));

export const getVisibleSketchbooks = unstable_cache(
  async (): Promise<SketchbookSummary[]> => {
    const supabase = createPublicClient();
    const { data: books, error } = await supabase
      .from("sketchbooks")
      .select("id, title, slug")
      .order("created_at", { ascending: false });
    if (error) {
      if (isMissingTable(error)) return [];
      throw new Error(error.message);
    }
    const summaries = await Promise.all(
      (books ?? []).map(async (book) => {
        const { data: page, error: pageError } = await supabase
          .from("sketchbook_pages")
          .select(PAGE_COLUMNS)
          .eq("sketchbook_id", book.id)
          .order("is_cover", { ascending: false })
          .order("position")
          .order("id")
          .limit(1)
          .maybeSingle<PageRow>();
        if (pageError) throw new Error(pageError.message);
        return { ...book, cover: page ? toPage(page) : null };
      }),
    );
    return summaries.filter((book) => book.cover);
  },
  ["sketchbooks"],
  { tags: [SKETCHBOOK_TAG] },
);
