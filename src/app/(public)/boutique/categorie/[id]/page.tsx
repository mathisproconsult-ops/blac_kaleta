import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireVisiblePage } from "@/lib/page-visibility";
import { createClient } from "@/lib/supabase/server";
import { getSettings } from "@/lib/settings";
import { formatPrice, formatIndicativeConversion } from "@/lib/currency";
import { deriveStatus, type ProductStatus } from "@/app/admin/(dashboard)/products/status";
import { ProtectedImage } from "@/components/protected-image";
import { SortSelect } from "../../sort-select";
import { AddToCartControls } from "../../add-to-cart-controls";

type ProductCard = {
  id: number;
  title: string;
  price: number | null;
  stock: number;
  status: ProductStatus;
  product_images: { id: number; url: string; position: number }[];
  product_categories: { category_id: number }[];
};

const statusButtonLabel: Record<ProductStatus, string> = {
  available: "Acheter",
  reserved: "Réservé",
  sold: "Voir",
  out_of_stock: "Épuisé",
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  await requireVisiblePage("/boutique");
  if (id === "tous") return { title: "Boutique — Blac_Kaleta" };

  const supabase = await createClient();
  const { data: category } = await supabase
    .from("categories")
    .select("name")
    .eq("id", id)
    .maybeSingle();

  return { title: category ? `${category.name} — Boutique — Blac_Kaleta` : "Boutique — Blac_Kaleta" };
}

