"use client";

import { createClient } from "@/lib/supabase/client";
import { prepareStorageUpload, removeStoredFiles } from "./upload-actions";

type UploadResult = { publicUrl: string; error: null } | { publicUrl: null; error: { message: string } };

// Envoi d'un fichier depuis le navigateur, vers Supabase ou Firebase selon
// la configuration du serveur (voir src/lib/storage/server.ts).
export async function uploadToStorage(
  bucket: string,
  path: string,
  file: Blob,
  options: { contentType?: string; cacheControl?: string } = {},
): Promise<UploadResult> {
  const contentType = options.contentType || file.type || "application/octet-stream";
  const target = await prepareStorageUpload(bucket, path, contentType, options.cacheControl);

  if (target.provider === "error") {
    return { publicUrl: null, error: { message: target.error } };
  }

  if (target.provider === "supabase") {
    const supabase = createClient();
    const { error } = await supabase.storage
      .from(bucket)
      .upload(path, file, { contentType, cacheControl: options.cacheControl });
    if (error) return { publicUrl: null, error: { message: error.message } };
    const { data } = supabase.storage.from(bucket).getPublicUrl(path);
    return { publicUrl: data.publicUrl, error: null };
  }

  try {
    const response = await fetch(target.uploadUrl, { method: "PUT", headers: target.headers, body: file });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      return {
        publicUrl: null,
        error: { message: `Envoi refusé par Firebase (${response.status}) ${detail.slice(0, 200)}`.trim() },
      };
    }
  } catch (error) {
    return {
      publicUrl: null,
      error: {
        message:
          error instanceof Error
            ? `${error.message} — si le problème persiste, relance l'étape 1 de « Migrer vers Firebase » (Médiathèque).`
            : "Échec de l'envoi.",
      },
    };
  }
  return { publicUrl: target.publicUrl, error: null };
}

export async function removeFromStorage(bucket: string, paths: string[]): Promise<void> {
  await removeStoredFiles(bucket, paths);
}
