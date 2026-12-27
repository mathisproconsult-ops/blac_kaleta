-- Sketchbook : carnets de croquis à feuilleter, importés depuis un PDF ou un
-- lot d'images.
--
-- Deux tables nouvelles, créées vides : aucune donnée existante n'est
-- modifiée. Le script peut être relancé sans risque.
--
-- Le PDF d'origine n'est jamais envoyé en ligne : il est converti page par
-- page dans le navigateur de l'admin. L'original haute qualité de chaque page
-- va dans le bucket privé "artwork-originals" ; seules les versions
-- filigranées vont dans le bucket public "products".

do $$
begin
  if to_regclass('public.hidden_pages') is null then
    raise exception 'Exécute d''abord la migration 0044_hidden_pages.sql, puis relance celle-ci.';
  end if;
end $$;

create table if not exists public.sketchbooks (
  id bigint generated always as identity primary key,
  title text not null check (length(btrim(title)) > 0),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  -- Import de PDF en cours : sert uniquement à proposer la reprise.
  import_key text,
  import_name text,
  import_total integer,
  import_base integer not null default 0,
  import_finished_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.sketchbook_pages (
  id bigint generated always as identity primary key,
  sketchbook_id bigint not null references public.sketchbooks (id) on delete cascade,
  position integer not null default 0,
  is_cover boolean not null default false,
  caption text not null default '',
  -- Origine de la page (empreinte du PDF ou de l'image + numéro) : une page
  -- déjà importée n'est jamais importée deux fois lors d'une reprise.
  import_key text,
  source_page integer,
  original_path text not null,
  path text not null,
  url text not null,
  thumbnail_path text not null,
  thumbnail_url text not null,
  high_quality_path text not null,
  high_quality_url text not null,
  width integer not null,
  height integer not null,
  high_quality_width integer not null,
  high_quality_height integer not null,
  created_at timestamptz not null default now(),
  unique (sketchbook_id, import_key, source_page)
);

create index if not exists sketchbook_pages_order_idx
  on public.sketchbook_pages (sketchbook_id, position, id);
-- Une seule couverture ajoutée à part par carnet.
create unique index if not exists sketchbook_pages_one_cover_idx
  on public.sketchbook_pages (sketchbook_id) where is_cover;

alter table public.sketchbooks enable row level security;
alter table public.sketchbook_pages enable row level security;

-- Le visiteur ne lit que les colonnes utiles à l'affichage : ni le chemin de
-- l'original, ni le nom du PDF.
revoke all on public.sketchbooks, public.sketchbook_pages from anon;
grant select (id, title, slug, created_at) on public.sketchbooks to anon;
grant select (
  id, sketchbook_id, position, is_cover, caption, url, thumbnail_url,
  high_quality_url, width, height, high_quality_width, high_quality_height
) on public.sketchbook_pages to anon;
grant select, insert, update, delete on public.sketchbooks, public.sketchbook_pages to authenticated;
grant all on public.sketchbooks, public.sketchbook_pages to service_role;

-- Un carnet masqué (table hidden_pages, comme une page) est invisible des
-- visiteurs jusque dans l'API.
drop policy if exists "sketchbooks_select_public" on public.sketchbooks;
create policy "sketchbooks_select_public" on public.sketchbooks
  for select to anon using (
    not exists (select 1 from public.hidden_pages h where h.path = '/sketchbook/' || slug)
  );

drop policy if exists "sketchbook_pages_select_public" on public.sketchbook_pages;
create policy "sketchbook_pages_select_public" on public.sketchbook_pages
  for select to anon using (
    exists (select 1 from public.sketchbooks s where s.id = sketchbook_id)
  );

drop policy if exists "sketchbooks_all_authenticated" on public.sketchbooks;
create policy "sketchbooks_all_authenticated" on public.sketchbooks
  for all to authenticated using (true) with check (true);

drop policy if exists "sketchbook_pages_all_authenticated" on public.sketchbook_pages;
create policy "sketchbook_pages_all_authenticated" on public.sketchbook_pages
  for all to authenticated using (true) with check (true);

-- Enregistre un nouvel ordre de pages en une seule opération.
create or replace function public.reorder_sketchbook_pages(book_id bigint, page_ids bigint[])
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.sketchbook_pages p
  set position = o.rank
  from unnest(page_ids) with ordinality as o (id, rank)
  where p.id = o.id and p.sketchbook_id = book_id;
$$;

revoke all on function public.reorder_sketchbook_pages(bigint, bigint[]) from public, anon;
grant execute on function public.reorder_sketchbook_pages(bigint, bigint[]) to authenticated, service_role;

notify pgrst, 'reload schema';