export default async function BoutiqueCategoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tri?: string }>;
}) {
  const { id } = await params;
  await requireVisiblePage("/boutique");
  const { tri = "default" } = await searchParams;
  const supabase = await createClient();

  const selectedCategoryId = id === "tous" ? null : Number(id);
  if (id !== "tous" && !Number.isInteger(selectedCategoryId)) notFound();

  const [{ data: categories }, { data: products }, settings, { data: visibilityRows }] =
    await Promise.all([
      supabase.from("categories").select("id, name").order("position", { ascending: true }),
      supabase
        .from("products")
        .select(
          "id, title, price, stock, status, product_images(id, url, position), product_categories(category_id)",
        )
        .eq("is_for_sale", true)
        .eq("is_visible", true)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .returns<ProductCard[]>(),
      getSettings(),
      // Requête séparée et best-effort : la colonne peut ne pas encore
      // exister si la migration 0041 n'a pas été appliquée — dans ce cas,
      // toutes les catégories restent accessibles.
      supabase.from("categories").select("id, is_visible"),
    ]);
  const { usd_rate: usdRate } = settings;

  const hiddenIds = new Set(
    ((visibilityRows ?? []) as { id: number; is_visible?: boolean }[])
      .filter((row) => row.is_visible === false)
      .map((row) => row.id),
  );
  const categoryList = (categories ?? []).filter((category) => !hiddenIds.has(category.id));

  if (selectedCategoryId && !categoryList.some((category) => category.id === selectedCategoryId)) {
    notFound();
  }

  let productList = products ?? [];
  if (selectedCategoryId) {
    productList = productList.filter((product) =>
      product.product_categories.some((pc) => pc.category_id === selectedCategoryId),
    );
  }

  // Requête séparée et best-effort : la colonne source peut ne pas encore
  // exister (migration Printify 0028 pas appliquée) — les produits Printify
  // n'ont pas la protection anti-téléchargement (images hébergées ailleurs,
  // pas la propriété intellectuelle de l'artiste).
  let printifySourceIds = new Set<number>();
  if (productList.length > 0) {
    const { data: sourceRows } = await supabase
      .from("products")
      .select("id, source")
      .in("id", productList.map((product) => product.id));
    if (sourceRows) {
      printifySourceIds = new Set(
        (sourceRows as { id: number; source: string }[])
          .filter((row) => row.source === "printify")
          .map((row) => row.id),
      );
    }
  }

  // Requête séparée et best-effort : la colonne peut ne pas encore exister
  // (migration 0038) — sans elle, la grille retombe simplement sur l'image
  // pleine résolution comme avant.
  const thumbnailUrlById = new Map<number, string | null>();
  if (productList.length > 0) {
    const imageIds = productList.flatMap((product) => product.product_images.map((image) => image.id));
    if (imageIds.length > 0) {
      const { data: thumbnailRows } = await supabase
        .from("product_images")
        .select("id, thumbnail_url")
        .in("id", imageIds);
      if (thumbnailRows) {
        for (const row of thumbnailRows as { id: number; thumbnail_url: string | null }[]) {
          thumbnailUrlById.set(row.id, row.thumbnail_url);
        }
      }
    }
  }

  if (tri === "prix-asc") {
    productList = [...productList].sort(
      (a, b) => (a.price ?? Infinity) - (b.price ?? Infinity),
    );
  } else if (tri === "prix-desc") {
    productList = [...productList].sort(
      (a, b) => (b.price ?? -Infinity) - (a.price ?? -Infinity),
    );
  }

  const currentCategory = selectedCategoryId
    ? categoryList.find((category) => category.id === selectedCategoryId)
    : null;

  return (
    <div className="px-4 py-8 sm:px-6 sm:py-10 lg:px-10 lg:py-12">
      <Link href="/boutique" className="text-sm text-zinc-500 hover:underline">
        ← Toutes les catégories
      </Link>
      <h1 className="mt-2 text-2xl font-semibold uppercase tracking-wide">
        {currentCategory ? currentCategory.name : "Boutique"}
      </h1>

      <div className="mt-6 flex justify-end">
        <SortSelect value={tri} basePath={`/boutique/categorie/${id}`} />
      </div>

      {productList.length === 0 ? (
        <p className="mt-12 text-sm text-zinc-500">Aucun produit dans cette catégorie.</p>
      ) : (
        <div className="mt-10 columns-1 gap-8 sm:columns-2 lg:columns-3">
          {productList.map((product) => {
            const image = [...product.product_images].sort(
              (a, b) => a.position - b.position,
            )[0];
            const thumbnailUrl = image ? thumbnailUrlById.get(image.id) ?? image.url : null;
            // Filet de sécurité : dérivé du stock réel (voir deriveStatus
            // dans products/status.ts) plutôt que le statut stocké tel quel.
            const effectiveStatus = deriveStatus(product.status, product.stock);

            return (
              <div key={product.id} className="group mb-8 break-inside-avoid">
                <Link href={`/boutique/${product.id}`}>
                  <div className="relative w-full bg-zinc-50 dark:bg-zinc-900">
                    {thumbnailUrl ? (
                      printifySourceIds.has(product.id) ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={thumbnailUrl} alt={product.title} loading="lazy" className="block h-auto w-full" />
                      ) : (
                        <ProtectedImage
                          src={thumbnailUrl}
                          alt={product.title}
                          className="block h-auto w-full"
                        />
                      )
                    ) : (
                      <div
                        className="aspect-square w-full"
                        style={{
                          backgroundImage:
                            "repeating-linear-gradient(45deg, #f0f0ee 0, #f0f0ee 2px, #ffffff 2px, #ffffff 12px)",
                        }}
                      />
                    )}
                    {effectiveStatus === "sold" ? (
                      <span className="absolute right-2 top-2 bg-[#c9702f] px-2 py-1 text-xs font-medium uppercase text-white">
                        Vendu
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-3 text-sm font-medium group-hover:underline">
                    {product.title}
                  </p>
                </Link>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <div className="flex flex-col">
                    <p className="text-sm text-zinc-600 dark:text-zinc-400">
                      {product.price !== null ? (
                        <span data-no-translate>{formatPrice(product.price)}</span>
                      ) : (
                        "Sur demande"
                      )}
                    </p>
                    {product.price !== null ? (
                      <p className="text-xs text-zinc-400" data-no-translate>
                        {formatIndicativeConversion(product.price, usdRate)}
                      </p>
                    ) : null}
                  </div>
                  {product.price !== null && effectiveStatus === "available" && product.stock > 0 ? (
                    <AddToCartControls
                      product={{
                        id: product.id,
                        title: product.title,
                        price: product.price,
                        stock: product.stock,
                        image: thumbnailUrl,
                      }}
                      variant="compact"
                    />
                  ) : (
                    <Link
                      href={`/boutique/${product.id}`}
                      className="text-xs uppercase tracking-wide text-zinc-500 hover:underline"
                    >
                      {product.price !== null ? statusButtonLabel[effectiveStatus] : "Voir"}
                    </Link>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
