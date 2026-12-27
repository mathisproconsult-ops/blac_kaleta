"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Durée d'absence au-delà de laquelle on relit la page au retour du visiteur.
const STALE_AFTER_MS = 10_000;

// Les réglages faits dans le dashboard (page masquée, popup désactivée,
// menu...) doivent s'appliquer même à une page déjà ouverte. Trois cas où le
// navigateur réaffiche une page sans repasser par le serveur :
//
// - bfcache : Safari iOS et Chrome Android restaurent très souvent la page
//   telle quelle au retour arrière (événement pageshow, persisted) — c'est ce
//   qui faisait réapparaître une popup désactivée sur mobile ;
// - retour depuis une autre application ou un autre onglet : la page était
//   seulement en pause, pageshow ne se déclenche pas, visibilitychange si ;
// - retour arrière à l'intérieur du site : Next réutilise le rendu gardé en
//   mémoire (popstate).
//
// router.refresh() relit la page auprès du serveur en conservant l'état de
// l'interface et la position de défilement.
export function PageRefresher() {
  const router = useRouter();

  useEffect(() => {
    let hiddenAt: number | null = null;

    function handlePageShow(event: PageTransitionEvent) {
      if (event.persisted) router.refresh();
    }
    function handleVisibilityChange() {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        return;
      }
      if (hiddenAt !== null && Date.now() - hiddenAt >= STALE_AFTER_MS) router.refresh();
      hiddenAt = null;
    }
    let popTimer: ReturnType<typeof setTimeout> | undefined;
    function handlePopState() {
      // Laisse d'abord Next restaurer la page demandée.
      clearTimeout(popTimer);
      popTimer = setTimeout(() => router.refresh(), 0);
    }

    window.addEventListener("pageshow", handlePageShow);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("popstate", handlePopState);
    return () => {
      clearTimeout(popTimer);
      window.removeEventListener("pageshow", handlePageShow);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("popstate", handlePopState);
    };
  }, [router]);

  return null;
}
