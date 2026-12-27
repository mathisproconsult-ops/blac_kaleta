// Fonctions pures sur les chemins de pages, utilisables côté serveur comme
// côté client (aucun accès à la base ici).

// Pages codées en dur, sans ligne dans la table "pages", que l'admin peut
// masquer. L'Accueil n'y figure volontairement pas.
export const NATIVE_PAGES = [
  { path: "/oeuvres-recentes", title: "Œuvres récentes", adminHref: "/admin/oeuvres-recentes" },
  { path: "/boutique", title: "Boutique", adminHref: "/admin/categories" },
  { path: "/contact", title: "Contact", adminHref: "/admin/settings" },
] as const;

// Domaines sous lesquels un lien absolu désigne notre propre site (variables
// fournies automatiquement par Vercel côté serveur).
function ownHosts(): string[] {
  return [process.env.VERCEL_PROJECT_PRODUCTION_URL, process.env.VERCEL_URL]
    .filter((host): host is string => Boolean(host))
    .map((host) => host.replace(/^www\./, ""));
}

// Ramène un lien saisi librement ("/boutique/", "boutique?tri=x",
// "https://mon-site.com/boutique#top") à son chemin interne ("/boutique").
// null si le lien sort du site (autre domaine, mailto:, tel:...).
export function normalizePath(href: string | null | undefined): string | null {
  const value = href?.trim();
  if (!value) return null;
  const base = "https://interne.invalid";
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    return null;
  }
  if (url.origin !== base) {
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (!ownHosts().includes(url.host.replace(/^www\./, ""))) return null;
  }
  let path = url.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    // Encodage invalide : on compare le chemin brut.
  }
  return path.replace(/\/+$/, "") || "/";
}

// Une page masquée masque aussi ses sous-pages : masquer la Boutique rend
// inaccessibles les catégories et les fiches produit.
export function isUnderPath(path: string, parent: string): boolean {
  return path === parent || path.startsWith(`${parent}/`);
}

export function isHrefHidden(href: string | null | undefined, hiddenPaths: string[]): boolean {
  const path = normalizePath(href);
  return path !== null && hiddenPaths.some((hidden) => isUnderPath(path, hidden));
}
