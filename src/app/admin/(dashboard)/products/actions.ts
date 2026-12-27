"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { blurStoredImage, protectAndStoreArtworkImage } from "@/lib/artwork-storage";
import { getCategoryPrices, getProductPriceSources, resolvePriceCategory } from "@/lib/category-pricing";
import { deriveStatus, STATUS_ORDER, type ProductStatus } from "./status";

type SupabaseClient = Awaited<ReturnType<typeof createClient>>;

function parseCategoryIds(formData: FormData): number[] {
  return formData
    .getAll("categoryIds")
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value));
}

function parseOptionGroupIds(formData: FormData): number[] {
  return formData
    .getAll("optionGroupIds")
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value));
}

function productFieldsFromFormData(formData: FormData) {
  const title = formData.get("title");
  const price = formData.get("price");
  const stock = formData.get("stock");
  const description = formData.get("description");
  const year = formData.get("year");
  const techniqueId = formData.get("technique_id");

  if (typeof title !== "string" || !title.trim()) return null;

  return {
    title: title.trim(),
    price: typeof price === "string" && price ? Number(price) : null,
    stock: typeof stock === "string" && stock ? Number(stock) : 0,
    description:
      typeof description === "string" && description.trim()
        ? description.trim()
        : null,
    year: typeof year === "string" && year ? Number(year) : null,
    technique_id:
      typeof techniqueId === "string" && techniqueId ? Number(techniqueId) : null,
    is_for_sale: formData.get("is_for_sale") === "on",
    show_in_recent_works: formData.get("show_in_recent_works") === "on",
    featured_home: formData.get("featured_home") === "on",
  };
}

type UploadedImage = { path: string; url: string; filename: string; mimeType: string };

function parseUploadedImages(formData: FormData): UploadedImage[] {
  const raw = formData.get("uploadedImages");
  if (typeof raw !== "string" || !raw) return [];

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is UploadedImage =>
        typeof item?.path === "string" &&
        typeof item?.url === "string" &&
        typeof item?.filename === "string" &&
        typeof item?.mimeType === "string",
    );
  } catch {
    return [];
  }
}

// Les photos sont envoyées directement du navigateur vers Supabase Storage
// (ImageUploadField), pour ne pas faire transiter le fichier par le corps
// de la Server Action — limité côté plateforme d'hébergement. Cette
// fonction se contente d'enregistrer les métadonnées déjà en ligne.
// (protectAndStoreArtworkImage vit dans @/lib/artwork-storage — partagée
// avec les entrées Photo d'Œuvres récentes.)

// La colonne original_path peut ne pas encore exister si la migration 0029
// n'a pas été appliquée, ni thumbnail_path/thumbnail_url (migration 0038)
// ni high_quality_* (migration 0043) : on retente avec de moins en moins
// de colonnes plutôt que de perdre la photo (même filet de sécurité que
// pour les autres colonnes ajoutées après coup).
async function insertProductImage(
  supabase: SupabaseClient,
  row: {
    product_id: number;
    path: string;
    url: string;
    original_path: string | null;
    thumbnail_path: string | null;
    thumbnail_url: string | null;
    width: number | null;
    height: number | null;
    high_quality_path: string | null;
    high_quality_url: string | null;
    high_quality_width: number | null;
    high_quality_height: number | null;
    position: number;
  },
) {
  const { error } = await supabase.from("product_images").insert(row);
  if (error) {
    console.error("insertProductImage", error);
    const {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      high_quality_path: _hqp,
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      high_quality_url: _hqu,
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      high_quality_width: _hqw,
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      high_quality_height: _hqh,
      ...withoutHq
    } = row;
    const { error: retryError } = await supabase.from("product_images").insert(withoutHq);
    if (retryError) {
      console.error("insertProductImage retry", retryError);
      const { product_id, path, url, position } = row;
      await supabase.from("product_images").insert({ product_id, path, url, position });
    }
  }
}

