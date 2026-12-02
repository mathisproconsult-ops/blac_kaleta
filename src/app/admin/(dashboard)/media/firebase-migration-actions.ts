"use server";

import { revalidatePath } from "next/cache";
import { getSecurityRules } from "firebase-admin/security-rules";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  getFirebaseApp,
  getFirebaseBucket,
  getFirebaseBucketName,
  isFirebaseStorageEnabled,
} from "@/lib/storage/server";
import {
  firebaseObjectName,
  isStorageBucket,
  rewriteSupabaseUrlsDeep,
  STORAGE_BUCKETS,
} from "@/lib/storage/urls";

// Migration des fichiers de Supabase Storage vers Firebase Storage, en 3
// étapes lancées depuis la Médiathèque :
//  1. préparer Firebase (règles d'accès + autorisation des envois depuis
//     le navigateur) ;
//  2. copier les fichiers par petits lots (idempotent : ce qui est déjà
//     copié est ignoré, on peut relancer après une coupure) ;
//  3. remplacer dans toute la base les URL Supabase par les URL Firebase
//     (uniquement pour les fichiers effectivement présents sur Firebase).
// Les fichiers restent aussi sur Supabase : rien n'est supprimé.

type SupabaseClient = Awaited<ReturnType<typeof createClient>>;

// Tables pouvant contenir des URL de fichiers (toutes celles du schéma
// public qui ont une colonne id ; les tables de liaison sans id n'en
// contiennent pas).
const TABLES_WITH_ID = [
  "categories",
  "contact_messages",
  "customers",
  "footer_links",
  "media",
  "menu_items",
  "option_choices",
  "option_groups",
  "order_items",
  "orders",
  "page_blocks",
  "pages",
  "popups",
  "product_images",
  "products",
  "recent_work_categories",
  "recent_work_media",
  "settings",
  "social_links",
  "techniques",
  "translation_cache",
];

const PAGE_SIZE = 1000;

// Règles Firebase : photos publiques lisibles par tous, originaux privés,
// aucune écriture directe (les envois passent par des liens signés).
const STORAGE_RULES = `rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    match /products/{allPaths=**} {
      allow read: if true;
    }
    match /media/{allPaths=**} {
      allow read: if true;
    }
    match /pages/{allPaths=**} {
      allow read: if true;
    }
    match /{allPaths=**} {
      allow read, write: if false;
    }
  }
}
`;

export type FileToCopy = { bucket: string; path: string; size: number };

async function requireAdmin(): Promise<SupabaseClient> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) throw new Error("Non autorisé.");
  return supabase;
}

// Client service_role si disponible (lit aussi les dossiers privés et
// toutes les tables sans dépendre des policies), sinon la session admin.
function migrationClient(session: SupabaseClient): SupabaseClient {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return createAdminClient() as unknown as SupabaseClient;
  }
  return session;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function requireFirebase() {
  if (!isFirebaseStorageEnabled()) {
    throw new Error(
      "Firebase n'est pas encore configuré : ajoute FIREBASE_SERVICE_ACCOUNT et FIREBASE_STORAGE_BUCKET dans Vercel, puis redéploie.",
    );
  }
}

export async function getFirebaseMigrationStatus(): Promise<{ configured: boolean; bucket: string | null }> {
  await requireAdmin();
  return {
    configured: isFirebaseStorageEnabled(),
    bucket: isFirebaseStorageEnabled() ? getFirebaseBucketName() : null,
  };
}

