import { PAGE_RENDER_DIMENSION, PAGE_RENDER_QUALITY } from "@/lib/sketchbook-shared";

// Lecture du PDF et préparation des images, entièrement dans le navigateur de
// l'admin : le fichier d'origine n'est jamais envoyé.

export type PageSource = {
  key: string;
  name: string;
  total: number;
  // Une page à la fois (numérotées à partir de 1).
  render(page: number): Promise<Blob>;
  close(): void;
};

const MAX_PDF_BYTES = 600 * 1024 * 1024;

function toJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("mémoire insuffisante"))),
      "image/jpeg",
      PAGE_RENDER_QUALITY,
    );
  });
}

async function openDocument(data: ArrayBuffer) {
  // Chargé seulement au moment d'importer. Version "legacy" : compatible
  // avec les navigateurs un peu anciens.
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
  return pdfjs.getDocument({
    data,
    // Décodeurs des scans JPEG 2000 / JBIG2, profils de couleur et polices de
    // remplacement (voir public/pdfjs).
    wasmUrl: "/pdfjs/wasm/",
    iccUrl: "/pdfjs/iccs/",
    standardFontDataUrl: "/pdfjs/standard_fonts/",
  }).promise;
}

export async function openPdf(file: File): Promise<PageSource> {
  if (file.size > MAX_PDF_BYTES) {
    throw new Error(
      `Ce PDF est trop lourd (${Math.round(file.size / 1024 / 1024)} Mo, 600 Mo maximum). Compresse-le, ou importe ses pages en images.`,
    );
  }

  let pdf: Awaited<ReturnType<typeof openDocument>>;
  try {
    pdf = await openDocument(await file.arrayBuffer());
  } catch (error) {
    console.error("openPdf", error);
    const name = error instanceof Error ? error.name : "";
    if (name === "PasswordException") {
      throw new Error("Ce PDF est protégé par un mot de passe : enregistre-en une copie sans mot de passe.");
    }
    if (name === "InvalidPDFException") {
      throw new Error("Ce fichier n'est pas un PDF valide, ou il est abîmé. Essaie de l'exporter à nouveau.");
    }
    throw new Error(
      "Ce PDF n'a pas pu être ouvert dans ce navigateur. Réessaie, ou importe ses pages en images.",
    );
  }

  return {
    // Empreinte interne du PDF + taille : reconnaît le même fichier lors
    // d'une reprise, même renommé.
    key: `pdf:${pdf.fingerprints[0]}:${file.size}`,
    name: file.name,
    total: pdf.numPages,
    async render(number) {
      const page = await pdf.getPage(number);
      const natural = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({
        scale: PAGE_RENDER_DIMENSION / Math.max(natural.width, natural.height),
      });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      try {
        await page.render({ canvas, viewport }).promise;
        return await toJpeg(canvas);
      } finally {
        page.cleanup();
        // Rend la mémoire tout de suite (Safari la garde sinon).
        canvas.width = 0;
        canvas.height = 0;
      }
    },
    close: () => void pdf.loadingTask.destroy(),
  };
}

// Plan B, et couverture : une image déjà raisonnable part telle quelle, les
// autres sont ramenées à la même taille que les pages de PDF.
const KEPT_TYPES = ["image/jpeg", "image/png", "image/webp"];
const KEPT_MAX_BYTES = 6 * 1024 * 1024;

export async function prepareImage(file: File): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(
      `« ${file.name} » n'est pas lisible par ce navigateur : enregistre l'image en JPG ou en PNG.`,
    );
  }
  try {
    const longest = Math.max(bitmap.width, bitmap.height);
    if (
      KEPT_TYPES.includes(file.type) &&
      file.size <= KEPT_MAX_BYTES &&
      longest <= PAGE_RENDER_DIMENSION
    ) {
      return file;
    }
    const scale = Math.min(1, PAGE_RENDER_DIMENSION / longest);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("mémoire insuffisante");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    try {
      return await toJpeg(canvas);
    } finally {
      canvas.width = 0;
    }
  } finally {
    bitmap.close();
  }
}

export async function openImages(files: File[]): Promise<PageSource> {
  // Ordre naturel des noms : page2 avant page10.
  const sorted = [...files].sort((a, b) =>
    a.name.localeCompare(b.name, "fr", { numeric: true, sensitivity: "base" }),
  );
  const list = sorted.map((file) => `${file.name}:${file.size}:${file.lastModified}`).join("|");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(list));
  const hash = [...new Uint8Array(digest)]
    .slice(0, 16)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return {
    key: `images:${hash}`,
    name: sorted.length === 1 ? sorted[0].name : `${sorted.length} images`,
    total: sorted.length,
    render: (page) => prepareImage(sorted[page - 1]),
    close: () => {},
  };
}
