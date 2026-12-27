"use client";

import { useState, useTransition } from "react";
import { deletePage, reorderPages, saveCaption } from "../actions";

export type AdminPage = { id: number; thumbnailUrl: string; caption: string };

export function CaptionField({ page, label }: { page: AdminPage; label: string }) {
  const [saved, setSaved] = useState(page.caption);
  const [status, setStatus] = useState<string | null>(null);

  async function save(value: string) {
    const caption = value.trim();
    if (caption === saved) return;
    setStatus("Enregistrement…");
    try {
      const { error } = await saveCaption(page.id, caption);
      if (!error) setSaved(caption);
      setStatus(error ?? "Enregistrée");
    } catch {
      setStatus("Non enregistrée : vérifie ta connexion.");
    }
  }

  return (
    <div>
      <textarea
        rows={2}
        maxLength={500}
        defaultValue={page.caption}
        placeholder="Légende (facultatif)"
        aria-label={`Légende, ${label}`}
        onChange={() => setStatus(null)}
        onBlur={(event) => void save(event.target.value)}
        className="w-full resize-none border border-zinc-200 px-2 py-1 text-xs focus:border-black focus:outline-none dark:border-zinc-700 dark:focus:border-zinc-100"
      />
      <p aria-live="polite" className="min-h-4 text-[11px] text-zinc-500">
        {status}
      </p>
    </div>
  );
}

export function PagesGrid({ bookId, pages }: { bookId: number; pages: AdminPage[] }) {
  const [order, setOrder] = useState(pages);
  const [received, setReceived] = useState(pages);
  const [draggedId, setDraggedId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Nouvelles pages reçues du serveur (import, suppression) : elles
  // remplacent l'ordre local, sauf en plein glisser-déposer.
  if (pages !== received && draggedId === null) {
    setReceived(pages);
    setOrder(pages);
  }

  function move(list: AdminPage[], id: number, target: number): AdminPage[] {
    const from = list.findIndex((page) => page.id === id);
    if (from === -1 || target < 0 || target >= list.length || from === target) return list;
    const next = [...list];
    const [page] = next.splice(from, 1);
    next.splice(target, 0, page);
    return next;
  }

  function save(next: AdminPage[]) {
    if (next.every((page, index) => page.id === received[index]?.id)) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await reorderPages(bookId, next.map((page) => page.id));
        if (!result.error) return;
        setError(`Ordre non enregistré : ${result.error}`);
      } catch {
        setError("Ordre non enregistré : vérifie ta connexion puis réessaie.");
      }
      setOrder(received);
    });
  }

  function step(id: number, delta: number) {
    const index = order.findIndex((page) => page.id === id);
    const next = move(order, id, index + delta);
    setOrder(next);
    save(next);
  }

  function remove(page: AdminPage, number: number) {
    if (!window.confirm(`Supprimer définitivement la page ${number} ?`)) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await deletePage(page.id);
        if (result.error) setError(`Page non supprimée : ${result.error}`);
      } catch {
        setError("Page non supprimée : vérifie ta connexion puis réessaie.");
      }
    });
  }

  if (order.length === 0) {
    return <p className="mt-4 text-sm text-zinc-500">Aucune page pour l&apos;instant.</p>;
  }

  return (
    <>
      <p className="mt-1 text-xs text-zinc-500">
        Fais glisser une page pour la déplacer (flèches sur téléphone).
        <span aria-live="polite">{pending ? " Enregistrement…" : ""}</span>
      </p>
      {error ? (
        <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
      <ol
        // Lâcher entre deux vignettes compte aussi.
        onDragOver={(event) => {
          if (draggedId !== null) event.preventDefault();
        }}
        onDrop={(event) => event.preventDefault()}
        className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5"
      >
        {order.map((page, index) => (
          <li
            key={page.id}
            onDragOver={(event) => {
              if (draggedId === null) return;
              event.preventDefault();
              if (draggedId !== page.id) setOrder((list) => move(list, draggedId, index));
            }}
            className={`flex flex-col gap-2 border border-zinc-200 bg-white p-2 dark:border-zinc-800 dark:bg-zinc-900 ${
              draggedId === page.id ? "opacity-40" : ""
            }`}
          >
            <div
              draggable
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", String(page.id));
                setDraggedId(page.id);
              }}
              onDragEnd={(event) => {
                setDraggedId(null);
                // Lâchée hors de la grille ou Échap : on remet l'ordre.
                if (event.dataTransfer.dropEffect === "none") setOrder(received);
                else save(order);
              }}
              className="flex h-44 cursor-grab items-center justify-center bg-zinc-50 active:cursor-grabbing dark:bg-zinc-950"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={page.thumbnailUrl}
                alt={`Page ${index + 1}`}
                loading="lazy"
                draggable={false}
                className="max-h-full max-w-full object-contain"
              />
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium tabular-nums">{index + 1}</span>
              <span className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label={`Avancer la page ${index + 1}`}
                  disabled={index === 0 || pending}
                  onClick={() => step(page.id, -1)}
                  className="px-2 py-1 disabled:opacity-20"
                >
                  ←
                </button>
                <button
                  type="button"
                  aria-label={`Reculer la page ${index + 1}`}
                  disabled={index === order.length - 1 || pending}
                  onClick={() => step(page.id, 1)}
                  className="px-2 py-1 disabled:opacity-20"
                >
                  →
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => remove(page, index + 1)}
                  className="px-1 py-1 text-red-600 hover:underline disabled:opacity-50 dark:text-red-400"
                >
                  Supprimer
                </button>
              </span>
            </div>
            <CaptionField page={page} label={`page ${index + 1}`} />
          </li>
        ))}
      </ol>
    </>
  );
}