async function attachUploadedImages(
  supabase: SupabaseClient,
  productId: number,
  images: UploadedImage[],
  startPosition: number,
) {
  let position = startPosition;
  for (const image of images) {
    const stored = await protectAndStoreArtworkImage(
      supabase,
      String(productId),
      image.path,
      image.mimeType,
    );

    await insertProductImage(supabase, {
      product_id: productId,
      path: stored?.path ?? image.path,
      url: stored?.url ?? image.url,
      original_path: stored?.originalPath ?? null,
      thumbnail_path: stored?.thumbnailPath ?? null,
      thumbnail_url: stored?.thumbnailUrl ?? null,
      width: stored?.width ?? null,
      height: stored?.height ?? null,
      high_quality_path: stored?.highQualityPath ?? null,
      high_quality_url: stored?.highQualityUrl ?? null,
      high_quality_width: stored?.highQualityWidth ?? null,
      high_quality_height: stored?.highQualityHeight ?? null,
      position,
    });
    position += 1;

    // Toute nouvelle photo uploadée depuis le formulaire produit rejoint
    // automatiquement la Médiathèque, déjà associée au produit — avec
    // l'upload brut d'origine, pas la copie protégée.
    await supabase.from("media").insert({
      filename: image.filename,
      path: image.path,
      url: image.url,
      mime_type: image.mimeType,
      kind: image.mimeType === "image/gif" ? "gif" : "image",
      product_id: productId,
    });
  }
}

async function attachLibraryMedia(
  supabase: SupabaseClient,
  productId: number,
  mediaIds: number[],
  startPosition: number,
) {
  if (mediaIds.length === 0) return;

  const { data: mediaRows } = await supabase
    .from("media")
    .select("id, path, url, mime_type")
    .in("id", mediaIds);

  if (!mediaRows) return;

  let position = startPosition;
  for (const media of mediaRows) {
    const stored = await protectAndStoreArtworkImage(
      supabase,
      String(productId),
      media.path,
      media.mime_type ?? "image/jpeg",
    );

    await insertProductImage(supabase, {
      product_id: productId,
      path: stored?.path ?? media.path,
      url: stored?.url ?? media.url,
      original_path: stored?.originalPath ?? null,
      thumbnail_path: stored?.thumbnailPath ?? null,
      thumbnail_url: stored?.thumbnailUrl ?? null,
      width: stored?.width ?? null,
      height: stored?.height ?? null,
      high_quality_path: stored?.highQualityPath ?? null,
      high_quality_url: stored?.highQualityUrl ?? null,
      high_quality_width: stored?.highQualityWidth ?? null,
      high_quality_height: stored?.highQualityHeight ?? null,
      position,
    });
    position += 1;

    await supabase.from("media").update({ product_id: productId }).eq("id", media.id);
  }
}

function parseMediaIds(formData: FormData): number[] {
  return formData
    .getAll("mediaIds")
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value));
}

async function syncCategories(
  supabase: SupabaseClient,
  productId: number,
  categoryIds: number[],
) {
  await supabase.from("product_categories").delete().eq("product_id", productId);
  if (categoryIds.length > 0) {
    await supabase.from("product_categories").insert(
      categoryIds.map((categoryId) => ({
        product_id: productId,
        category_id: categoryId,
      })),
    );
  }
}

// Appel indépendant du reste des champs produit : les colonnes peuvent ne pas
// encore exister (migration 0045), auquel cas le prix saisi, déjà enregistré,
// reste simplement un prix personnalisé. À appeler après syncCategories.
//
// La catégorie qui donne le prix est revérifiée ici (cochée, avec un prix) et
// le montant lui-même est posé par la base : le navigateur ne le décide pas.
// Le prix personnalisé est renvoyé avec le mode, car tant que le produit est
// en mode "category", la base ignore tout prix écrit directement.
async function syncPriceSource(
  supabase: SupabaseClient,
  productId: number,
  formData: FormData,
  customPrice: number | null,
) {
  let category: { id: number } | null = null;
  if (formData.get("price_mode") === "category") {
    category = resolvePriceCategory(
      await getCategoryPrices(supabase),
      parseCategoryIds(formData),
      Number(formData.get("price_category_id")) || null,
    );
  }
  const { error } = await supabase
    .from("products")
    .update(
      category
        ? { price_mode: "category", price_category_id: category.id }
        : { price_mode: "custom", price_category_id: null, price: customPrice },
    )
    .eq("id", productId);
  if (error) console.error("syncPriceSource", error);
}

