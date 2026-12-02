"use server";

import { createClient } from "@/lib/supabase/server";
import { createFirebaseUploadUrl, isFirebaseStorageEnabled, storageFrom } from "./server";
import { isStorageBucket } from "./urls";

export type UploadTarget =
  | { provider: "supabase" }
  | { provider: "firebase"; uploadUrl: string; headers: Record<string, string>; publicUrl: string }
  | { provider: "error"; error: string };

async function isAdmin(): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  return Boolean(data?.claims);
}

// Indique au navigateur où envoyer un fichier : directement à Supabase
// (comportement historique) ou à Firebase via un lien d'envoi signé.
export async function prepareStorageUpload(
  bucket: string,
  path: string,
  contentType: string,
  cacheControl?: string,
): Promise<UploadTarget> {
  if (!(await isAdmin())) return { provider: "error", error: "Non autorisé." };
  if (!isStorageBucket(bucket)) return { provider: "error", error: "Dossier de stockage inconnu." };
  if (!isFirebaseStorageEnabled()) return { provider: "supabase" };
  try {
    const target = await createFirebaseUploadUrl(bucket, path, contentType || "application/octet-stream", cacheControl);
    return { provider: "firebase", ...target };
  } catch (error) {
    console.error("prepareStorageUpload", error);
    return { provider: "error", error: error instanceof Error ? error.message : "Erreur inconnue." };
  }
}

export async function removeStoredFiles(bucket: string, paths: string[]): Promise<{ error: string | null }> {
  if (!(await isAdmin())) return { error: "Non autorisé." };
  if (!isStorageBucket(bucket)) return { error: "Dossier de stockage inconnu." };
  const supabase = await createClient();
  const { error } = await storageFrom(supabase, bucket).remove(paths);
  return { error: error?.message ?? null };
}
