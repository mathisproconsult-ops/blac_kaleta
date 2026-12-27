import type { FlipPoint, PageFlip } from "page-flip/dist/js/page-flip.module.js";
import type { SketchbookPage } from "@/lib/sketchbook-shared";

// Pilote de StPageFlip pour le sketchbook. La bibliothèque déplace elle-même
// ses éléments dans la page : tout son contenu est donc créé ici, hors de
// React, dans un conteneur dédié.
//
// Les gestes (souris et doigt) sont gérés ici plutôt que par la bibliothèque :
// la sienne attend 250 ms avant de suivre le doigt et reste bloquée quand le
// navigateur reprend la main pour faire défiler la page.

export type FlipBook = {
  next(): void;
  previous(): void;
  goTo(pageIndex: number): void;
  destroy(): void;
};

type Options = {
  pages: SketchbookPage[];
  startIndex: number;
  // Copie de la couverture déjà téléchargée par la page.
  coverSrc: string | null;
  onChange(visiblePages: number[]): void;
};

// En dessous de cette largeur, une seule page à la fois.
export const DOUBLE_PAGE_MIN_WIDTH = 700;
const FLIPPING_TIME = 900;
const DRAG_START_DISTANCE = 8;
const SWIPE_MIN_DISTANCE = 24;
const SWIPE_MAX_DURATION = 350;

// Format de la majorité des pages : une couverture au format différent ne
// doit pas déformer le livre.
export function bookRatio(pages: SketchbookPage[]): number {
  const ratios = pages.map((page) => page.width / page.height).sort((a, b) => a - b);
  return ratios[Math.floor(ratios.length / 2)] || 0.7;
}

// Plus petite version suffisante pour la taille affichée. Densité plafonnée à
// 2 : au-delà, la différence ne se voit pas mais le poids double.
function pickSource(page: SketchbookPage, cssWidth: number): { src: string; width: number } {
  const needed = cssWidth * Math.min(window.devicePixelRatio || 1, 2) * 0.85;
  const isLandscape = page.width > page.height;
  const thumbnailWidth = isLandscape ? 720 : (720 * page.width) / page.height;
  if (thumbnailWidth >= needed) return { src: page.thumbnailUrl, width: thumbnailWidth };
  if (page.width >= needed) return { src: page.url, width: page.width };
  return { src: page.highQualityUrl, width: page.highQualityWidth };
}