async function syncOptionGroups(
  supabase: SupabaseClient,
  productId: number,
  groupIds: number[],
) {
  await supabase.from("product_option_groups").delete().eq("product_id", productId);
  if (groupIds.length > 0) {
    await supabase.from("product_option_groups").insert(
      groupIds.map((groupId, index) => ({
        product_id: productId,
        group_id: groupId,
        position: index,
      })),
    );
  }
}

// Appel indépendant du reste des champs produit : recent_work_category_id
// peut ne pas encore exister si la migration 0031 n'a pas été appliquée, et
// ne doit pas faire échouer toute la sauvegarde du produit (même filet de
// sécurité que pour le logo dans les paramètres).
async function syncRecentWorkCategory(
  supabase: SupabaseClient,
  productId: number,
  formData: FormData,
) {
  const raw = formData.get("recent_work_category_id");
  const categoryId = typeof raw === "string" && raw ? Number(raw) : null;

  const { error } = await supabase
    .from("products")
    .update({ recent_work_category_id: categoryId })
    .eq("id", productId);

  if (error) console.error("syncRecentWorkCategory", error);
}

// Appel indépendant du reste des champs produit : age_restricted et
// image_blurred_* peuvent ne pas encore exister si la migration 0035 n'a
// pas été appliquée. À l'activation, génère un aperçu flouté de la
// première image (celle utilisée dans la grille Œuvres récentes) à partir
// de la copie déjà protégée (filigranée) — jamais depuis l'original.
//
// Un produit peut être masqué côté public pour deux raisons indépendantes
// (voir oeuvres-recentes/categorie/[id]/page.tsx) : sa propre case +18
// cochée, OU sa catégorie "Œuvres récentes" elle-même marquée +18. Ne
// générer l'aperçu flouté que dans le premier cas laissait le second sans
// aucune image de remplacement (juste le motif de hachures) — c'est le bug
// remonté sur certaines œuvres qui n'affichaient pas le floutage.
async function syncAgeRestricted(supabase: SupabaseClient, productId: number, formData: FormData) {
  const ownCheckbox = formData.get("age_restricted") === "on";

  const rawCategoryId = formData.get("recent_work_category_id");
  const categoryId = typeof rawCategoryId === "string" && rawCategoryId ? Number(rawCategoryId) : null;
  let categoryRestricted = false;
  if (categoryId) {
    const { data: category } = await supabase
      .from("recent_work_categories")
      .select("age_restricted")
      .eq("id", categoryId)
      .maybeSingle();
    categoryRestricted = (category as { age_restricted?: boolean } | null)?.age_restricted ?? false;
  }
  const shouldBlur = ownCheckbox || categoryRestricted;

  let blurred: { path: string; url: string } | null = null;
  if (shouldBlur) {
    const { data: existing } = await supabase
      .from("products")
      .select("image_blurred_path")
      .eq("id", productId)
      .maybeSingle();

    if (!(existing as { image_blurred_path?: string | null } | null)?.image_blurred_path) {
      const { data: firstImage } = await supabase
        .from("product_images")
        .select("path")
        .eq("product_id", productId)
        .order("position", { ascending: true })
        .limit(1)
        .maybeSingle();

      if (firstImage?.path) {
        blurred = await blurStoredImage(supabase, String(productId), "products", firstImage.path);
      }
    }
  }

  const updates: Record<string, unknown> = { age_restricted: ownCheckbox };
  if (blurred) {
    updates.image_blurred_path = blurred.path;
    updates.image_blurred_url = blurred.url;
  } else if (!shouldBlur) {
    updates.image_blurred_path = null;
    updates.image_blurred_url = null;
  }

  const { error } = await supabase.from("products").update(updates).eq("id", productId);
  if (error) console.error("syncAgeRestricted", error);
}

