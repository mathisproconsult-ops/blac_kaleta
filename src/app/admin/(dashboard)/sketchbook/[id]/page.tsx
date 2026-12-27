import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { isHrefHidden } from "@/lib/page-paths";
import { getPageReferences, referencesTo } from "@/lib/page-references";
import { getHiddenPaths } from "@/lib/page-visibility";
import { sketchbookPath } from "@/lib/sketchbook-shared";
import { createClient } from "@/lib/supabase/server";
import { PageVisibilityToggle } from "../../pages/page-visibility-toggle";
import { BookSettings } from "./book-settings";
import { ImportPanel } from "./import-panel";
import { PagesGrid, type AdminPage } from "./pages-grid";

export const metadata: Metadata = {
  title: "Carnet — Admin Blac_Kaleta",
};

type PageRow = {
  id: number;
  is_cover: boolean;
  caption: string;
  thumbnail_url: string;
  import_key: string | null;
};

export default async function SketchbookAdminPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ couverture?: string }>;
}) {
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const supabase = await createClient();
  const [{ data: book }, { data: rows }, hiddenPaths, references, { couverture }] =
    await Promise.all([
      supabase
        .from("sketchbooks")
        .select("id, title, slug, import_key, import_name, import_total, import_finished_at")
        .eq("id", id)
        .maybeSingle(),
      supabase
        .from("sketchbook_pages")
        .select("id, is_cover, caption, thumbnail_url, import_key")
        .eq("sketchbook_id", id)
        .order("position")
        .order("id")
        .returns<PageRow[]>(),
      getHiddenPaths(),
      getPageReferences(supabase),
      searchParams,
    ]);
  if (!book) notFound();

  const toAdminPage = (row: PageRow): AdminPage => ({
    id: row.id,
    caption: row.caption,
    thumbnailUrl: row.thumbnail_url,
  });
  const coverRow = (rows ?? []).find((row) => row.is_cover);
  const pages = (rows ?? []).filter((row) => !row.is_cover).map(toAdminPage);
  const path = sketchbookPath(book.slug);
  const hidden = isHrefHidden(path, hiddenPaths);
  const pageReferences = referencesTo(references, path);
  const total = pages.length + (coverRow ? 1 : 0);
  const pendingImport =
    book.import_key && !book.import_finished_at
      ? {
          name: book.import_name ?? "",
          total: book.import_total ?? 0,
          done: (rows ?? []).filter((row) => row.import_key === book.import_key).length,
        }
      : null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/admin/sketchbook" className="text-sm text-zinc-500 hover:underline">
            ← Sketchbook
          </Link>
          <h1 className="mt-1 text-2xl font-semibold uppercase tracking-wide">{book.title}</h1>
          <p className="mt-1 text-sm text-zinc-500">
            {hidden || total === 0 ? (
              path
            ) : (
              <a href={path} target="_blank" rel="noreferrer" className="underline">
                {path}
              </a>
            )}
            {" · "}
            {total} page{total > 1 ? "s" : ""}
          </p>
        </div>
        <PageVisibilityToggle
          path={path}
          title={book.title}
          hidden={hidden}
          references={pageReferences}
        />
      </div>

      <BookSettings
        id={book.id}
        title={book.title}
        inMenu={pageReferences.some((reference) => reference.startsWith("Menu"))}
        cover={coverRow ? toAdminPage(coverRow) : null}
        coverFailed={couverture === "echec"}
      />
      <ImportPanel bookId={book.id} pendingImport={pendingImport} />
      <section>
        <h2 className="text-sm font-semibold uppercase tracking-wide">Pages du carnet</h2>
        <PagesGrid bookId={book.id} pages={pages} />
      </section>
    </div>
  );
}
