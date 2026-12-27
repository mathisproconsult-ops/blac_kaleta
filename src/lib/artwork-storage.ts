import type { createClient } from "@/lib/supabase/server";

type SupabaseClient = Awaited<ReturnType<typeof createClient>>;

export type StoredArtworkImage = {
  path: string;
  url: string;
  originalPath: string | null;
  thumbnailPath: string | null;
  thumbnailUrl: string | null;
  // Dimensions de la copie publique (pas la vignette) : permettent de
  // réserver l'espace exact côté navigateur avant chargement de l'image
  // (attributs width/height), pour éviter un décalage visuel (CLS) — en
  // particulier dans la bannière défilante d'accueil, où chaque image a
  // une largeur intrinsèque différente. Null pour les GIF (non retraités).
  width: number | null;
  height: number | null;
  // Copie haute résolution (réglages Paramètres → Qualité des images),
  // réservée à la fiche produit et à la lightbox. Null pour les GIF, ou si
  // son upload a échoué (la photo reste utilisable avec la copie
  // principale en repli, voir les pages publiques).
  highQualityPath: string | null;
  highQualityUrl: string | null;
  highQualityWidth: number | null;
  highQualityHeight: number | null;
};

// Télécharge le fichier tel qu'envoyé (bucket "media", où atterrissent tous
// les uploads bruts) puis produit la copie publique redimensionnée et
// filigranée dans le bucket "products", en conservant l'original intact
// dans le bucket privé "artwork-originals" (jamais exposé publiquement).
// Produit aussi une vignette plus légère (voir THUMBNAIL_MAX_DIMENSION),
// destinée aux grilles (Boutique, Œuvres récentes) qui n'ont jamais besoin
// de la pleine résolution. Les GIFs animés ne sont pas retraités
// (filigraner/redimensionner image par image est hors scope) : ils
// restent servis tels quels, sans protection ni vignette dédiée.
//
// Partagé entre les produits (destFolder = id du produit) et les entrées
// Photo d'Œuvres récentes (destFolder = "recent-works/{catégorie}") — même
// pipeline de protection partout où une photo d'œuvre est affichée
// publiquement.
export async function protectAndStoreArtworkImage(
  supabase: SupabaseClient,
  destFolder: string,
  sourcePath: string,
  mimeType: string,
): Promise<StoredArtworkImage | null> {
  if (mimeType === "image/gif") {
    const { data } = supabase.storage.from("media").getPublicUrl(sourcePath);
    return {
      path: sourcePath,
      url: data.publicUrl,
      originalPath: null,
      thumbnailPath: null,
      thumbnailUrl: null,
      width: null,
      height: null,
      highQualityPath: null,
      highQualityUrl: null,
      highQualityWidth: null,
      highQualityHeight: null,
    };
  }

  const { data: downloaded, error: downloadError } = await supabase.storage
    .from("media")
    .download(sourcePath);
  if (downloadError || !downloaded) {
    console.error("protectAndStoreArtworkImage download", sourcePath, downloadError);
    return null;
  }

  const originalBuffer = Buffer.from(await downloaded.arrayBuffer());

  let protectedImage;
  let thumbnailImage;
  let hqImage;
  try {
    // Import différé : sharp ne doit être chargé que lors d'un ajout de
    // photo, jamais au simple affichage d'une page qui importe ce fichier
    // pour ses autres actions (liste des produits, etc.).
    const { protectArtworkImage, THUMBNAIL_MAX_DIMENSION } = await import("@/lib/image-protection");
    const { getSettings } = await import("@/lib/settings");
    const settings = await getSettings();
    [protectedImage, thumbnailImage, hqImage] = await Promise.all([
      protectArtworkImage(originalBuffer),
      protectArtworkImage(originalBuffer, THUMBNAIL_MAX_DIMENSION),
      protectArtworkImage(originalBuffer, settings.image_hq_max_dimension, settings.image_hq_quality),
    ]);
  } catch (err) {
    console.error("protectAndStoreArtworkImage process", sourcePath, err);
    return null;
  }

  const destPath = `${destFolder}/${crypto.randomUUID()}.${protectedImage.extension}`;
  const thumbnailDestPath = `${destFolder}/${crypto.randomUUID()}-thumb.${thumbnailImage.extension}`;
  const hqDestPath = `${destFolder}/${crypto.randomUUID()}-hq.${hqImage.extension}`;

  // cacheControl long (1 an) : chaque fichier a un nom unique
  // (crypto.randomUUID()) et n'est jamais réécrit au même chemin — sans
  // risque de contenu périmé, ça permet au navigateur/CDN de ne plus
  // jamais re-télécharger un fichier déjà vu. Sans ce réglage, Supabase
  // Storage retombe sur 1h par défaut.
  const [publicUpload, originalUpload, thumbnailUpload, hqUpload] = await Promise.all([
    supabase.storage
      .from("products")
      .upload(destPath, protectedImage.buffer, {
        contentType: protectedImage.contentType,
        cacheControl: "31536000",
      }),
    supabase.storage
      .from("artwork-originals")
      .upload(destPath, originalBuffer, { contentType: mimeType, cacheControl: "31536000" }),
    supabase.storage
      .from("products")
      .upload(thumbnailDestPath, thumbnailImage.buffer, {
        contentType: thumbnailImage.contentType,
        cacheControl: "31536000",
      }),
    supabase.storage
      .from("products")
      .upload(hqDestPath, hqImage.buffer, {
        contentType: hqImage.contentType,
        cacheControl: "31536000",
      }),
  ]);

  if (publicUpload.error) {
    console.error("protectAndStoreArtworkImage publicUpload", destPath, publicUpload.error);
    return null;
  }
  if (originalUpload.error) {
    console.error("protectAndStoreArtworkImage originalUpload", destPath, originalUpload.error);
  }
  if (thumbnailUpload.error) {
    console.error("protectAndStoreArtworkImage thumbnailUpload", thumbnailDestPath, thumbnailUpload.error);
  }
  if (hqUpload.error) {
    console.error("protectAndStoreArtworkImage hqUpload", hqDestPath, hqUpload.error);
  }

  const { data: publicUrlData } = supabase.storage.from("products").getPublicUrl(destPath);
  const { data: thumbnailUrlData } = supabase.storage.from("products").getPublicUrl(thumbnailDestPath);
  const { data: hqUrlData } = supabase.storage.from("products").getPublicUrl(hqDestPath);

  return {
    path: destPath,
    url: publicUrlData.publicUrl,
    // La copie publique protégée est déjà en ligne : si seul l'upload de
    // l'original a échoué, on continue sans original téléchargeable plutôt
    // que de perdre toute la photo.
    originalPath: originalUpload.error ? null : destPath,
    // Idem pour la vignette et la copie haute qualité : les pages
    // publiques retombent sur l'image principale si l'une ou l'autre
    // manque.
    thumbnailPath: thumbnailUpload.error ? null : thumbnailDestPath,
    thumbnailUrl: thumbnailUpload.error ? null : thumbnailUrlData.publicUrl,
    width: protectedImage.width,
    height: protectedImage.height,
    highQualityPath: hqUpload.error ? null : hqDestPath,
    highQualityUrl: hqUpload.error ? null : hqUrlData.publicUrl,
    highQualityWidth: hqUpload.error ? null : hqImage.width,
    highQualityHeight: hqUpload.error ? null : hqImage.height,
  };
}

