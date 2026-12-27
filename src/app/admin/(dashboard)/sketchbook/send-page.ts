import { createClient } from "@/lib/supabase/client";
import {
  sketchbookFolder,
  type AddPageRequest,
  type AddPageResponse,
} from "@/lib/sketchbook-shared";

const RETRY_DELAYS = [1500, 4000, 10000];
const EXTENSIONS: Record<string, string> = { "image/png": "png", "image/webp": "webp" };

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class SendError extends Error {
  constructor(
    message: string,
    readonly retry: boolean,
    // Le serveur n'a pas répondu : la page a peut-être été enregistrée.
    readonly uncertain = false,
  ) {
    super(message);
  }
}

function describeUploadError(error: { message?: string; statusCode?: string | number }): SendError {
  const message = error.message ?? "";
  if (/row-level security|jwt|unauthorized/i.test(message)) {
    return new SendError("Ta session a expiré : reconnecte-toi, puis reprends l'import.", false);
  }
  if (/maximum allowed size|too large/i.test(message)) {
    return new SendError("Une page dépasse la taille de fichier autorisée par Supabase.", false);
  }
  if (/quota|exceeded|restricted/i.test(message)) {
    return new SendError(
      "Supabase refuse l'envoi : l'espace de stockage ou le trafic de ton offre est épuisé.",
      false,
    );
  }
  if (/fetch|network|load failed/i.test(message)) {
    return new SendError("La connexion a été coupée pendant l'envoi.", true);
  }
  return new SendError(`Supabase n'a pas accepté la page (${message || "erreur inconnue"}).`, true);
}

async function withRetries(isStopped: () => boolean, task: () => Promise<void>): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await task();
    } catch (error) {
      const retry = !(error instanceof SendError) || error.retry;
      if (!retry || attempt >= RETRY_DELAYS.length || isStopped()) throw error;
      await wait(RETRY_DELAYS[attempt]);
      if (isStopped()) throw error;
    }
  }
}

// Envoie l'original directement du navigateur au bucket privé (sans passer
// par Vercel), puis demande au serveur de créer les versions filigranées.
export async function sendPage(
  image: Blob,
  target: Omit<AddPageRequest, "originalPath">,
  isStopped: () => boolean = () => false,
): Promise<void> {
  const bucket = createClient().storage.from("artwork-originals");
  const originalPath = `${sketchbookFolder(target.bookId)}/${crypto.randomUUID()}.${EXTENSIONS[image.type] ?? "jpg"}`;

  await withRetries(isStopped, async () => {
    const { error } = await bucket.upload(originalPath, image, {
      contentType: image.type || "image/jpeg",
      cacheControl: "31536000",
    });
    // Déjà là : la réponse d'un essai précédent s'était perdue.
    if (error && !/already exists|duplicate/i.test(error.message)) throw describeUploadError(error);
  });

  try {
    await withRetries(isStopped, async () => {
      let result: AddPageResponse;
      try {
        const response = await fetch("/api/sketchbook-pages", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...target, originalPath } satisfies AddPageRequest),
        });
        result = (await response.json()) as AddPageResponse;
      } catch {
        throw new SendError("Le serveur n'a pas répondu pendant le traitement d'une page.", true, true);
      }
      if (!result.ok) throw new SendError(result.error, result.retry);
    });
  } catch (error) {
    if (!(error instanceof SendError && error.uncertain)) {
      await bucket.remove([originalPath]).catch(() => {});
    }
    throw error;
  }
}
