"use client";

import { useEffect, useState } from "react";
import {
  copyFilesToFirebase,
  getFirebaseMigrationStatus,
  listFilesToMigrate,
  prepareFirebaseStorage,
  rewriteUrlsToFirebase,
} from "./firebase-migration-actions";

const BATCH_SIZE = 10;

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} Go`;
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} Mo`;
  return `${Math.round(bytes / 1024)} Ko`;
}

const buttonClass =
  "self-start border border-zinc-300 px-4 py-2 text-sm font-medium hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-900";

export function FirebaseMigrationButton() {
  const [status, setStatus] = useState<{ configured: boolean; bucket: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const [failures, setFailures] = useState<string[]>([]);

  useEffect(() => {
    getFirebaseMigrationStatus()
      .then(setStatus)
      .catch(() => setStatus({ configured: false, bucket: null }));
  }, []);

  const addLog = (...lines: string[]) => setLog((current) => [...current, ...lines]);

  async function runPrepare() {
    setBusy(true);
    setLog([]);
    const result = await prepareFirebaseStorage();
    addLog(...result.messages);
    if (result.ok) addLog("Étape 1 terminée. Passe à l'étape 2.");
    setBusy(false);
  }

  async function runCopy() {
    setBusy(true);
    setLog([]);
    setFailures([]);
    setProgress("Recherche des fichiers à copier…");
    const listing = await listFilesToMigrate();
    if (!listing.ok) {
      addLog(`✗ ${listing.error}`);
      setProgress(null);
      setBusy(false);
      return;
    }
    addLog(
      `${listing.totalFiles} fichiers sur Supabase (${formatSize(listing.totalBytes)}), ` +
        `${listing.alreadyCopied} déjà copiés, ${listing.missing.length} à copier.`,
    );

    let copied = 0;
    const failed: string[] = [];
    for (let i = 0; i < listing.missing.length; i += BATCH_SIZE) {
      setProgress(`Copie en cours : ${copied + failed.length} / ${listing.missing.length} — ne ferme pas cette page.`);
      const batch = listing.missing.slice(i, i + BATCH_SIZE).map(({ bucket, path }) => ({ bucket, path }));
      let result;
      try {
        result = await copyFilesToFirebase(batch);
      } catch (error) {
        addLog(`✗ Copie interrompue : ${error instanceof Error ? error.message : "erreur réseau"}. Relance l'étape 2 : elle reprendra là où elle s'est arrêtée.`);
        break;
      }
      copied += result.copied;
      failed.push(...result.failed.map((item) => `${item.path} — ${item.error}`));
      if (result.fatal) {
        addLog(`✗ ${result.fatal}`);
        break;
      }
    }

    setProgress(null);
    setFailures(failed);
    addLog(`${copied} fichier(s) copié(s), ${failed.length} échec(s).`);
    if (failed.length === 0 && copied + listing.alreadyCopied === listing.totalFiles) {
      addLog("✓ Étape 2 terminée : tous les fichiers sont sur Firebase. Passe à l'étape 3.");
    } else if (failed.length > 0) {
      addLog("Relance l'étape 2 pour réessayer les fichiers en échec.");
    }
    setBusy(false);
  }

  async function runRewrite() {
    const confirmed = window.confirm(
      "Le site va maintenant afficher les photos depuis Firebase.\n\n" +
        "Seuls les fichiers déjà copiés sont concernés, les autres restent sur Supabase. Les fichiers ne sont pas supprimés de Supabase. Continuer ?",
    );
    if (!confirmed) return;
    setBusy(true);
    setLog([]);
    setProgress("Mise à jour des liens dans la base…");
    const result = await rewriteUrlsToFirebase();
    setProgress(null);
    if (!result.ok) {
      addLog(`✗ ${result.error}`);
    } else {
      addLog(
        `✓ ${result.urlsRewritten} lien(s) mis à jour dans ${result.rowsUpdated} ligne(s).`,
        ...(result.urlsSkipped > 0
          ? [`${result.urlsSkipped} lien(s) laissé(s) sur Supabase car le fichier n'a pas été copié : relance l'étape 2 puis l'étape 3.`]
          : ["Toutes les photos du site sont maintenant servies par Firebase."]),
        ...result.tableErrors.map((line) => `✗ ${line}`),
      );
    }
    setBusy(false);
  }

  if (!status) return null;

  return (
    <div className="flex flex-col gap-2 border border-zinc-200 px-3 py-3 dark:border-zinc-800">
      <p className="text-sm font-medium">Migrer les fichiers vers Firebase</p>
      {!status.configured ? (
        <p className="text-xs text-zinc-500">
          Firebase n&apos;est pas encore configuré. Ajoute les variables FIREBASE_SERVICE_ACCOUNT et
          FIREBASE_STORAGE_BUCKET dans Vercel (Settings → Environment Variables), puis redéploie le site.
          Les étapes de migration apparaîtront ici.
        </p>
      ) : (
        <>
          <p className="text-xs text-zinc-500">
            Firebase est actif ({status.bucket}) : les nouveaux fichiers y sont déjà envoyés. Lance les 3 étapes
            dans l&apos;ordre pour y déplacer aussi les anciens. Chaque étape peut être relancée sans risque.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={runPrepare} disabled={busy} className={buttonClass}>
              1. Préparer Firebase
            </button>
            <button type="button" onClick={runCopy} disabled={busy} className={buttonClass}>
              2. Copier les fichiers
            </button>
            <button type="button" onClick={runRewrite} disabled={busy} className={buttonClass}>
              3. Basculer le site sur Firebase
            </button>
          </div>
        </>
      )}
      {progress ? <p className="text-sm">{progress}</p> : null}
      {log.length > 0 ? (
        <ul className="flex flex-col gap-1 text-sm">
          {log.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ul>
      ) : null}
      {failures.length > 0 ? (
        <details>
          <summary className="cursor-pointer text-xs text-zinc-500">Voir les fichiers en échec</summary>
          <ul className="mt-1 max-h-48 overflow-y-auto text-xs text-zinc-500">
            {failures.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