// Produit et stocke la vignette floutée servie par défaut pour le contenu
// +18 tant que l'âge n'est pas vérifié (voir age-gate.tsx). Prend le buffer
// source directement (déjà en mémoire, quelle que soit sa provenance :
// fichier uploadé, vignette vidéo déjà en stockage, ou vignette externe
// YouTube/Vimeo/Instagram/TikTok téléchargée pour l'occasion).
export async function createBlurredArtworkPreview(
  supabase: SupabaseClient,
  destFolder: string,
  sourceBuffer: Buffer,
): Promise<{ path: string; url: string } | null> {
  let blurred;
  try {
    const { blurArtworkImage } = await import("@/lib/image-protection");
    blurred = await blurArtworkImage(sourceBuffer);
  } catch (err) {
    console.error("createBlurredArtworkPreview process", err);
    return null;
  }

  const destPath = `${destFolder}/${crypto.randomUUID()}-blur.${blurred.extension}`;
  const { error } = await supabase.storage
    .from("products")
    .upload(destPath, blurred.buffer, {
      contentType: blurred.contentType,
      cacheControl: "31536000",
    });

  if (error) {
    console.error("createBlurredArtworkPreview upload", destPath, error);
    return null;
  }

  const { data: publicUrlData } = supabase.storage.from("products").getPublicUrl(destPath);
  return { path: destPath, url: publicUrlData.publicUrl };
}

// Variante pratique de createBlurredArtworkPreview quand la source est déjà
// dans un bucket Supabase (image produit déjà protégée, vignette vidéo déjà
// uploadée) plutôt qu'un buffer déjà en mémoire — télécharge puis délègue.
export async function blurStoredImage(
  supabase: SupabaseClient,
  destFolder: string,
  sourceBucket: string,
  sourcePath: string,
): Promise<{ path: string; url: string } | null> {
  const { data: downloaded, error } = await supabase.storage.from(sourceBucket).download(sourcePath);
  if (error || !downloaded) {
    console.error("blurStoredImage download", sourceBucket, sourcePath, error);
    return null;
  }
  return createBlurredArtworkPreview(supabase, destFolder, Buffer.from(await downloaded.arrayBuffer()));
}

