// Types minimaux de la partie de StPageFlip (page-flip 2.0.7) utilisée par
// components/sketchbook/flip-book.ts : le paquet n'en fournit pas.
declare module "page-flip/dist/js/page-flip.module.js" {
  export type FlipPoint = { x: number; y: number };
  export type FlipState = "read" | "flipping" | "user_fold" | "fold_corner";
  export type FlipRect = {
    left: number;
    top: number;
    width: number;
    height: number;
    pageWidth: number;
  };

  export class PageFlip {
    constructor(element: HTMLElement, settings: Record<string, unknown>);
    loadFromHTML(items: HTMLElement[]): void;
    on(event: string, callback: (event: { data: unknown }) => void): this;
    update(): void;
    destroy(): void;
    turnToPage(page: number): void;
    flip(page: number, corner?: "top" | "bottom"): void;
    flipNext(corner?: "top" | "bottom"): void;
    flipPrev(corner?: "top" | "bottom"): void;
    userMove(position: FlipPoint, isTouch: boolean): void;
    getState(): FlipState;
    getOrientation(): "portrait" | "landscape";
    getCurrentPageIndex(): number;
    getBoundsRect(): FlipRect;
    getUI(): { onResize: () => void; getDistElement(): HTMLElement };
    getRender(): {
      render: (time: number) => void;
      timer: number;
      animation: unknown;
      finishAnimation(): void;
    };
    getFlipController(): {
      start(position: FlipPoint): boolean;
      fold(position: FlipPoint): void;
      getCalculation(): { getPosition(): FlipPoint; getCorner(): "top" | "bottom" } | null;
      animateFlippingTo(from: FlipPoint, to: FlipPoint, isTurned: boolean): void;
    };
  }
}
