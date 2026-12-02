// Couche de stockage des fichiers, côté serveur uniquement (jamais importée
// depuis un composant client : elle charge firebase-admin et lit la clé
// privée du compte de service).
//
// `storageFrom(supabase, "products")` s'utilise exactement comme
// `supabase.storage.from("products")` (mêmes méthodes, mêmes formes de
// réponse { data, error }) mais envoie les fichiers vers Firebase Storage
// dès que les variables FIREBASE_SERVICE_ACCOUNT et FIREBASE_STORAGE_BUCKET
// sont définies (voir README). Sans elles, rien ne change : Supabase
// Storage reste utilisé.

import type { SupabaseClient } from "@supabase/supabase-js";
import { cert, getApp, getApps, initializeApp, type App } from "firebase-admin/app";
import { getStorage } from "firebase-admin/storage";
import { firebaseObjectName, firebasePublicUrl } from "./urls";

type StorageError = { message: string };
type Result<T> = { data: T; error: null } | { data: null; error: StorageError };

type UploadBody = Buffer | Uint8Array | ArrayBuffer | Blob;

export type UploadOptions = {
  contentType?: string;
  cacheControl?: string;
  upsert?: boolean;
};

export type ListOptions = {
  limit?: number;
  offset?: number;
  sortBy?: { column: string; order: "asc" | "desc" };
};

// Même forme qu'une entrée renvoyée par Supabase Storage list() : les
// sous-dossiers ont un id null.
export type ListEntry = {
  name: string;
  id: string | null;
  created_at: string | null;
  updated_at: string | null;
  metadata: { size?: number; mimetype?: string } | null;
};

export type StorageBucketApi = {
  upload(path: string, body: UploadBody, options?: UploadOptions): Promise<Result<{ path: string }>>;
  download(path: string): Promise<Result<Blob>>;
  remove(paths: string[]): Promise<Result<{ name: string }[]>>;
  list(prefix?: string, options?: ListOptions): Promise<Result<ListEntry[]>>;
  getPublicUrl(path: string): { data: { publicUrl: string } };
  createSignedUrl(path: string, expiresInSeconds: number): Promise<Result<{ signedUrl: string }>>;
};

const FIREBASE_APP_NAME = "storage";

type File = ReturnType<ReturnType<typeof getFirebaseBucket>["file"]>;

export function isFirebaseStorageEnabled(): boolean {
  return Boolean(process.env.FIREBASE_SERVICE_ACCOUNT?.trim() && process.env.FIREBASE_STORAGE_BUCKET?.trim());
}

export function getFirebaseBucketName(): string {
  const value = (process.env.FIREBASE_STORAGE_BUCKET ?? "").trim();
  // Tolère un nom collé avec le préfixe gs:// ou un slash final.
  return value.replace(/^gs:\/\//, "").replace(/\/+$/, "");
}

type ServiceAccount = { project_id: string; client_email: string; private_key: string };

function readServiceAccount(): ServiceAccount {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT ?? "";
  let parsed: Partial<ServiceAccount>;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(
      "FIREBASE_SERVICE_ACCOUNT n'est pas un JSON valide : colle tout le contenu du fichier de clé Firebase, accolades comprises.",
    );
  }
  if (!parsed.project_id || !parsed.client_email || !parsed.private_key) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT incomplet : project_id, client_email ou private_key manquant.");
  }
  return {
    project_id: parsed.project_id,
    client_email: parsed.client_email,
    // Certains copier-coller transforment les retours à la ligne en "\n" littéraux.
    private_key: parsed.private_key.replace(/\\n/g, "\n"),
  };
}

export function getFirebaseApp(): App {
  if (getApps().some((app) => app.name === FIREBASE_APP_NAME)) {
    return getApp(FIREBASE_APP_NAME);
  }
  const account = readServiceAccount();
  return initializeApp(
    {
      credential: cert({
        projectId: account.project_id,
        clientEmail: account.client_email,
        privateKey: account.private_key,
      }),
      projectId: account.project_id,
      storageBucket: getFirebaseBucketName(),
    },
    FIREBASE_APP_NAME,
  );
}

export function getFirebaseBucket() {
  return getStorage(getFirebaseApp()).bucket(getFirebaseBucketName());
}

function toCacheControl(value: string | undefined): string {
  // Supabase prend une durée en secondes ("31536000") ; Firebase attend un
  // en-tête Cache-Control complet. Défaut identique à Supabase : 1 heure.
  if (!value) return "public, max-age=3600";
  return /^\d+$/.test(value) ? `public, max-age=${value}` : value;
}

async function toBuffer(body: UploadBody): Promise<Buffer> {
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof Uint8Array) return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  if (body instanceof ArrayBuffer) return Buffer.from(body);
  return Buffer.from(await body.arrayBuffer());
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function errorCode(error: unknown): number | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "number" ? code : undefined;
}

