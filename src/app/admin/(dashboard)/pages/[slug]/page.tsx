import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { SubmitButton } from "@/components/submit-button";
import type { BlockType, PageBlock } from "@/lib/page-blocks";
import {
  addBlock,
  deleteBlock,
  moveBlock,
  updateAccordionBlock,
  updateListBlock,
  updateTextBlock,
  uploadImageBlock,
} from "./actions";
import { deletePage, updatePageMeta } from "../actions";
import { AccordionBlockEditor } from "./accordion-block-editor";
import { ListBlockEditor } from "./list-block-editor";
import { PageVisibilityToggle } from "../page-visibility-toggle";
import { HiddenPageBadge } from "@/components/hidden-page-badge";
import { isPageHidden } from "@/lib/page-visibility";
import { getPageReferences, referencesTo } from "@/lib/page-references";

const BLOCK_LABELS: Record<BlockType, string> = {
  titre: "Titre",
  texte: "Texte",
  image: "Image",
  accordeon: "Accordéon / FAQ",
  liste: "Liste à puces",
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  return { title: `Page ${slug} — Admin Blac_Kaleta` };
}

export default async function PageEditorPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const supabase = await createClient();

  let { data: page } = await supabase
    .from("pages")
    .select("id, title, menu_title, show_in_menu")
    .eq("slug", slug)
    .maybeSingle();

  // La colonne menu_title peut ne pas encore exister si la migration 0042
  // n'a pas été appliquée : retombe sur la sélection sans elle plutôt que
  // de faire échouer toute la page.
  if (!page) {
    const fallback = await supabase
      .from("pages")
      .select("id, title, show_in_menu")
      .eq("slug", slug)
      .maybeSingle();
    page = fallback.data ? { ...fallback.data, menu_title: null } : null;
  }

  if (!page) notFound();

  const { data: blocks } = await supabase
    .from("page_blocks")
    .select("id, type, content, position")
    .eq("page_id", page.id)
    .order("position", { ascending: true })
    .returns<PageBlock[]>();

  const blockList = blocks ?? [];

  const path = `/${slug}`;
  const [hidden, references] = await Promise.all([isPageHidden(path), getPageReferences(supabase)]);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex flex-wrap items-center gap-3 text-2xl font-semibold uppercase tracking-wide">
          Contenu — {page.title}
          {hidden ? <HiddenPageBadge /> : null}
        </h1>
        <div className="flex flex-wrap items-center gap-6">
        <PageVisibilityToggle
          path={path}
          title={page.title}
          hidden={hidden}
          references={referencesTo(references, path)}
        />
        <form action={deletePage.bind(null, page.id, slug)}>
          <SubmitButton pendingText="Suppression…" className="text-sm text-red-600 hover:underline dark:text-red-400">
            Supprimer la page
          </SubmitButton>
        </form>
        </div>
      </div>

      <form
        action={updatePageMeta.bind(null, page.id, slug)}
        className="mt-6 flex flex-wrap items-end gap-3 border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
      >
        <div className="flex flex-col gap-1">
          <label className="text-xs uppercase tracking-wide text-zinc-500">
            Titre
          </label>
          <input
            name="title"
            defaultValue={page.title}
            required
            className="border border-zinc-300 px-3 py-2 text-sm focus:border-black focus:outline-none dark:border-zinc-700 dark:focus:border-zinc-100"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-xs uppercase tracking-wide text-zinc-500">
            Titre dans le menu
          </label>
          <input
            name="menu_title"
            defaultValue={page.menu_title ?? ""}
            placeholder="Par défaut : même que le titre"
            className="border border-zinc-300 px-3 py-2 text-sm focus:border-black focus:outline-none dark:border-zinc-700 dark:focus:border-zinc-100"
          />
        </div>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input
            type="checkbox"
            name="show_in_menu"
            defaultChecked={page.show_in_menu}
          />
          Ajouter au menu
        </label>
        <SubmitButton
          pendingText="Enregistrement…"
          className="bg-black px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
        >
          Enregistrer
        </SubmitButton>
      </form>

      <div className="mt-6 flex gap-2">
        {(["titre", "texte", "image", "accordeon", "liste"] as BlockType[]).map((type) => (
          <form key={type} action={addBlock.bind(null, slug, type)}>
            <SubmitButton
              pendingText="Ajout…"
              className="border border-zinc-300 px-3 py-2 text-sm hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-900"
            >
              + {BLOCK_LABELS[type]}
            </SubmitButton>
          </form>
        ))}
      </div>

      {blockList.length === 0 ? (
        <p className="mt-8 text-sm text-zinc-500">Aucun bloc pour l&apos;instant.</p>
      ) : (
        <ul className="mt-8 flex flex-col gap-4">
          {blockList.map((block, index) => (
            <li key={block.id} className="border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs uppercase tracking-wide text-zinc-500">
                  {BLOCK_LABELS[block.type]}
                </p>
                <div className="flex items-center gap-3">
                  <form action={moveBlock.bind(null, block.id, slug, "up")}>
                    <SubmitButton
                      disabled={index === 0}
                      aria-label="Monter"
                      className="text-xs text-zinc-500 hover:text-black disabled:opacity-20 dark:hover:text-zinc-100"
                    >
                      ▲
                    </SubmitButton>
                  </form>
                  <form action={moveBlock.bind(null, block.id, slug, "down")}>
                    <SubmitButton
                      disabled={index === blockList.length - 1}
                      aria-label="Descendre"
                      className="text-xs text-zinc-500 hover:text-black disabled:opacity-20 dark:hover:text-zinc-100"
                    >
                      ▼
                    </SubmitButton>
                  </form>
                  <form
                    action={deleteBlock.bind(
                      null,
                      block.id,
                      slug,
                      block.type === "image" ? block.content.path ?? null : null,
                    )}
                  >
                    <SubmitButton pendingText="Suppression…" className="text-sm text-red-600 hover:underline dark:text-red-400">
                      Supprimer
                    </SubmitButton>
                  </form>
                </div>
              </div>

              {block.type === "image" ? (
                <form
                  action={uploadImageBlock.bind(
                    null,
                    block.id,
                    slug,
                    block.content.path ?? null,
                  )}
                  className="mt-3 flex flex-col gap-3"
                >
                  {block.content.url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={block.content.url}
                      alt={block.content.alt ?? ""}
                      className="h-32 w-32 object-cover"
                    />
                  ) : (
                    <p className="text-sm text-zinc-500">Aucune image.</p>
                  )}
                  <input type="file" name="file" accept="image/*" className="text-sm" />
                  <input
                    name="alt"
                    placeholder="Texte alternatif (optionnel)"
                    defaultValue={block.content.alt ?? ""}
                    className="border border-zinc-300 px-3 py-2 text-sm focus:border-black focus:outline-none dark:border-zinc-700 dark:focus:border-zinc-100"
                  />
                  <SubmitButton
                    pendingText="Enregistrement…"
                    className="self-start bg-black px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
                  >
                    Enregistrer
                  </SubmitButton>
                </form>
              ) : block.type === "accordeon" ? (
                <form
                  action={updateAccordionBlock.bind(null, block.id, slug)}
                  className="mt-3"
                >
                  <AccordionBlockEditor initialItems={block.content.qa_items ?? []} />
                </form>
              ) : block.type === "liste" ? (
                <form
                  action={updateListBlock.bind(null, block.id, slug)}
                  className="mt-3"
                >
                  <ListBlockEditor initialItems={block.content.list_items ?? []} />
                </form>
              ) : (
                <form
                  action={updateTextBlock.bind(null, block.id, slug)}
                  className="mt-3 flex flex-col gap-3"
                >
                  <textarea
                    name="text"
                    rows={block.type === "titre" ? 1 : 5}
                    defaultValue={block.content.text ?? ""}
                    className="border border-zinc-300 px-3 py-2 text-sm focus:border-black focus:outline-none dark:border-zinc-700 dark:focus:border-zinc-100"
                  />
                  <SubmitButton
                    pendingText="Enregistrement…"
                    className="self-start bg-black px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
                  >
                    Enregistrer
                  </SubmitButton>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
