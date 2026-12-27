import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SketchbookViewer } from "@/components/sketchbook/sketchbook-viewer";
import { requireVisiblePage } from "@/lib/page-visibility";
import { getSketchbook } from "@/lib/sketchbook";
import { sketchbookPath } from "@/lib/sketchbook-shared";

type Props = { params: Promise<{ slug: string }> };

async function loadSketchbook(params: Props["params"]) {
  const { slug } = await params;
  await requireVisiblePage(sketchbookPath(slug));
  const book = await getSketchbook(slug);
  if (!book || book.pages.length === 0) notFound();
  return book;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const book = await loadSketchbook(params);
  return {
    title: `${book.title} — Blac_Kaleta`,
    openGraph: { title: book.title, images: [book.pages[0].url] },
  };
}

export default async function SketchbookPage({ params }: Props) {
  const book = await loadSketchbook(params);
  return (
    <div className="px-4 py-8 sm:px-6 sm:py-10 lg:px-10 lg:py-12">
      <h1 className="text-2xl font-semibold uppercase tracking-wide">{book.title}</h1>
      <SketchbookViewer title={book.title} pages={book.pages} />
    </div>
  );
}
