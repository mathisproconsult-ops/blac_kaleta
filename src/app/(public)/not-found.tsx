import Link from "next/link";

export default function NotFound() {
  return (
    <div className="px-4 py-16 text-center sm:px-6 sm:py-24">
      <h1 className="text-2xl font-semibold uppercase tracking-wide">Page introuvable</h1>
      <p className="mt-4 text-sm text-zinc-600 dark:text-zinc-400">
        Cette page n&apos;existe pas ou n&apos;est plus disponible.
      </p>
      <Link href="/" className="mt-6 inline-block text-sm underline">
        Retour à l&apos;accueil
      </Link>
    </div>
  );
}
