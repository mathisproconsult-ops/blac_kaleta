-- Masquer une page du site public sans la supprimer (Contenu des pages).
-- Une ligne = une page masquée, repérée par son chemin (ex. "/contact",
-- "/a-propos"). Table séparée plutôt qu'une colonne sur "pages" : les pages
-- natives (Œuvres récentes, Boutique, Contact) n'ont pas de ligne dans
-- "pages", et aucune table existante n'a besoin d'être modifiée.
--
-- Table créée vide : toutes les pages restent visibles après la migration.
-- Le script peut être relancé sans risque.

create table if not exists public.hidden_pages (
  path text primary key
    -- L'Accueil ("/") ne peut jamais être masqué.
    check (path like '/_%' and path not like '%/' and path !~ '\s'),
  hidden_at timestamptz not null default now()
);

alter table public.hidden_pages enable row level security;

-- Droits explicites : selon le projet, Supabase n'ouvre plus automatiquement
-- les nouvelles tables à l'API.
grant select on public.hidden_pages to anon, authenticated;
grant insert, delete on public.hidden_pages to authenticated;
grant all on public.hidden_pages to service_role;

-- Lecture publique : le site doit savoir quelles entrées de menu retirer.
drop policy if exists "hidden_pages_select_public" on public.hidden_pages;
create policy "hidden_pages_select_public" on public.hidden_pages
  for select to anon, authenticated using (true);

drop policy if exists "hidden_pages_insert_authenticated" on public.hidden_pages;
create policy "hidden_pages_insert_authenticated" on public.hidden_pages
  for insert to authenticated with check (true);

drop policy if exists "hidden_pages_delete_authenticated" on public.hidden_pages;
create policy "hidden_pages_delete_authenticated" on public.hidden_pages
  for delete to authenticated using (true);