// Appel indépendant du reste des champs produit : is_digital_book et
// digital_file_* peuvent ne pas encore exister si la migration 0036 n'a
// pas été appliquée. Le PDF part dans le bucket privé "artwork-originals"
// (jamais d'URL publique directe) — le même que pour les originaux haute
// résolution des images, déjà hors de portée du public.
async function syncDigitalBook(supabase: SupabaseClient, productId: number, formData: FormData) {
  const isDigitalBook = formData.get("is_digital_book") === "on";
  const file = formData.get("digital_file");

  const updates: Record<string, unknown> = { is_digital_book: isDigitalBook };

  if (file instanceof File && file.size > 0) {
    const { data: existing } = await supabase
      .from("products")
      .select("digital_file_path")
      .eq("id", productId)
      .maybeSingle();
    const previousPath = (existing as { digital_file_path: string | null } | null)?.digital_file_path;

    const path = `digital-books/${productId}/${crypto.randomUUID()}-${file.name}`;
    const { error: uploadError } = await supabase.storage
      .from("artwork-originals")
      .upload(path, file, { contentType: file.type || "application/pdf" });

    if (uploadError) {
      console.error("syncDigitalBook upload", uploadError);
    } else {
      updates.digital_file_path = path;
      updates.digital_file_name = file.name;
      if (previousPath) {
        await supabase.storage.from("artwork-originals").remove([previousPath]);
      }
    }
  }

  const { error } = await supabase.from("products").update(updates).eq("id", productId);
  if (error) console.error("syncDigitalBook", error);
}

export async function createProduct(formData: FormData) {
  const fields = productFieldsFromFormData(formData);
  if (!fields) return;

  const supabase = await createClient();
  const { data: product, error } = await supabase
    .from("products")
    // Statut dérivé du stock dès la création — jamais une valeur par
    // défaut de colonne qui pourrait ne pas correspondre (voir
    // deriveStatus dans ./status.ts).
    .insert({ ...fields, status: deriveStatus("available", fields.stock) })
    .select("id")
    .single();

  if (error || !product) return;

  await syncCategories(supabase, product.id, parseCategoryIds(formData));
  await syncPriceSource(supabase, product.id, formData, fields.price);
  await syncOptionGroups(supabase, product.id, parseOptionGroupIds(formData));
  await syncRecentWorkCategory(supabase, product.id, formData);

  const uploadedImages = parseUploadedImages(formData);
  await attachUploadedImages(supabase, product.id, uploadedImages, 0);
  await attachLibraryMedia(
    supabase,
    product.id,
    parseMediaIds(formData),
    uploadedImages.length,
  );
  await syncAgeRestricted(supabase, product.id, formData);
  await syncDigitalBook(supabase, product.id, formData);

  revalidatePath("/admin/products");
  revalidatePath("/admin/media");
  revalidatePath("/");
  revalidatePath("/boutique");
  revalidatePath("/oeuvres-recentes");

  redirect("/admin/products");
}

export async function updateProduct(id: number, formData: FormData) {
  const fields = productFieldsFromFormData(formData);
  if (!fields) return;

  const supabase = await createClient();

  // Le formulaire principal ne propose pas de champ Statut (seul le stock
  // y est modifié) — sans cette étape, changer le stock ici ne mettait
  // jamais à jour le statut "available"/"out_of_stock" en retour, qui
  // pouvait alors rester périmé (voir deriveStatus dans ./status.ts).
  const { data: existing } = await supabase
    .from("products")
    .select("status")
    .eq("id", id)
    .maybeSingle();
  const currentStatus = (existing as { status?: ProductStatus } | null)?.status ?? "available";

  await supabase
    .from("products")
    .update({ ...fields, status: deriveStatus(currentStatus, fields.stock) })
    .eq("id", id);

  await syncCategories(supabase, id, parseCategoryIds(formData));
  await syncPriceSource(supabase, id, formData, fields.price);
  await syncOptionGroups(supabase, id, parseOptionGroupIds(formData));
  await syncRecentWorkCategory(supabase, id, formData);

  const { count } = await supabase
    .from("product_images")
    .select("id", { count: "exact", head: true })
    .eq("product_id", id);

  const uploadedImages = parseUploadedImages(formData);
  await attachUploadedImages(supabase, id, uploadedImages, count ?? 0);
  await attachLibraryMedia(
    supabase,
    id,
    parseMediaIds(formData),
    (count ?? 0) + uploadedImages.length,
  );
  await syncAgeRestricted(supabase, id, formData);
  await syncDigitalBook(supabase, id, formData);

  revalidatePath("/admin/products");
  revalidatePath(`/admin/products/${id}`);
  revalidatePath("/admin/media");
  revalidatePath("/");
  revalidatePath("/boutique");
  revalidatePath("/oeuvres-recentes");

  redirect(`/admin/products/${id}`);
}