function firebaseBucketApi(bucket: string): StorageBucketApi {
  const firebaseBucketName = getFirebaseBucketName();
  const file = (path: string) => getFirebaseBucket().file(firebaseObjectName(bucket, path));

  return {
    async upload(path, body, options = {}) {
      try {
        const buffer = await toBuffer(body);
        const contentType =
          options.contentType ?? (body instanceof Blob && body.type ? body.type : "application/octet-stream");
        await file(path).save(buffer, {
          resumable: false,
          contentType,
          metadata: { cacheControl: toCacheControl(options.cacheControl) },
          // Comme Supabase : sans upsert, refuse d'écraser un fichier existant.
          ...(options.upsert ? {} : { preconditionOpts: { ifGenerationMatch: 0 } }),
        });
        return { data: { path }, error: null };
      } catch (error) {
        if (errorCode(error) === 412) {
          return { data: null, error: { message: "The resource already exists" } };
        }
        return { data: null, error: { message: errorMessage(error) } };
      }
    },

    async download(path) {
      try {
        const target = file(path);
        const [[contents], [metadata]] = await Promise.all([target.download(), target.getMetadata()]);
        const blob = new Blob([new Uint8Array(contents)], {
          type: metadata.contentType ?? "application/octet-stream",
        });
        return { data: blob, error: null };
      } catch (error) {
        return { data: null, error: { message: errorMessage(error) } };
      }
    },

    async remove(paths) {
      const removed: { name: string }[] = [];
      for (const path of paths) {
        try {
          await file(path).delete();
          removed.push({ name: path });
        } catch (error) {
          // Fichier déjà absent : ignoré, comme Supabase.
          if (errorCode(error) !== 404) {
            return { data: null, error: { message: errorMessage(error) } };
          }
        }
      }
      return { data: removed, error: null };
    },

    async list(prefix = "", options = {}) {
      try {
        const folder = prefix.replace(/^\/+|\/+$/g, "");
        const fullPrefix = folder ? `${bucket}/${folder}/` : `${bucket}/`;
        // Pagination manuelle : avec un délimiteur, les sous-dossiers
        // (prefixes) ne sont renvoyés que page par page.
        const files: File[] = [];
        const prefixes: string[] = [];
        let pageToken: string | undefined;
        do {
          const [pageFiles, nextQuery, apiResponse] = await getFirebaseBucket().getFiles({
            prefix: fullPrefix,
            delimiter: "/",
            autoPaginate: false,
            maxResults: 1000,
            pageToken,
          });
          files.push(...pageFiles);
          prefixes.push(...((apiResponse as { prefixes?: string[] } | undefined)?.prefixes ?? []));
          pageToken = (nextQuery as { pageToken?: string } | null | undefined)?.pageToken;
        } while (pageToken);
        const folders = prefixes.map(
          (subPrefix): ListEntry => ({
            name: subPrefix.slice(fullPrefix.length).replace(/\/$/, ""),
            id: null,
            created_at: null,
            updated_at: null,
            metadata: null,
          }),
        );
        const entries = files
          .filter((item) => item.name !== fullPrefix)
          .map(
            (item): ListEntry => ({
              name: item.name.slice(fullPrefix.length),
              id: item.metadata.id ?? item.name,
              created_at: item.metadata.timeCreated ?? null,
              updated_at: item.metadata.updated ?? null,
              metadata: {
                size: Number(item.metadata.size ?? 0),
                mimetype: item.metadata.contentType,
              },
            }),
          );
        const all = [...folders, ...entries].sort((a, b) => a.name.localeCompare(b.name));
        if (options.sortBy?.order === "desc") all.reverse();
        const offset = options.offset ?? 0;
        const limit = options.limit ?? 100;
        return { data: all.slice(offset, offset + limit), error: null };
      } catch (error) {
        return { data: null, error: { message: errorMessage(error) } };
      }
    },

    getPublicUrl(path) {
      return { data: { publicUrl: firebasePublicUrl(firebaseBucketName, bucket, path) } };
    },

    async createSignedUrl(path, expiresInSeconds) {
      try {
        const [signedUrl] = await file(path).getSignedUrl({
          version: "v4",
          action: "read",
          expires: Date.now() + expiresInSeconds * 1000,
        });
        return { data: { signedUrl }, error: null };
      } catch (error) {
        return { data: null, error: { message: errorMessage(error) } };
      }
    },
  };
}

// Point d'entrée unique : remplace `supabase.storage.from(bucket)`.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function storageFrom(supabase: SupabaseClient<any, any, any>, bucket: string): StorageBucketApi {
  if (isFirebaseStorageEnabled()) {
    return firebaseBucketApi(bucket);
  }
  return supabase.storage.from(bucket) as unknown as StorageBucketApi;
}

// Lien d'envoi direct depuis le navigateur vers Firebase (les vidéos et
// grosses photos dépassent la taille maximale d'une requête vers le
// serveur du site). Valable 15 minutes, pour ce fichier précis uniquement.
export async function createFirebaseUploadUrl(
  bucket: string,
  path: string,
  contentType: string,
  cacheControl: string | undefined,
): Promise<{ uploadUrl: string; headers: Record<string, string>; publicUrl: string }> {
  const headers = { "Content-Type": contentType, "Cache-Control": toCacheControl(cacheControl) };
  const [uploadUrl] = await getFirebaseBucket()
    .file(firebaseObjectName(bucket, path))
    .getSignedUrl({
      version: "v4",
      action: "write",
      expires: Date.now() + 15 * 60 * 1000,
      contentType,
      extensionHeaders: { "cache-control": headers["Cache-Control"] },
    });
  return { uploadUrl, headers, publicUrl: firebasePublicUrl(getFirebaseBucketName(), bucket, path) };
}
