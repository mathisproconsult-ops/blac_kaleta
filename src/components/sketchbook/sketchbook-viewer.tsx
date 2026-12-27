"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ProtectedImage } from "@/components/protected-image";
import type { SketchbookPage } from "@/lib/sketchbook-shared";
import { bookRatio, createFlipBook, type FlipBook } from "./flip-book";
import "./sketchbook.css";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribeToReducedMotion(callback: () => void) {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

function sourceSet(page: SketchbookPage): string {
  const thumbnailWidth = Math.round(
    page.width > page.height ? 720 : (720 * page.width) / page.height,
  );
  return `${page.thumbnailUrl} ${thumbnailWidth}w, ${page.url} ${page.width}w, ${page.highQualityUrl} ${page.highQualityWidth}w`;
}

const buttonClass =
  "flex h-11 min-w-11 items-center justify-center border border-current px-3 text-sm transition-opacity hover:opacity-70 disabled:opacity-25";

export function SketchbookViewer({ title, pages }: { title: string; pages: SketchbookPage[] }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const coverRef = useRef<HTMLImageElement>(null);
  const bookRef = useRef<FlipBook | null>(null);

  const reducedMotion = useSyncExternalStore(
    subscribeToReducedMotion,
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => false,
  );
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [visible, setVisible] = useState<number[]>([0]);
  const visibleRef = useRef(visible);
  const [full, setFull] = useState(false);

  const asList = reducedMotion || failed || pages.length < 2;
  const isFull = full && !asList;

  // Le rafraîchissement automatique de la page renvoie de nouveaux objets au
  // contenu identique : le livre n'est reconstruit que si une page change.
  const pagesKey = pages.map((page) => page.url).join("|");
  const pagesRef = useRef(pages);
  useEffect(() => {
    pagesRef.current = pages;
  }, [pages]);

  useEffect(() => {
    const host = hostRef.current;
    // matchMedia relu ici : au tout premier affichage, React reprend encore
    // la version du serveur, qui ne connaît pas ce réglage.
    if (asList || !host || window.matchMedia(REDUCED_MOTION).matches) return;
    let cancelled = false;
    let book: FlipBook | null = null;

    createFlipBook(host, {
      pages: pagesRef.current,
      startIndex: Math.min(visibleRef.current[0] ?? 0, pagesRef.current.length - 1),
      coverSrc: coverRef.current?.currentSrc || null,
      onChange(next) {
        if (cancelled) return;
        visibleRef.current = next;
        setVisible(next);
      },
    })
      .then((created) => {
        if (cancelled) {
          created.destroy();
          return;
        }
        book = created;
        bookRef.current = created;
        setReady(true);
      })
      .catch((error) => {
        console.error("Sketchbook : feuilletage indisponible", error);
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
      bookRef.current = null;
      book?.destroy();
      setReady(false);
    };
  }, [asList, pagesKey]);

  const closeFull = useCallback(() => {
    setFull(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }, []);

  function openFull() {
    setFull(true);
    // Absent sur iPhone : le livre occupe alors toute la fenêtre du
    // navigateur, sans le mode plein écran du système.
    void rootRef.current?.requestFullscreen?.().catch(() => {});
  }

  useEffect(() => {
    if (!isFull) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) setFull(false);
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, [isFull]);

  useEffect(() => {
    if (asList) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest?.("input, textarea, select, [contenteditable=true]")) return;
      const book = bookRef.current;
      if (event.key === "Escape") closeFull();
      else if (!book) return;
      else if (event.key === "ArrowRight") book.next();
      else if (event.key === "ArrowLeft") book.previous();
      else if (event.key === "Home") book.goTo(0);
      else if (event.key === "End") book.goTo(pagesRef.current.length - 1);
      else return;
      if (event.key !== "Escape") event.preventDefault();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [asList, closeFull]);

  const ratio = bookRatio(pages);
  const cover = pages[0];
  const first = visible[0] ?? 0;
  const last = visible[visible.length - 1] ?? 0;

  return (
    <div
      ref={rootRef}
      className={isFull ? "sketchbook-full" : "mt-8"}
      style={
        { "--page-ratio": ratio, "--spread-ratio": ratio * 2 } as React.CSSProperties
      }
      onContextMenu={(event) => event.preventDefault()}
    >
      {!asList ? (
        <>
          <div className={isFull ? "flex min-h-0 flex-1" : "[container:sketchbook/inline-size]"}>
            <div
              className="sketchbook-stage relative w-full"
              role="group"
              aria-roledescription="livre"
              aria-label={title}
            >
              {!ready ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  ref={coverRef}
                  src={cover.url}
                  srcSet={sourceSet(cover)}
                  sizes="(min-width: 760px) min(45vw, 50svh), 92vw"
                  alt={title}
                  fetchPriority="high"
                  draggable={false}
                  className="pointer-events-none absolute inset-0 h-full w-full select-none object-contain"
                />
              ) : null}
              <div ref={hostRef} className="sketchbook-host" />
            </div>
          </div>

          <div className="mt-5 flex flex-none items-center justify-center gap-3">
            <button
              type="button"
              className={buttonClass}
              aria-label="Page précédente"
              disabled={!ready || first === 0}
              onClick={() => bookRef.current?.previous()}
            >
              <span aria-hidden="true" data-no-translate>
                ←
              </span>
            </button>
            <p
              data-no-translate
              data-testid="compteur"
              aria-live="polite"
              className="min-w-28 text-center text-sm tabular-nums"
            >
              {first === last ? first + 1 : `${first + 1} – ${last + 1}`} / {pages.length}
            </p>
            <button
              type="button"
              className={buttonClass}
              aria-label="Page suivante"
              disabled={!ready || last === pages.length - 1}
              onClick={() => bookRef.current?.next()}
            >
              <span aria-hidden="true" data-no-translate>
                →
              </span>
            </button>
            <button
              type="button"
              className={buttonClass}
              onClick={isFull ? closeFull : openFull}
            >
              {/* Les deux libellés restent dans la page : la traduction du
                  site ne parcourt que les textes présents à l'ouverture. */}
              <span hidden={isFull}>Plein écran</span>
              <span hidden={!isFull}>Fermer</span>
            </button>
          </div>
        </>
      ) : null}

      {/* Une seule liste pour les deux présentations : légendes sous le livre,
          ou pages à faire défiler. Toutes les légendes sont dans la page dès
          l'ouverture, donc traduites avec le reste. */}
      <ol className={asList ? "mx-auto flex max-w-3xl flex-col gap-10" : "mt-4 flex-none"}>
        {pages.map((page, index) => (
          <li
            key={page.id}
            hidden={!asList && !(page.caption && visible.includes(index))}
            className={asList ? "" : "mx-auto max-w-2xl text-center"}
          >
            {asList ? (
              <ProtectedImage
                src={page.url}
                alt={`${title} — ${index + 1}/${pages.length}`}
                width={page.width}
                height={page.height}
                priority={index === 0}
                className="h-auto w-full"
              />
            ) : null}
            {page.caption ? (
              <p className={`text-sm ${asList ? "mt-3" : "mt-1"}`}>{page.caption}</p>
            ) : null}
          </li>
        ))}
      </ol>

      {/* Navigateur sans JavaScript : liste simple. */}
      <noscript>
        {pages.slice(1).map((page) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={page.id}
            src={page.url}
            alt=""
            loading="lazy"
            width={page.width}
            height={page.height}
            className="pointer-events-none mx-auto mt-6 h-auto w-full max-w-3xl"
          />
        ))}
      </noscript>
    </div>
  );
}
