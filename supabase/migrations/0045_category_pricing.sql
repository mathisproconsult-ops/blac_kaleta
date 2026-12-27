-- Prix par défaut par catégorie de la Boutique, avec exception par produit.
--
-- products.price reste le prix effectif, celui que lit tout le site (fiche,
-- panier, commande) : un produit "prix de la catégorie" y reçoit une copie du
-- prix de sa catégorie, tenue à jour par les déclencheurs ci-dessous.
--
-- Aucun prix existant ne change : les catégories démarrent sans prix par
-- défaut et tous les produits actuels sont "personnalisés". Les commandes
-- (order_items.unit_price) ne sont pas concernées.
-- Le script peut être relancé sans risque.

alter table public.categories
  add column if not exists default_price numeric(10, 2)
    check (default_price is null or default_price >= 0);

alter table public.products
  add column if not exists price_mode text not null default 'custom'
    check (price_mode in ('custom', 'category')),
  -- Catégorie qui donne son prix au produit (un produit peut en avoir
  -- plusieurs) : mémorisée, pour que réordonner les catégories ne change
  -- jamais un prix.
  add column if not exists price_category_id bigint
    references public.categories(id) on delete set null;

create index if not exists products_price_category_id_idx
  on public.products (price_category_id)
  where price_category_id is not null;

-- Produit créé ou modifié : en mode "category", le prix est toujours celui de
-- la catégorie. Sans prix de catégorie utilisable, ou pour un produit
-- Printify (prix synchronisé depuis Printify), le produit est "custom" et
-- garde son propre prix.
create or replace function public.apply_category_price()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  category_price numeric(10, 2);
begin
  if new.price_mode = 'category' and new.source is distinct from 'printify' then
    select c.default_price into category_price
    from public.categories c
    where c.id = new.price_category_id;
  end if;

  if category_price is null then
    new.price_mode := 'custom';
    new.price_category_id := null;
  else
    new.price := category_price;
  end if;
  return new;
end;
$$;

drop trigger if exists products_apply_category_price on public.products;
create trigger products_apply_category_price
  before insert or update of price, price_mode, price_category_id, source
  on public.products
  for each row
  execute function public.apply_category_price();

-- Prix d'une catégorie modifié : seuls les produits qui en héritent suivent.
-- Prix retiré : ils gardent leur dernier prix et deviennent personnalisés.
create or replace function public.propagate_category_price()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.default_price is null then
    update public.products
    set price_mode = 'custom'
    where price_category_id = new.id and price_mode = 'category';
  else
    update public.products
    set price = new.default_price
    where price_category_id = new.id and price_mode = 'category';
  end if;
  return null;
end;
$$;

drop trigger if exists categories_propagate_price on public.categories;
create trigger categories_propagate_price
  after update of default_price
  on public.categories
  for each row
  when (old.default_price is distinct from new.default_price)
  execute function public.propagate_category_price();

-- Catégorie supprimée : ses produits gardent leur dernier prix.
create or replace function public.release_category_price()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.products
  set price_mode = 'custom'
  where price_category_id = old.id and price_mode = 'category';
  return old;
end;
$$;

drop trigger if exists categories_release_price on public.categories;
create trigger categories_release_price
  before delete
  on public.categories
  for each row
  execute function public.release_category_price();
