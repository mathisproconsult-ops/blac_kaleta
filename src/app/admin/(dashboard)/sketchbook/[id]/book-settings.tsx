"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { addSketchbookToMenu, deletePage, deleteSketchbook, renameSketchbook } from "../actions";
import { prepareImage } from "../read-pdf";
import { sendPage } from "../send-page";
import { CaptionField, type AdminPage } from "./pages-grid";

const smallButton =
  "border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800";

export function BookSettings({
  id,
  title,
  inMenu,
  cover,
  coverFailed,
}: {
  id: number;
  title: string;
  inMenu: boolean;
  cover: AdminPage | null;
  coverFailed: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(
    coverFailed && !cover
      ? {
          text: "Le carnet est créé, mais la couverture n'a pas pu être envoyée. Ajoute-la à nouveau ici.",
          isError: true,
        }
      : null,
  );

  async function run(name: string, task: () => Promise<string | null>, success: string) {
    setBusy(name);
    setMessage(null);
    let error: string | null;
    try {
      error = await task();
    } catch (caught) {
      error = caught instanceof Error ? caught.message : "Une erreur est survenue. Réessaie.";
    }
    setBusy(null);
    if (error) setMessage({ text: error, isError: true });
    else if (success) setMessage({ text: success, isError: false });
    return !error;
  }

  return (
    <section className="flex flex-col gap-5 border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const value = String(new FormData(event.currentTarget).get("title") ?? "");
          void run("title", async () => (await renameSketchbook(id, value)).error, "Titre enregistré.");
        }}
      >
        <label className="flex min-w-56 flex-1 flex-col gap-1 text-sm">
          Titre
          <input
            name="title"
            defaultValue={title}
            required
            maxLength={120}
            className="border border-zinc-300 px-3 py-2 text-sm focus:border-black focus:outline-none dark:border-zinc-700 dark:focus:border-zinc-100"
          />
        </label>
        <button type="submit" disabled={busy !== null} className={smallButton}>
          Enregistrer le titre
        </button>
      </form>

      <div className="flex flex-wrap items-start gap-4">
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={cover.thumbnailUrl} alt="Couverture" className="h-36 w-auto shadow" />
        ) : null}
        <div className="flex min-w-56 flex-1 flex-col gap-2">
          <p className="text-sm font-medium">Couverture</p>
          {cover ? (
            <CaptionField key={cover.id} page={cover} label="couverture" />
          ) : (
            <p className="text-xs text-zinc-500">
              Pas d&apos;image à part : la première page sert de couverture, et la dernière de dos.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <label className={`${smallButton} cursor-pointer`}>
              {busy === "cover" ? "Envoi…" : cover ? "Changer la couverture" : "Ajouter une couverture"}
              <input
                type="file"
                accept="image/*"
                disabled={busy !== null}
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (!file) return;
                  void run(
                    "cover",
                    async () => {
                      await sendPage(await prepareImage(file), { bookId: id, isCover: true });
                      router.refresh();
                      return null;
                    },
                    "Couverture enregistrée.",
                  );
                }}
              />
            </label>
            {cover ? (
              <button
                type="button"
                disabled={busy !== null}
                className="text-sm text-red-600 hover:underline disabled:opacity-50 dark:text-red-400"
                onClick={() => {
                  if (!window.confirm("Retirer cette couverture ? La première page la remplacera.")) return;
                  void run("cover", async () => (await deletePage(cover.id)).error, "Couverture retirée.");
                }}
              >
                Retirer
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4 border-t border-zinc-100 pt-4 dark:border-zinc-800">
        {inMenu ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">Dans le menu du site ✓</p>
        ) : (
          <button
            type="button"
            disabled={busy !== null}
            className={smallButton}
            onClick={() =>
              void run("menu", async () => (await addSketchbookToMenu(id)).error, "Ajouté au menu du site.")
            }
          >
            {busy === "menu" ? "Ajout…" : "Ajouter au menu du site"}
          </button>
        )}
        <button
          type="button"
          disabled={busy !== null}
          className="text-sm text-red-600 hover:underline disabled:opacity-50 dark:text-red-400"
          onClick={async () => {
            const confirmed = window.confirm(
              `Supprimer définitivement « ${title} » et toutes ses pages, originaux compris ?`,
            );
            if (!confirmed) return;
            if (await run("delete", async () => (await deleteSketchbook(id)).error, "")) {
              router.push("/admin/sketchbook");
            }
          }}
        >
          {busy === "delete" ? "Suppression…" : "Supprimer le carnet"}
        </button>
      </div>

      {message ? (
        <p
          role={message.isError ? "alert" : "status"}
          className={`text-sm ${message.isError ? "text-red-600 dark:text-red-400" : "text-green-700 dark:text-green-400"}`}
        >
          {message.text}
        </p>
      ) : null}
    </section>
  );
}
