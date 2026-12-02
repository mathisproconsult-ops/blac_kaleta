// Fonctions pures (sans dépendance serveur) autour des URL de fichiers :
// utilisables côté serveur comme côté navigateur.
//
// Deux hébergeurs possibles pour les fichiers du site :
//  - Supabase Storage (historique) : 4 "buckets" séparés
//    https://{projet}.supabase.co/storage/v1/object/public/{bucket}/{chemin}
//  - Firebase Storage (depuis décembre 2026, quota gratuit bien plus large) :
//    un seul bucket Firebase, dans lequel chaque ancien bucket Supabase
//    devient un dossier de premier niveau ({bucket}/{chemin}). Les chemins
//    enregistrés en base (image_path, original_path…) restent donc
//    identiques d'un hébergeur à l'autre.
//    https://firebasestorage.googleapis.com/v0/b/{bucketFirebase}/o/{bucket%2Fchemin}?alt=media

export const STORAGE_BUCKETS = ["products", "media", "pages", "artwork-originals"] as const;
export type StorageBucketName = (typeof STORAGE_BUCKETS)[number];

// Dossiers lisibles publiquement (règles Firebase). Les originaux restent
// privés : uniquement accessibles côté serveur ou via un lien signé.
export const PUBLIC_BUCKETS: readonly StorageBucketName[] = ["products", "media", "pages"];

export function isStorageBucket(value: string): value is StorageBucketName {
  return (STORAGE_BUCKETS as readonly string[]).includes(value);
}

export function firebaseObjectName(bucket: string, path: string): string {
  return `${bucket}/${path.replace(/^\/+/, "")}`;
}

export function firebasePublicUrl(firebaseBucket: string, bucket: string, path: string): string {
  return (
    `https://firebasestorage.googleapis.com/v0/b/${firebaseBucket}/o/` +
    `${encodeURIComponent(firebaseObjectName(bucket, path))}?alt=media`
  );
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

// Retrouve le dossier ("bucket") et le chemin d'un fichier à partir de son
// URL publique, quel que soit l'hébergeur (Supabase ou Firebase).
export function parseStorageUrl(url: string): { bucket: string; path: string } | null {
  const supabaseMatch = url.match(/\/storage\/v1\/(?:object|render\/image)\/public\/([^/?#]+)\/([^?#]+)/);
  if (supabaseMatch) {
    return { bucket: supabaseMatch[1], path: safeDecode(supabaseMatch[2]) };
  }
  const firebaseMatch = url.match(/firebasestorage\.googleapis\.com\/v0\/b\/[^/]+\/o\/([^?#]+)/);
  if (firebaseMatch) {
    const objectName = safeDecode(firebaseMatch[1]);
    const slash = objectName.indexOf("/");
    if (slash <= 0) return null;
    return { bucket: objectName.slice(0, slash), path: objectName.slice(slash + 1) };
  }
  return null;
}

// Toute URL publique Supabase Storage dans un texte (URL brute, HTML,
// JSON…). Le chemin s'arrête aux guillemets, espaces, parenthèses,
// chevrons, à la query string et à l'ancre.
const SUPABASE_PUBLIC_URL_PATTERN =
  /https?:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/(?:object|render\/image)\/public\/([A-Za-z0-9_-]+)\/([^"'\s<>()?#\\]+)(?:\?[^"'\s<>()#\\]*)?/g;

// Remplace dans un texte chaque URL Supabase Storage par l'URL Firebase du
// même fichier, à condition que `shouldRewrite` confirme que ce fichier a
// bien été copié (sinon l'URL Supabase est laissée telle quelle).
export function rewriteSupabaseUrls(
  text: string,
  firebaseBucket: string,
  shouldRewrite: (bucket: string, path: string) => boolean,
): { text: string; rewritten: number; skipped: number } {
  let rewritten = 0;
  let skipped = 0;
  const result = text.replace(SUPABASE_PUBLIC_URL_PATTERN, (match, bucket: string, rawPath: string) => {
    const path = safeDecode(rawPath);
    if (!shouldRewrite(bucket, path)) {
      skipped += 1;
      return match;
    }
    rewritten += 1;
    return firebasePublicUrl(firebaseBucket, bucket, path);
  });
  return { text: result, rewritten, skipped };
}

// Applique rewriteSupabaseUrls à toutes les chaînes d'une valeur JSON
// (objets et tableaux imbriqués compris).
export function rewriteSupabaseUrlsDeep(
  value: unknown,
  firebaseBucket: string,
  shouldRewrite: (bucket: string, path: string) => boolean,
): { value: unknown; rewritten: number; skipped: number } {
  let rewritten = 0;
  let skipped = 0;
  const walk = (current: unknown): unknown => {
    if (typeof current === "string") {
      const result = rewriteSupabaseUrls(current, firebaseBucket, shouldRewrite);
      rewritten += result.rewritten;
      skipped += result.skipped;
      return result.text;
    }
    if (Array.isArray(current)) return current.map(walk);
    if (current && typeof current === "object") {
      return Object.fromEntries(Object.entries(current).map(([key, inner]) => [key, walk(inner)]));
    }
    return current;
  };
  const next = walk(value);
  return { value: next, rewritten, skipped };
}