// Étape 1
export async function prepareFirebaseStorage(): Promise<{ ok: boolean; messages: string[] }> {
  const messages: string[] = [];
  let ok = true;
  try {
    await requireAdmin();
    requireFirebase();
  } catch (error) {
    return { ok: false, messages: [message(error)] };
  }

  try {
    await getFirebaseBucket().getMetadata();
    messages.push(`✓ Connexion à Firebase réussie (${getFirebaseBucketName()}).`);
  } catch (error) {
    return {
      ok: false,
      messages: [
        `✗ Impossible d'accéder au stockage Firebase « ${getFirebaseBucketName()} » : ${message(error)}`,
        "Vérifie FIREBASE_STORAGE_BUCKET (nom affiché en haut de la page Storage, sans gs://) et que le projet est bien sur le plan Blaze.",
      ],
    };
  }

  try {
    await getSecurityRules(getFirebaseApp()).releaseStorageRulesetFromSource(STORAGE_RULES, getFirebaseBucketName());
    messages.push("✓ Règles d'accès installées (photos publiques, originaux privés).");
  } catch (error) {
    ok = false;
    messages.push(
      `✗ Règles d'accès non installées : ${message(error)}. Dans Firebase → Storage → Règles, colle les règles indiquées dans le README puis clique « Publier ».`,
    );
  }

  try {
    await getFirebaseBucket().setCorsConfiguration([
      {
        origin: ["*"],
        method: ["GET", "HEAD", "PUT"],
        responseHeader: ["Content-Type", "Cache-Control"],
        maxAgeSeconds: 3600,
      },
    ]);
    messages.push("✓ Envois depuis le tableau de bord autorisés.");
  } catch (error) {
    ok = false;
    messages.push(`✗ Autorisation des envois (CORS) impossible : ${message(error)}`);
  }

  return { ok, messages };
}

type SupabaseListEntry = { name: string; id: string | null; metadata: { size?: number } | null };

async function listSupabaseBucket(supabase: SupabaseClient, bucket: string, prefix = ""): Promise<FileToCopy[]> {
  const files: FileToCopy[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase.storage.from(bucket).list(prefix, {
      limit: PAGE_SIZE,
      offset,
      sortBy: { column: "name", order: "asc" },
    });
    if (error) {
      // Dossier jamais créé sur ce projet : rien à copier.
      if (!prefix && /not found/i.test(error.message)) return [];
      throw new Error(`Lecture de « ${bucket}/${prefix} » sur Supabase impossible : ${error.message}`);
    }
    const entries = (data ?? []) as SupabaseListEntry[];
    for (const entry of entries) {
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.id === null) {
        files.push(...(await listSupabaseBucket(supabase, bucket, path)));
      } else if (entry.name !== ".emptyFolderPlaceholder") {
        files.push({ bucket, path, size: Number(entry.metadata?.size ?? 0) });
      }
    }
    if (entries.length < PAGE_SIZE) break;
  }
  return files;
}

async function listFirebaseObjects(): Promise<Set<string>> {
  const [files] = await getFirebaseBucket().getFiles({ autoPaginate: true });
  return new Set(files.map((file) => file.name));
}

// Étape 2a : ce qu'il reste à copier.
export async function listFilesToMigrate(): Promise<
  | { ok: true; missing: FileToCopy[]; totalFiles: number; totalBytes: number; alreadyCopied: number }
  | { ok: false; error: string }
> {
  try {
    const supabase = migrationClient(await requireAdmin());
    requireFirebase();
    const existing = await listFirebaseObjects();
    const all: FileToCopy[] = [];
    for (const bucket of STORAGE_BUCKETS) {
      all.push(...(await listSupabaseBucket(supabase, bucket)));
    }
    const missing = all.filter((file) => !existing.has(firebaseObjectName(file.bucket, file.path)));
    return {
      ok: true,
      missing,
      totalFiles: all.length,
      totalBytes: all.reduce((sum, file) => sum + file.size, 0),
      alreadyCopied: all.length - missing.length,
    };
  } catch (error) {
    return { ok: false, error: message(error) };
  }
}

