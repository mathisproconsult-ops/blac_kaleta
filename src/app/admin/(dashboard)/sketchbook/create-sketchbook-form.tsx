"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createSketchbook } from "./actions";
import { prepareImage } from "./read-pdf";
import { sendPage } from "./send-page";

export function CreateSketchbookForm() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const cover = form.get("cover");
    setPending(true);
    setError(null);
    try {
      // Couverture vérifiée avant de créer quoi que ce soit.
      const coverImage = cover instanceof File && cover.size > 0 ? await prepareImage(cover) : null;
      const created = await createSketchbook(String(form.get("title") ?? ""));
      if (created.id === null) {
        setError(created.error);
        setPending(false);
        return;
      }
      let coverFailed = false;
      if (coverImage) {
        try {
          await sendPage(coverImage, { bookId: created.id, isCover: true });
        } catch (coverError) {
          console.error("cover", coverError);
          coverFailed = true;
        }
      }
      // Le carnet existe : on y va même si la couverture a échoué, elle peut
      // être ajoutée depuis sa page.
      router.push(`/admin/sketchbook/${created.id}${coverFailed ? "?couverture=echec" : ""}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Le carnet n'a pas pu être créé.");
      setPending(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="mt-6 flex max-w-xl flex-col gap-4 border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
    >
      <h2 className="text-sm font-semibold uppercase tracking-wide">Nouveau carnet</h2>
      <label className="flex flex-col gap-1 text-sm">
        Titre
        <input
          name="title"
          required
          maxLength={120}
          placeholder="Ex : Carnet de Lisbonne"
          className="border border-zinc-300 px-3 py-2 text-sm focus:border-black focus:outline-none dark:border-zinc-700 dark:focus:border-zinc-100"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Couverture (facultatif)
        <input type="file" name="cover" accept="image/*" className="text-sm" />
        <span className="text-xs text-zinc-500">
          Sans image, la première page du carnet sert de couverture.
        </span>
      </label>
      {error ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="self-start bg-black px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
      >
        {pending ? "Création…" : "Créer le carnet"}
      </button>
    </form>
  );
}