// Optimise et stocke une image "de décor" (logo, couverture de catégorie,
// image de popup, image de bloc de page) : ni filigrane ni original
// conservé à part, juste un redimensionnement raisonnable + WebP avant
// upload — ces images sont sinon stockées telles quelles, dans le format
// et la taille du fichier envoyé par l'admin. Les GIFs animés passent tels
// quels (non traitables par ce pipeline).
export async function optimizeAndStoreDecorImage(
  supabase: SupabaseClient,
  bucket: string,
  destFolder: string,
  file: File,
): Promise<{ path: string; url: string } | null> {
  if (file.type === "image/gif") {
    const path = `${destFolder}/${crypto.randomUUID()}-${file.name}`;
    const { error } = await supabase.storage
      .from(bucket)
      .upload(path, file, { contentType: file.type, cacheControl: "31536000" });
    if (error) {
      console.error("optimizeAndStoreDecorImage gif upload", path, error);
      return null;
    }
    const { data } = supabase.storage.from(bucket).getPublicUrl(path);
    return { path, url: data.publicUrl };
  }

  let optimized;
  try {
    const { optimizeDecorImage } = await import("@/lib/image-protection");
    optimized = await optimizeDecorImage(Buffer.from(await file.arrayBuffer()));
  } catch (err) {
    console.error("optimizeAndStoreDecorImage process", err);
    return null;
  }

  const path = `${destFolder}/${crypto.randomUUID()}.${optimized.extension}`;
  const { error } = await supabase.storage
    .from(bucket)
    .upload(path, optimized.buffer, {
      contentType: optimized.contentType,
      cacheControl: "31536000",
    });
  if (error) {
    console.error("optimizeAndStoreDecorImage upload", path, error);
    return null;
  }

  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return { path, url: data.publicUrl };
}

export type StoredSketchbookPage = {
  original_path: string;
  path: string;
  url: string;
  thumbnail_path: string;
  thumbnail_url: string;
  high_quality_path: string;
  high_quality_url: string;
  width: number;
  height: number;
  high_quality_width: number;
  high_quality_height: number;
};

// Même chaîne que protectAndStoreArtworkImage (filigrane, vignette, version
// haute qualité), mais pour une page de sketchbook dont l'original est DÉJÀ
// dans le bucket privé : il n'a jamais transité par un bucket public. Sert à
// l'import comme à la régénération du filigrane.
//
// Lève une erreur au moindre échec, après avoir retiré les fichiers déjà
// écrits : une page de carnet est complète ou n'existe pas.
export async function protectStoredOriginal(
  supabase: SupabaseClient,
  destFolder: string,
  originalPath: string,
): Promise<StoredSketchbookPage> {
  const { data: downloaded, error: downloadError } = await supabase.storage
    .from("artwork-originals")
    .download(originalPath);
  if (downloadError || !downloaded) {
    throw new Error(`Original illisible : ${downloadError?.message || "fichier absent"}`);
  }
  const original = Buffer.from(await downloaded.arrayBuffer());

  const { protectArtworkImage, THUMBNAIL_MAX_DIMENSION } = await import("@/lib/image-protection");
  const { getSettings } = await import("@/lib/settings");
  const settings = await getSettings();
  const [main, thumbnail, highQuality] = await Promise.all([
    protectArtworkImage(original),
    protectArtworkImage(original, THUMBNAIL_MAX_DIMENSION),
    protectArtworkImage(original, settings.image_hq_max_dimension, settings.image_hq_quality),
  ]);

  const base = `${destFolder}/${crypto.randomUUID()}`;
  const bucket = supabase.storage.from("products");
  const files = [
    { path: `${base}.${main.extension}`, image: main },
    { path: `${base}-thumb.${thumbnail.extension}`, image: thumbnail },
    { path: `${base}-hq.${highQuality.extension}`, image: highQuality },
  ];
  const uploads = await Promise.all(
    files.map(({ path, image }) =>
      bucket.upload(path, image.buffer, {
        contentType: image.contentType,
        cacheControl: "31536000",
      }),
    ),
  );
  const failed = uploads.find((upload) => upload.error);
  if (failed?.error) {
    await bucket.remove(files.map((file) => file.path));
    throw new Error(`Enregistrement impossible : ${failed.error.message}`);
  }

  const url = (path: string) => bucket.getPublicUrl(path).data.publicUrl;
  return {
    original_path: originalPath,
    path: files[0].path,
    url: url(files[0].path),
    thumbnail_path: files[1].path,
    thumbnail_url: url(files[1].path),
    high_quality_path: files[2].path,
    high_quality_url: url(files[2].path),
    width: main.width,
    height: main.height,
    high_quality_width: highQuality.width,
    high_quality_height: highQuality.height,
  };
}