export async function deleteProduct(id: number) {
  const supabase = await createClient();

  const { data: files } = await supabase.storage.from("products").list(String(id));
  if (files && files.length > 0) {
    await supabase.storage
      .from("products")
      .remove(files.map((file) => `${id}/${file.name}`));
  }

  const { data: originalFiles } = await supabase.storage.from("artwork-originals").list(String(id));
  if (originalFiles && originalFiles.length > 0) {
    await supabase.storage
      .from("artwork-originals")
      .remove(originalFiles.map((file) => `${id}/${file.name}`));
  }

  // Requête séparée et best-effort : la colonne peut ne pas encore exister
  // si la migration 0036 n'a pas été appliquée.
  const { data: digitalBookRow } = await supabase
    .from("products")
    .select("digital_file_path")
    .eq("id", id)
    .maybeSingle();
  const digitalFilePath = (digitalBookRow as { digital_file_path: string | null } | null)
    ?.digital_file_path;
  if (digitalFilePath) {
    await supabase.storage.from("artwork-originals").remove([digitalFilePath]);
  }

  await supabase.from("products").delete().eq("id", id);
  revalidatePath("/admin/products");
  revalidatePath("/");
  revalidatePath("/boutique");
  revalidatePath("/oeuvres-recentes");
}

// Le propriétaire du site doit pouvoir récupérer ses originaux haute
// résolution, non filigranés — réservé à l'admin connecté : URL signée
// courte plutôt qu'un accès public au bucket artwork-originals.
export async function getOriginalImageDownloadUrl(
  originalPath: string,
): Promise<{ url: string | null; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase.storage
    .from("artwork-originals")
    .createSignedUrl(originalPath, 60);

  if (error || !data) {
    console.error("getOriginalImageDownloadUrl", error);
    return { url: null, error: "Original introuvable." };
  }

  return { url: data.signedUrl, error: null };
}

export async function deleteProductImage(imageId: number, path: string, originalPath: string | null) {
  const supabase = await createClient();
  await supabase.storage.from("products").remove([path]);
  if (originalPath) {
    await supabase.storage.from("artwork-originals").remove([originalPath]);
  }
  await supabase.from("product_images").delete().eq("id", imageId);
  revalidatePath("/admin/products");
  revalidatePath("/");
}

// Cycle à 3 étapes (normal → réservé → vendu → normal...) plutôt que de
// parcourir les 4 ProductStatus bruts : faire cycler jusqu'à "available"
// ou "out_of_stock" sans connaître le stock réel pouvait forcer un statut
// contredisant le stock (le bug remonté sur "Croisement"). "Normal"
// retombe toujours sur le statut réellement dérivé du stock (voir
// deriveStatus dans ./status.ts).
const CYCLE_STEPS = ["normal", "reserved", "sold"] as const;

export async function cycleProductStatus(
  id: number,
  currentStatus: ProductStatus,
  stock: number,
) {
  const supabase = await createClient();
  const currentStep =
    currentStatus === "reserved" || currentStatus === "sold" ? currentStatus : "normal";
  const currentIndex = CYCLE_STEPS.indexOf(currentStep);
  const nextStep = CYCLE_STEPS[(currentIndex + 1) % CYCLE_STEPS.length];
  const nextStatus = deriveStatus(nextStep === "normal" ? "available" : nextStep, stock);
  await supabase.from("products").update({ status: nextStatus }).eq("id", id);
  revalidatePath("/admin/products");
  revalidatePath("/");
  revalidatePath("/boutique");
}

export async function toggleProductVisibility(
  id: number,
  currentlyVisible: boolean,
) {
  const supabase = await createClient();
  await supabase
    .from("products")
    .update({ is_visible: !currentlyVisible })
    .eq("id", id);

  revalidatePath("/admin/products");
  revalidatePath("/");
  revalidatePath("/boutique");
  revalidatePath("/oeuvres-recentes");
}