// Étape 2b : copie un petit lot (appelé en boucle par le bouton).
export async function copyFilesToFirebase(
  files: { bucket: string; path: string }[],
): Promise<{ copied: number; failed: { path: string; error: string }[]; fatal: string | null }> {
  let supabase: SupabaseClient;
  try {
    supabase = migrationClient(await requireAdmin());
    requireFirebase();
  } catch (error) {
    return { copied: 0, failed: [], fatal: message(error) };
  }

  const bucket = getFirebaseBucket();
  let copied = 0;
  const failed: { path: string; error: string }[] = [];

  for (const file of files.slice(0, 25)) {
    const label = `${file.bucket}/${file.path}`;
    if (!isStorageBucket(file.bucket)) {
      failed.push({ path: label, error: "Dossier inconnu." });
      continue;
    }
    try {
      const { data, error } = await supabase.storage.from(file.bucket).download(file.path);
      if (error || !data) {
        const detail = error?.message ?? "fichier vide";
        // Projet Supabase encore bloqué pour dépassement de quota : inutile
        // de continuer, chaque fichier échouerait pareil.
        if (/402|quota|restrict/i.test(detail)) {
          return {
            copied,
            failed,
            fatal: `Supabase refuse les téléchargements (${detail}). Attends que le blocage soit levé, puis relance.`,
          };
        }
        throw new Error(detail);
      }
      const buffer = Buffer.from(await data.arrayBuffer());
      await bucket.file(firebaseObjectName(file.bucket, file.path)).save(buffer, {
        resumable: false,
        contentType: data.type || "application/octet-stream",
        metadata: { cacheControl: "public, max-age=31536000" },
      });
      copied += 1;
    } catch (error) {
      failed.push({ path: label, error: message(error) });
    }
  }

  return { copied, failed, fatal: null };
}

// Étape 3 : remplace les URL Supabase par les URL Firebase dans la base.
export async function rewriteUrlsToFirebase(): Promise<
  | { ok: true; rowsUpdated: number; urlsRewritten: number; urlsSkipped: number; tableErrors: string[] }
  | { ok: false; error: string }
> {
  try {
    const supabase = migrationClient(await requireAdmin());
    requireFirebase();
    const firebaseBucket = getFirebaseBucketName();
    const existing = await listFirebaseObjects();
    const isCopied = (bucket: string, path: string) => existing.has(firebaseObjectName(bucket, path));

    let rowsUpdated = 0;
    let urlsRewritten = 0;
    let urlsSkipped = 0;
    const tableErrors: string[] = [];

    for (const table of TABLES_WITH_ID) {
      const rows: Record<string, unknown>[] = [];
      let readError: string | null = null;
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error } = await supabase
          .from(table)
          .select("*")
          .order("id", { ascending: true })
          .range(from, from + PAGE_SIZE - 1);
        if (error) {
          readError = error.message;
          break;
        }
        rows.push(...((data ?? []) as Record<string, unknown>[]));
        if (!data || data.length < PAGE_SIZE) break;
      }
      if (readError) {
        // Table absente sur ce projet (migration jamais appliquée) : ignorée.
        if (!/does not exist|schema cache|not find/i.test(readError)) {
          tableErrors.push(`${table} : ${readError}`);
        }
        continue;
      }

      for (const row of rows) {
        const changes: Record<string, unknown> = {};
        for (const [column, value] of Object.entries(row)) {
          if (column === "id" || value === null || typeof value === "number" || typeof value === "boolean") continue;
          const result = rewriteSupabaseUrlsDeep(value, firebaseBucket, isCopied);
          urlsSkipped += result.skipped;
          if (result.rewritten > 0) {
            changes[column] = result.value;
            urlsRewritten += result.rewritten;
          }
        }
        if (Object.keys(changes).length === 0) continue;
        const { error } = await supabase.from(table).update(changes).eq("id", row.id as never);
        if (error) {
          tableErrors.push(`${table} #${String(row.id)} : ${error.message}`);
        } else {
          rowsUpdated += 1;
        }
      }
    }

    revalidatePath("/", "layout");
    return { ok: true, rowsUpdated, urlsRewritten, urlsSkipped, tableErrors };
  } catch (error) {
    return { ok: false, error: message(error) };
  }
}
