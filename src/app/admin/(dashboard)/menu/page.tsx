import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { HiddenPageBadge } from "@/components/hidden-page-badge";
import { getHiddenPaths } from "@/lib/page-visibility";
import { isHrefHidden } from "@/lib/page-paths";
import { SubmitButton } from "@/components/submit-button";
import {
  createMenuItem,
  deleteMenuItem,
  moveMenuItem,
  updateMenuItem,
} from "./actions";

export const metadata: Metadata = {
  title: "Menu — Admin Blac_Kaleta",
};

export default async function MenuPage() {
  const supabase = await createClient();
  const { data: items, error } = await supabase
    .from("menu_items")
    .select("id, label, href, position")
    .order("position", { ascending: true });

  const menuItems = items ?? [];
  const hiddenPaths = await getHiddenPaths();

  return (
    <div>
      <h1 className="text-2xl font-semibold uppercase tracking-wide">Menu</h1>
      <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
        Ces éléments s&apos;affichent dans la navigation du site public, dans
        cet ordre.
      </p>

      {error ? (
        <p className="mt-4 text-sm text-red-600 dark:text-red-400">
          Erreur de chargement : {error.message}
        </p>
      ) : null}

      <form action={createMenuItem} className="mt-6 flex flex-wrap gap-2">
        <input
          name="label"
          placeholder="Libellé (ex: Boutique)"
          required
          className="border border-zinc-300 px-3 py-2 text-sm focus:border-black focus:outline-none dark:border-zinc-700 dark:focus:border-zinc-100"
        />
        <input
          name="href"
          placeholder="Lien (ex: /boutique)"
          required
          className="border border-zinc-300 px-3 py-2 text-sm focus:border-black focus:outline-none dark:border-zinc-700 dark:focus:border-zinc-100"
        />
        <SubmitButton
          pendingText="Ajout…"
          className="bg-black px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
        >
          + Ajouter
        </SubmitButton>
      </form>

      {menuItems.length === 0 ? (
        <p className="mt-8 text-sm text-zinc-500">Aucun élément de menu.</p>
      ) : (
        <ul className="mt-8 divide-y divide-zinc-100 border-t border-zinc-100 dark:border-zinc-800">
          {menuItems.map((item, index) => (
            <li key={item.id} className="flex flex-wrap items-center gap-3 py-3">
              <form
                action={updateMenuItem.bind(null, item.id)}
                className="flex flex-1 flex-wrap items-center gap-3"
              >
                <div className="flex flex-col">
                  <SubmitButton
                    formAction={moveMenuItem.bind(null, item.id, "up")}
                    disabled={index === 0}
                    aria-label="Monter"
                    className="text-xs text-zinc-500 hover:text-black disabled:opacity-20 dark:hover:text-zinc-100"
                  >
                    ▲
                  </SubmitButton>
                  <SubmitButton
                    formAction={moveMenuItem.bind(null, item.id, "down")}
                    disabled={index === menuItems.length - 1}
                    aria-label="Descendre"
                    className="text-xs text-zinc-500 hover:text-black disabled:opacity-20 dark:hover:text-zinc-100"
                  >
                    ▼
                  </SubmitButton>
                </div>
                <input
                  name="label"
                  defaultValue={item.label}
                  className="flex-1 max-w-[220px] border border-transparent px-2 py-1 text-sm hover:border-zinc-300 focus:border-black focus:outline-none dark:hover:border-zinc-600 dark:focus:border-zinc-100"
                />
                <input
                  name="href"
                  defaultValue={item.href}
                  className="flex-1 max-w-[220px] border border-transparent px-2 py-1 text-sm text-zinc-600 hover:border-zinc-300 focus:border-black focus:outline-none dark:text-zinc-400 dark:hover:border-zinc-600 dark:focus:border-zinc-100"
                />
                {isHrefHidden(item.href, hiddenPaths) ? (
                  <HiddenPageBadge>Page masquée</HiddenPageBadge>
                ) : null}
                <SubmitButton
                  pendingText="Enregistrement…"
                  className="text-sm text-zinc-600 hover:underline dark:text-zinc-400"
                >
                  Enregistrer
                </SubmitButton>
                <SubmitButton
                  formAction={deleteMenuItem.bind(null, item.id)}
                  pendingText="Suppression…"
                  className="text-sm text-red-600 hover:underline dark:text-red-400"
                >
                  Supprimer
                </SubmitButton>
              </form>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
