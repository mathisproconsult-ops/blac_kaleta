import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getHiddenPaths } from "@/lib/page-visibility";
import { isHrefHidden } from "@/lib/page-paths";
import { getVisibleSketchbooks } from "@/lib/sketchbook";
import { sketchbookPath } from "@/lib/sketchbook-shared";

export const metadata: Metadata = {
  title: "Sketchbook — Blac_Kaleta",
};

// Lue à chaque visite : le nombre de carnets visibles décide de la réponse.
export const dynamic = "force-dynamic";

export default async function SketchbooksPage() {
  const [allBooks, hiddenPaths] = await Promise.all([getVisibleSketchbooks(), getHiddenPaths()]);
  const books = allBooks.filter((book) => !isHrefHidden(sketchbookPath(book.slug), hiddenPaths));
  if (books.length === 0) notFound();
  if (books.length === 1) redirect(sketchbookPath(books[0].slug));

  return (
    <div className="px-4 py-8 sm:px-6 sm:py-10 lg:px-10 lg:py-12">
      <h1 className="text-2xl font-semibold uppercase tracking-wide">Sketchbook</h1>
      <div className="mt-10 grid grid-cols-2 gap-8 lg:grid-cols-4">
        {books.map((book) => (
          <Link key={book.id} href={sketchbookPath(book.slug)} className="group">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={book.cover!.thumbnailUrl}
              alt=""
              width={book.cover!.width}
              height={book.cover!.height}
              draggable={false}
              className="pointer-events-none h-auto w-full select-none shadow-lg transition-transform duration-200 group-hover:scale-[1.02]"
            />
            <p className="mt-3 text-sm font-medium uppercase tracking-wide">{book.title}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
