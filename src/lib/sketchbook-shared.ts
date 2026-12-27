// Constantes et types du sketchbook utilisables côté serveur comme côté
// navigateur (aucun accès à la base ici).

export const SKETCHBOOK_TAG = "sketchbook";

// Plafond par carnet : au-delà, le poids stocké et le temps d'import
// deviennent déraisonnables (un carnet de croquis fait 40 à 120 pages).
export const MAX_SKETCHBOOK_PAGES = 150;

// Plus grand côté de chaque page rendue depuis le PDF, en pixels. Au-dessus
// de la version "haute qualité" affichée en ligne (2200 px par défaut), pour
// que celle-ci puisse toujours être régénérée depuis l'original.
export const PAGE_RENDER_DIMENSION = 3000;
export const PAGE_RENDER_QUALITY = 0.9;

export type SketchbookPage = {
  id: number;
  caption: string;
  url: string;
  thumbnailUrl: string;
  highQualityUrl: string;
  width: number;
  height: number;
  highQualityWidth: number;
  highQualityHeight: number;
};

export function sketchbookPath(slug: string): string {
  return `/sketchbook/${slug}`;
}

// Dossier des fichiers d'un carnet, dans le bucket privé comme dans le public.
export function sketchbookFolder(bookId: number): string {
  return `sketchbooks/${bookId}`;
}

export type AddPageRequest = {
  bookId: number;
  originalPath: string;
  isCover?: boolean;
  importKey?: string;
  sourcePage?: number;
};

export type AddPageResponse =
  | { ok: true; alreadyImported?: boolean }
  // retry : panne passagère, le navigateur peut réessayer tout seul.
  | { ok: false; error: string; retry: boolean };
