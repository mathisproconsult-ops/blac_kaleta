"use client";

import { useState, useTransition } from "react";
import { setPageVisibility } from "./visibility-actions";

export function PageVisibilityToggle({
  path,
  title,
  hidden,
  references,
}: {
  path: string;
  title: string;
  hidden: boolean;
  // Entrées de menu, liens et popups qui mènent à cette page.
  references: string[];
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function toggle() {
    if (!hidden && references.length > 0) {
      const list = references.map((reference) => `• ${reference}`).join("\n");
      const confirmed = window.confirm(
        `Attention, « ${title} » est utilisée ici :\n\n${list}\n\n` +
          "Les liens du menu et du pied de page disparaîtront automatiquement (et reviendront si tu rends la page visible). " +
          "En revanche, le bouton d'une popup mènerait à une page introuvable : pense à la modifier ou à la désactiver.\n\n" +
          "Masquer la page quand même ?",
      );
      if (!confirmed) return;
    }
    setError(null);
    startTransition(async () => {
      try {
        const result = await setPageVisibility(path, hidden);
        setError(result.error);
      } catch {
        setError("Le changement n'a pas pu être enregistré. Vérifie ta connexion puis réessaie.");
      }
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        role="switch"
        aria-checked={!hidden}
        aria-label={`Visibilité de la page ${title}`}
        disabled={pending}
        onClick={toggle}
        className="flex items-center gap-2 text-sm disabled:cursor-not-allowed disabled:opacity-50"
      >
        <span
          className={`relative h-5 w-9 flex-none rounded-full transition-colors ${
            hidden ? "bg-zinc-300 dark:bg-zinc-700" : "bg-[#3a6b3a]"
          }`}
        >
          <span
            className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${
              hidden ? "" : "translate-x-4"
            }`}
          />
        </span>
        <span className="w-16 text-left">{pending ? "…" : hidden ? "Masquée" : "Visible"}</span>
      </button>
      {error ? (
        <p role="alert" className="max-w-xs text-right text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
    </div>
  );
}
