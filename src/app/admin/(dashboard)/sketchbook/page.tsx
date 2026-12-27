import type { Metadata } from "next";
import Link from "next/link";
import { HiddenPageBadge } from "@/components/hidden-page-badge";
import { isHrefHidden } from "@/lib/page-paths";
import { getPageReferences, referencesTo } from "@/lib/page-references";
import { getHiddenPaths, isMissingTable } from "@/lib/page-visibility";
import { sketchbookPath } from "@/lib/sketchbook-shared";
import { createClient } from "@/lib/supabase/server";
import { PageVisibilityToggle } from "../pages/page-visibility-toggle";
import { CreateSketchbookForm } from "./create-sketchbook-form";

export const metadata: Metadata = {
  title: "Sketchbook — Admin Blac_Kaleta",
};

type BookRow = {
  id: number;
  title: string;
  slug: string;
  sketchbook_pages: { count: number }[];
};

export default async function SketchbooksAdminPage() {
  const supabase = await createClient();
  const [{ data: books, error }, hiddenPaths, references] = await Promise.all([
    supabase
      .from("sketchbooks")
      .select("id, title, slug, sketchbook_pages(count)")
      .order("created_at", { ascending: false })
      .returns<BookRow[]>(),
    getHiddenPaths(),
    getPageReferences(supabase),
  ]);

  return (
    <div>
      <h1 className="text-2xl font-semibold uppercase tracking-wide">Sketchbook</h1>
      <p className="mt-2 max-w-2xl text-sm text-zinc-600 dark:text-zinc-400">
        Tes carnets de croquis, présentés comme de vrais livres à feuilleter. Un nouveau carnet est
        masqué : rends-le visible quand il est prêt.
      </p>

      {error ? (
        <p role="alert" className="mt-6 text-sm text-red-600 dark:text-red-400">
          {/* PGRST200 : lien entre les deux tables introuvable, même cause. */}
          {isMissingTable(error) || error.code === "PGRST200"
            ? "La migration 0046 n'a pas encore été exécutée dans Supabase (SQL Editor)."
            : `Erreur de chargement : ${error.message}`}
        </p>
      ) : (
        <>
          <CreateSketchbookForm />
          {books.length === 0 ? (
            <p className="mt-8 text-sm text-zinc-500">Aucun carnet pour l&apos;instant.</p>
          ) : (
            <ul className="mt-8 divide-y divide-zinc-100 border-t border-zinc-100 dark:divide-zinc-800 dark:border-zinc-800">
              {books.map((book) => {
                const path = sketchbookPath(book.slug);
                const hidden = isHrefHidden(path, hiddenPaths);
                const count = book.sketchbook_pages[0]?.count ?? 0;
                return (
                  <li key={book.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-[180px] flex-1">
                      <p className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/admin/sketchbook/${book.id}`}
                          className="text-sm font-medium hover:underline"
                        >
                          {book.title}
                        </Link>
                        {hidden ? <HiddenPageBadge>Masqué</HiddenPageBadge> : null}
                      </p>
                      <p className="text-xs text-zinc-500">
                        {path} · {count} page{count > 1 ? "s" : ""}
                      </p>
                    </div>
                    <PageVisibilityToggle
                      path={path}
                      title={book.title}
                      hidden={hidden}
                      references={referencesTo(references, path)}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