export async function createFlipBook(host: HTMLElement, options: Options): Promise<FlipBook> {
  const { PageFlip: PageFlipClass } = await import("page-flip/dist/js/page-flip.module.js");
  const { pages, onChange } = options;

  // Le dos doit rester seul sur la dernière double page : avec un nombre
  // impair de pages, une page blanche est glissée juste avant, comme dans un
  // vrai cahier.
  const leaves: (number | null)[] = pages.map((_, index) => index);
  if (leaves.length % 2 === 1) leaves.splice(leaves.length - 1, 0, null);

  const images: (HTMLImageElement | null)[] = [];
  const elements = leaves.map((pageIndex) => {
    const leaf = document.createElement("div");
    leaf.className = "sketchbook-leaf";
    leaf.dataset.density = "soft";
    let image: HTMLImageElement | null = null;
    if (pageIndex !== null) {
      image = document.createElement("img");
      image.alt = "";
      image.draggable = false;
      image.decoding = "async";
      leaf.append(image);
    }
    images.push(image);
    return leaf;
  });

  const block = document.createElement("div");
  host.append(block);

  const ratio = bookRatio(pages);
  let flip: PageFlip;
  try {
    flip = new PageFlipClass(block, {
      width: Math.round(1000 * ratio),
      height: 1000,
      size: "stretch",
      minWidth: DOUBLE_PAGE_MIN_WIDTH / 2,
      maxWidth: 3000,
      minHeight: 100,
      maxHeight: 4000,
      autoSize: false,
      showCover: true,
      usePortrait: true,
      flippingTime: FLIPPING_TIME,
      maxShadowOpacity: 0.45,
      startPage: Math.max(0, leaves.indexOf(options.startIndex)),
      useMouseEvents: false,
    });
    flip.loadFromHTML(elements);
  } catch (error) {
    block.remove();
    throw error;
  }
  block.style.minWidth = "0";
  block.style.minHeight = "0";

  const ui = flip.getUI();
  const surface = ui.getDistElement();
  const render = flip.getRender();
  const controller = flip.getFlipController();

  // La bibliothèque redessine 60 fois par seconde même livre au repos :
  // on ne la laisse travailler que lorsqu'il se passe quelque chose.
  let drawUntil = performance.now() + 1000;
  const draw = render.render.bind(render);
  render.render = (time) => {
    if (render.animation !== null || flip.getState() !== "read" || time < drawUntil) draw(time);
    else render.timer = time;
  };
  const wake = () => {
    drawUntil = performance.now() + 500;
  };

  const isDouble = () => flip.getOrientation() === "landscape";

  function visibleLeaves(first: number): number[] {
    if (!isDouble() || first === 0 || first === leaves.length - 1) return [first];
    return [first, first + 1];
  }

  // Charge les pages visibles et leurs voisines immédiates ; libère la
  // mémoire des pages lointaines (elles restent dans le cache du navigateur).
  const loadedWidths = new Map<number, number>();
  function loadAround(first: number) {
    const reach = isDouble() ? 2 : 1;
    const visible = visibleLeaves(first);
    const from = visible[0] - reach;
    const to = visible[visible.length - 1] + reach;
    const cssWidth = flip.getBoundsRect().pageWidth;
    images.forEach((image, leaf) => {
      const pageIndex = leaves[leaf];
      if (!image || pageIndex === null) return;
      if (leaf >= from && leaf <= to) {
        const { src, width } = pickSource(pages[pageIndex], cssWidth);
        const loaded = loadedWidths.get(leaf) ?? 0;
        if (loaded === 0 && pageIndex === 0 && options.coverSrc) {
          image.src = options.coverSrc;
          loadedWidths.set(leaf, width);
        } else if (loaded < width) {
          image.src = src;
          loadedWidths.set(leaf, width);
        }
      } else if (loadedWidths.has(leaf) && (leaf < from - 4 || leaf > to + 4)) {
        image.removeAttribute("src");
        loadedWidths.delete(leaf);
      }
    });
  }

  // Livre fermé : la couverture (ou le dos) est seule sur sa moitié de
  // double page, on la recentre.
  function centerFor(leaf: number) {
    let shift = 0;
    if (isDouble()) {
      const half = flip.getBoundsRect().pageWidth / 2;
      if (leaf === 0) shift = -half;
      else if (leaf === leaves.length - 1) shift = half;
    }
    host.style.transform = shift ? `translateX(${shift}px)` : "";
  }

  function report() {
    const first = flip.getCurrentPageIndex();
    wake();
    loadAround(first);
    centerFor(first);
    onChange(
      visibleLeaves(first)
        .map((leaf) => leaves[leaf])
        .filter((pageIndex): pageIndex is number => pageIndex !== null),
    );
  }

  // Avant un feuilletage : la page d'arrivée est préparée et le livre se
  // recentre pendant que la page tourne.
  function prepareTurn(step: 1 | -1) {
    const first = flip.getCurrentPageIndex();
    const visible = visibleLeaves(first);
    const target = step > 0 ? visible[visible.length - 1] + 1 : first - (isDouble() ? 2 : 1);
    const leaf = Math.min(Math.max(target, 0), leaves.length - 1);
    wake();
    loadAround(leaf);
    centerFor(leaf);
  }

  function canTurn(step: 1 | -1): boolean {
    const first = flip.getCurrentPageIndex();
    return step > 0 ? first < leaves.length - 1 : first > 0;
  }

  function turn(step: 1 | -1, corner: "top" | "bottom" = "bottom") {
    // Un second appui pendant l'animation termine la page en cours d'abord.
    render.finishAnimation();
    if (!canTurn(step)) return;
    prepareTurn(step);
    if (step > 0) flip.flipNext(corner);
    else flip.flipPrev(corner);
  }

  flip.on("flip", report);
  flip.on("changeOrientation", report);

  // ---- Gestes -------------------------------------------------------------

  type Drag = {
    pointerId: number;
    startX: number;
    startY: number;
    startedAt: number;
    // Sens du feuilletage, une fois le geste reconnu comme horizontal.
    step: 1 | -1 | 0;
    edge: FlipPoint;
    gain: number;
  };
  let drag: Drag | null = null;

  // Page agrandie par pincement : le doigt sert à se déplacer dedans.
  const viewport = window.visualViewport;
  const isZoomed = () => (viewport?.scale ?? 1) > 1.05;
  const onZoom = () => {
    host.style.touchAction = isZoomed() ? "auto" : "";
  };

  function toBook(event: PointerEvent): FlipPoint {
    const box = surface.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  // Zone réellement occupée par le livre dans son conteneur.
  function pageArea() {
    const rect = flip.getBoundsRect();
    const left = isDouble() ? rect.left : rect.left + rect.pageWidth;
    return { left, right: rect.left + rect.width, top: rect.top, bottom: rect.top + rect.height };
  }

  type DragEnd = Pick<PointerEvent, "pointerId" | "clientX" | "timeStamp">;

  function endDrag(event: DragEnd, cancelled: boolean) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const { step, startX, startedAt } = drag;
    drag = null;
    if (step === 0) return;
    const calculation = controller.getCalculation();
    if (!calculation) return;

    const { pageWidth, height } = flip.getBoundsRect();
    const distance = (startX - event.clientX) * step;
    const isSwipe =
      event.timeStamp - startedAt < SWIPE_MAX_DURATION && distance > SWIPE_MIN_DISTANCE;
    const turned = !cancelled && (isSwipe || distance > pageWidth * 0.3);
    if (!turned) centerFor(flip.getCurrentPageIndex());
    controller.animateFlippingTo(
      calculation.getPosition(),
      { x: turned ? -pageWidth : pageWidth, y: calculation.getCorner() === "bottom" ? height : 0 },
      turned,
    );
  }

  function onPointerDown(event: PointerEvent) {
    if (!event.isPrimary) {
      // Second doigt : c'est un pincement, on repose la page.
      if (drag) {
        const { pointerId } = drag;
        endDrag({ pointerId, clientX: event.clientX, timeStamp: event.timeStamp }, true);
      }
      return;
    }
    if (event.button !== 0 || isZoomed()) return;
    drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startedAt: event.timeStamp,
      step: 0,
      edge: { x: 0, y: 0 },
      gain: 1,
    };
  }

  function onPointerMove(event: PointerEvent) {
    if (!drag) {
      // Survol à la souris : le coin de la page se soulève.
      if (event.pointerType === "mouse" && !isZoomed()) {
        wake();
        flip.userMove(toBook(event), false);
      }
      return;
    }
    if (event.pointerId !== drag.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;

    if (drag.step === 0) {
      if (Math.abs(dx) < DRAG_START_DISTANCE || Math.abs(dx) < Math.abs(dy)) return;
      const step = dx < 0 ? 1 : -1;
      render.finishAnimation();
      if (!canTurn(step)) {
        drag = null;
        return;
      }
      prepareTurn(step);
      const area = pageArea();
      const point = toBook(event);
      const y = Math.min(Math.max(point.y, area.top + 2), area.bottom - 2);
      // La page est prise par son bord, quel que soit l'endroit touché.
      drag.edge = { x: step > 0 ? area.right - 2 : area.left + 2, y };
      // Page simple vers l'avant : la feuille parcourt deux largeurs pour
      // sortir de l'écran pendant que le doigt n'en parcourt qu'une.
      drag.gain = !isDouble() && step > 0 ? 2 : 1;
      if (!controller.start(drag.edge)) {
        drag = null;
        centerFor(flip.getCurrentPageIndex());
        return;
      }
      drag.step = step;
      host.setPointerCapture?.(event.pointerId);
    }

    const area = pageArea();
    const y = Math.min(Math.max(toBook(event).y, area.top + 2), area.bottom - 2);
    wake();
    controller.fold({ x: drag.edge.x + dx * drag.gain, y });
  }

  function onPointerUp(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (drag.step !== 0) {
      endDrag(event, false);
      return;
    }
    const moved = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
    drag = null;
    if (moved > DRAG_START_DISTANCE) return;

    // Simple clic : la moitié droite avance, la gauche recule.
    const point = toBook(event);
    const area = pageArea();
    if (point.y < area.top || point.y > area.bottom) return;
    if (point.x < area.left || point.x > area.right) return;
    const middle = area.left + (area.right - area.left) * (isDouble() ? 0.5 : 0.35);
    turn(point.x < middle ? -1 : 1, point.y < (area.top + area.bottom) / 2 ? "top" : "bottom");
  }

  const onPointerCancel = (event: PointerEvent) => endDrag(event, true);
  const onPointerLeave = (event: PointerEvent) => {
    if (!drag && event.pointerType === "mouse") {
      wake();
      flip.userMove({ x: -1000, y: -1000 }, false);
    }
  };

  host.addEventListener("pointerdown", onPointerDown);
  host.addEventListener("pointermove", onPointerMove);
  host.addEventListener("pointerup", onPointerUp);
  host.addEventListener("pointercancel", onPointerCancel);
  host.addEventListener("pointerleave", onPointerLeave);
  viewport?.addEventListener("resize", onZoom);

  // Passage en plein écran, rotation du téléphone, changement de fenêtre.
  let disposed = false;
  const resizeObserver = new ResizeObserver(() => {
    if (disposed) return;
    wake();
    flip.update();
    report();
  });
  resizeObserver.observe(host);

  report();

  return {
    next: () => turn(1),
    previous: () => turn(-1),
    goTo(pageIndex) {
      const leaf = leaves.indexOf(pageIndex);
      if (leaf === -1 || visibleLeaves(flip.getCurrentPageIndex()).includes(leaf)) return;
      render.finishAnimation();
      wake();
      loadAround(leaf);
      centerFor(leaf);
      flip.flip(leaf, "bottom");
    },
    destroy() {
      disposed = true;
      resizeObserver.disconnect();
      viewport?.removeEventListener("resize", onZoom);
      host.removeEventListener("pointerdown", onPointerDown);
      host.removeEventListener("pointermove", onPointerMove);
      host.removeEventListener("pointerup", onPointerUp);
      host.removeEventListener("pointercancel", onPointerCancel);
      host.removeEventListener("pointerleave", onPointerLeave);
      host.style.transform = "";
      // Oublis de destroy() dans la bibliothèque : sa boucle d'animation et
      // son écouteur de redimensionnement.
      render.render = () => {};
      window.removeEventListener("resize", ui.onResize);
      flip.destroy();
    },
  };
}