export async function quickUpdateProduct(id: number, formData: FormData) {
  const title = formData.get("title");
  const price = formData.get("price");
  const stock = formData.get("stock");
  const status = formData.get("status");

  if (typeof title !== "string" || !title.trim()) return;
  // "auto" (statut géré automatiquement selon le stock) n'est pas un
  // ProductStatus valide en base — seuls "reserved"/"sold" sont des choix
  // explicites admis ici, voir deriveStatus dans ./status.ts.
  if (typeof status !== "string" || (status !== "auto" && !STATUS_ORDER.includes(status as ProductStatus))) {
    return;
  }

  const stockValue = typeof stock === "string" && stock ? Number(stock) : 0;

  const supabase = await createClient();
  await supabase
    .from("products")
    .update({
      title: title.trim(),
      // Champ absent pour un produit au prix de sa catégorie : ne pas y toucher.
      ...(typeof price === "string" ? { price: price ? Number(price) : null } : {}),
      stock: stockValue,
      status: deriveStatus(status === "auto" ? "available" : (status as ProductStatus), stockValue),
    })
    .eq("id", id);

  revalidatePath("/admin/products");
  revalidatePath("/");
  revalidatePath("/boutique");
}

export async function bulkProductAction(formData: FormData) {
  const bulkAction = formData.get("bulk_action");
  const ids = formData
    .getAll("ids")
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value));

  if (ids.length === 0 || typeof bulkAction !== "string") return;

  const supabase = await createClient();

  if (bulkAction === "corbeille") {
    await supabase
      .from("products")
      .update({ deleted_at: new Date().toISOString() })
      .in("id", ids);
  } else if (bulkAction === "restaurer") {
    await supabase.from("products").update({ deleted_at: null }).in("id", ids);
  } else if (bulkAction === "supprimer") {
    for (const id of ids) {
      const { data: files } = await supabase.storage.from("products").list(String(id));
      if (files && files.length > 0) {
        await supabase.storage
          .from("products")
          .remove(files.map((file) => `${id}/${file.name}`));
      }
    }
    await supabase.from("products").delete().in("id", ids);
  } else {
    return;
  }

  revalidatePath("/admin/products");
  revalidatePath("/");
  revalidatePath("/boutique");
  revalidatePath("/oeuvres-recentes");
}

export async function trashProduct(id: number) {
  const supabase = await createClient();
  await supabase
    .from("products")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", id);

  revalidatePath("/admin/products");
  revalidatePath("/");
  revalidatePath("/boutique");
  revalidatePath("/oeuvres-recentes");
}

export async function restoreProduct(id: number) {
  const supabase = await createClient();
  await supabase.from("products").update({ deleted_at: null }).eq("id", id);

  revalidatePath("/admin/products");
  revalidatePath("/");
  revalidatePath("/boutique");
  revalidatePath("/oeuvres-recentes");
}

export async function duplicateProduct(id: number) {
  const supabase = await createClient();
  const { data: original } = await supabase
    .from("products")
    .select(
      "title, price, stock, description, year, technique_id, is_for_sale, show_in_recent_works, featured_home, product_categories(category_id)",
    )
    .eq("id", id)
    .maybeSingle();

  if (!original) return;

  const { data: copy, error } = await supabase
    .from("products")
    .insert({
      title: `${original.title} (copie)`,
      price: original.price,
      stock: original.stock,
      description: original.description,
      year: original.year,
      technique_id: original.technique_id,
      is_for_sale: original.is_for_sale,
      show_in_recent_works: original.show_in_recent_works,
      featured_home: original.featured_home,
      is_visible: false,
    })
    .select("id")
    .single();

  if (error || !copy) return;

  const categoryIds = original.product_categories.map((pc) => pc.category_id);
  await syncCategories(supabase, copy.id, categoryIds);

  // La copie garde la même source de prix (colonnes de la migration 0045).
  const source = (await getProductPriceSources(supabase, [id])).get(id);
  if (source?.price_mode === "category") {
    const { error: sourceError } = await supabase.from("products").update(source).eq("id", copy.id);
    if (sourceError) console.error("duplicateProduct price source", sourceError);
  }

  revalidatePath("/admin/products");
}
