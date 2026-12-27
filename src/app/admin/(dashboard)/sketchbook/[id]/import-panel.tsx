"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { MAX_SKETCHBOOK_PAGES } from "@/lib/sketchbook-shared";
import { finishImport, startImport } from "../actions";
import { openImages, openPdf, type PageSource } from "../read-pdf";
import { sendPage } from "../send-page";

// Une page est convertie pendant que les deux précédentes sont envoyées et
// filigranées.
const MAX_SENDING = 2;

type Progress = { name: string; done: number; total: number; remainingSeconds: number | null };
type Phase = "idle" | "opening" | "running" | "stopping";

export type PendingImport = { name: string; total: number; done: number };

function formatRemaining(seconds: number): string {
  if (seconds < 60) return "moins d'une minute";
  const minutes = Math.ceil(seconds / 60);
  return `environ ${minutes} minute${minutes > 1 ? "s" : ""}`;
}

export function ImportPanel({
  bookId,
  pendingImport,
}: {
  bookId: number;
  pendingImport: PendingImport | null;
}) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failedPages, setFailedPages] = useState<number[]>([]);
  const [success, setSuccess] = useState<string | null>(null);
  // Dernier fichier choisi : la reprise se fait sans le sélectionner à
  // nouveau tant que la page reste ouverte.
  const [lastFiles, setLastFiles] = useState<{ kind: "pdf" | "images"; files: File[] } | null>(null);
  const stopRef = useRef(false);
  const busy = phase !== "idle";

  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  // Quitter la page par le menu du dashboard interrompt l'import.
  useEffect(
    () => () => {
      stopRef.current = true;
    },
    [],
  );

  async function run(kind: "pdf" | "images", files: File[]) {
    stopRef.current = false;
    setLastFiles({ kind, files });
    setPhase("opening");
    setProgress(null);
    setError(null);
    setSuccess(null);
    setFailedPages([]);

    let source: PageSource | null = null;
    try {
      source = kind === "pdf" ? await openPdf(files[0]) : await openImages(files);
      const started = await startImport(bookId, {
        key: source.key,
        name: source.name,
        total: source.total,
      });
      if (started.error !== null) throw new Error(started.error);
      setPhase("running");
      await importPages(source, new Set(started.done));
    } catch (caught) {
      console.error("sketchbook import", caught);
      setError(caught instanceof Error ? caught.message : "L'import a échoué.");
    } finally {
      source?.close();
      setPhase("idle");
      router.refresh();
    }
  }

  async function importPages(source: PageSource, alreadyDone: Set<number>) {
    const { total, name } = source;
    const startedAt = performance.now();
    const unreadable: number[] = [];
    let sent = 0;
    let sendError: unknown = null;
    const isStopped = () => stopRef.current || sendError !== null;

    const report = () => {
      const left = total - alreadyDone.size - sent - unreadable.length;
      const average = (performance.now() - startedAt) / 1000 / Math.max(sent, 1);
      setProgress({
        name,
        done: alreadyDone.size + sent,
        total,
        remainingSeconds: sent >= 3 ? average * left : null,
      });
    };
    report();

    const sending = new Set<Promise<void>>();
    for (let page = 1; page <= total && !isStopped(); page++) {
      if (alreadyDone.has(page)) continue;
      let image: Blob;
      try {
        image = await source.render(page);
      } catch (renderError) {
        // Une page illisible n'arrête pas les autres.
        console.error("sketchbook render", page, renderError);
        unreadable.push(page);
        setFailedPages([...unreadable]);
        continue;
      }
      while (sending.size >= MAX_SENDING) await Promise.race(sending);
      if (isStopped()) break;
      const task = sendPage(image, { bookId, importKey: source.key, sourcePage: page }, isStopped)
        .then(() => {
          sent += 1;
          report();
        })
        .catch((caught) => {
          sendError ??= caught;
        })
        .finally(() => sending.delete(task));
      sending.add(task);
    }
    await Promise.all(sending);

    if (sendError) throw sendError;
    if (stopRef.current) return;
    if (sent + alreadyDone.size === 0) {
      throw new Error("Aucune page n'a pu être lue dans ce fichier.");
    }
    const finished = await finishImport(bookId);
    if (finished.error) throw new Error(finished.error);
    setSuccess(
      sent === 0
        ? "Toutes les pages de ce fichier étaient déjà dans le carnet."
        : `Import terminé : ${sent} page${sent > 1 ? "s" : ""} ajoutée${sent > 1 ? "s" : ""}.`,
    );
  }

  function pick(kind: "pdf" | "images", event: React.ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    if (files.length > 0) void run(kind, files);
  }

  const percent = progress ? Math.round((progress.done / progress.total) * 100) : 0;
  const canResume = !busy && lastFiles !== null && progress !== null && progress.done < progress.total && !success;
  const pickerClass =
    "cursor-pointer border border-zinc-300 px-4 py-2 text-sm font-medium hover:bg-zinc-50 focus-within:outline focus-within:outline-2 dark:border-zinc-700 dark:hover:bg-zinc-800";

  return (
    <section className="border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <h2 className="text-sm font-semibold uppercase tracking-wide">Ajouter des pages</h2>
      <p className="mt-1 max-w-2xl text-xs text-zinc-500">
        Le PDF est converti sur ton ordinateur, page par page : le fichier lui-même n&apos;est
        jamais mis en ligne. Les pages s&apos;ajoutent à la suite, {MAX_SKETCHBOOK_PAGES} au maximum
        par carnet.
      </p>

      {!busy && pendingImport && !canResume ? (
        <div className="mt-3 border border-[#e8c9a8] bg-[#fbeee3] p-3 text-sm text-[#7a3e10] dark:border-[#5a3a1c] dark:bg-[#2c1c0f] dark:text-[#e8a870]">
          <p>
            Import interrompu : {pendingImport.done} page{pendingImport.done > 1 ? "s" : ""} sur{" "}
            {pendingImport.total} de « {pendingImport.name} ». Choisis à nouveau le même fichier
            pour continuer : les pages déjà là ne seront pas renvoyées.
          </p>
          <button
            type="button"
            className="mt-2 underline"
            onClick={async () => {
              const result = await finishImport(bookId);
              setError(result.error);
            }}
          >
            Garder le carnet comme il est
          </button>
        </div>
      ) : null}

      {!busy ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {canResume ? (
            <button
              type="button"
              onClick={() => void run(lastFiles.kind, lastFiles.files)}
              className="bg-black px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
            >
              Reprendre l&apos;import
            </button>
          ) : null}
          <label className={pickerClass}>
            Importer un PDF
            <input
              type="file"
              accept="application/pdf,.pdf"
              className="sr-only"
              onChange={(event) => pick("pdf", event)}
            />
          </label>
          <label className={pickerClass}>
            Importer des images
            <input
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              onChange={(event) => pick("images", event)}
            />
          </label>
          <span className="text-xs text-zinc-500">
            Images : une par page, rangées par nom de fichier (page1, page2…).
          </span>
        </div>
      ) : null}

      {phase === "opening" ? <p className="mt-4 text-sm">Lecture du fichier…</p> : null}

      {progress && !success ? (
        <div className="mt-4">
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={progress.total}
            aria-valuenow={progress.done}
            aria-label="Progression de l'import"
            className="h-2 w-full max-w-md bg-zinc-100 dark:bg-zinc-800"
          >
            <div
              className="h-2 bg-black transition-all duration-200 dark:bg-zinc-100"
              style={{ width: `${percent}%` }}
            />
          </div>
          <p className="mt-1 text-xs text-zinc-500">
            {progress.done} / {progress.total} pages ({percent}%)
            {busy && progress.remainingSeconds !== null
              ? ` — encore ${formatRemaining(progress.remainingSeconds)}`
              : ""}
          </p>
        </div>
      ) : null}

      {phase === "running" || phase === "stopping" ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p className="text-xs text-zinc-500">
            Garde cet onglet ouvert et affiché : la conversion se met en pause s&apos;il passe en
            arrière-plan.
          </p>
          <button
            type="button"
            disabled={phase === "stopping"}
            onClick={() => {
              stopRef.current = true;
              setPhase("stopping");
            }}
            className="text-sm underline disabled:opacity-50"
          >
            {phase === "stopping" ? "Arrêt…" : "Arrêter"}
          </button>
        </div>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="mt-4 border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300"
        >
          {error}
          {progress && progress.done > 0
            ? " Les pages déjà importées sont conservées : tu peux reprendre où l'import s'est arrêté."
            : ""}
        </p>
      ) : null}
      {failedPages.length > 0 ? (
        <p
          role="alert"
          className="mt-4 border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300"
        >
          {failedPages.length > 1 ? "Pages illisibles" : "Page illisible"} : {failedPages.join(", ")}.
          Exporte-{failedPages.length > 1 ? "les" : "la"} en image, puis utilise « Importer des
          images » et replace-{failedPages.length > 1 ? "les" : "la"} dans l&apos;ordre ci-dessous.
        </p>
      ) : null}
      {success ? (
        <p
          role="status"
          className="mt-4 border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-700 dark:border-green-800 dark:bg-green-950 dark:text-green-300"
        >
          {success}
        </p>
      ) : null}
    </section>
  );
}
