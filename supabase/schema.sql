-- ============================================================
-- Garde-manger : schéma Supabase
-- À coller dans Supabase > SQL Editor > New query, puis "Run".
-- Le script peut être relancé sans risque.
-- ============================================================

-- ---------- Table des aliments ----------
create table if not exists public.items (
  id              uuid primary key default gen_random_uuid(),
  owner           uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name            text not null,
  brand           text,
  category        text,
  barcode         text,
  image_url       text,
  -- 'qty' = suivi en quantités, 'level' = suivi en niveaux
  mode            text not null default 'qty' check (mode in ('qty','level')),
  -- mode quantité
  qty             numeric not null default 0,
  unit            text,
  threshold       numeric not null default 0,   -- critique si qty <= threshold
  target          numeric,                      -- quantité visée après réassort
  -- mode niveau : 0 Vide, 1 Bas, 2 Moyen, 3 Plein
  level           smallint not null default 3 check (level between 0 and 3),
  critical_level  smallint not null default 1 check (critical_level between 0 and 3),
  order_qty       numeric not null default 1,   -- quantité à commander (mode niveau, ou mode quantité sans cible)
  auto_reorder    boolean not null default true, -- false : signalé quand le stock est bas, jamais ajouté automatiquement
  -- péremption
  expires_on      date,
  -- Courses U
  u_url           text,
  u_product_name  text,
  u_price         numeric,                      -- prix Courses U relevé par Claude
  u_unit_price    text,                         -- ex. « 2,28 €/l »
  enriched_url    text,                         -- lien Courses U dont les infos ont été recopiées
  enriched_at     timestamptz,
  cart_status     text not null default 'none' check (cart_status in ('none','in_cart','not_found')),
  cart_qty        numeric,                      -- quantité déjà dans le panier Courses U
  cart_added_at   timestamptz,                  -- date du dernier ajout au panier
  cart_note       text,
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- Mise à niveau des bases créées avec une version précédente
alter table public.items add column if not exists cart_added_at timestamptz;
alter table public.items add column if not exists auto_reorder boolean not null default true;
alter table public.items add column if not exists u_price numeric;
alter table public.items add column if not exists u_unit_price text;
alter table public.items add column if not exists enriched_url text;
alter table public.items add column if not exists enriched_at timestamptz;

create index if not exists items_owner_idx on public.items(owner);
create index if not exists items_barcode_idx on public.items(barcode);

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists items_touch on public.items;
create trigger items_touch before update on public.items
  for each row execute function public.touch_updated_at();

alter table public.items enable row level security;
drop policy if exists "items: propriétaire" on public.items;
create policy "items: propriétaire" on public.items
  for all using (owner = auth.uid()) with check (owner = auth.uid());

-- ---------- Jetons pour Claude (remplissage du panier) ----------
create table if not exists public.agent_tokens (
  token      text primary key default (replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-','')),
  owner      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.agent_tokens enable row level security;
drop policy if exists "tokens: propriétaire" on public.agent_tokens;
create policy "tokens: propriétaire" on public.agent_tokens
  for all using (owner = auth.uid()) with check (owner = auth.uid());

-- Quantité à commander (même règle que dans l'appli)
create or replace function public.item_to_order(i public.items) returns numeric
language sql immutable as $$
  select case
    when i.mode = 'qty' and i.target is not null and i.target > i.qty then i.target - i.qty
    else greatest(coalesce(i.order_qty, 1), 1)
  end
$$;

create or replace function public.item_is_critical(i public.items) returns boolean
language sql immutable as $$
  select case when i.mode = 'level' then i.level <= i.critical_level
              else i.qty <= i.threshold end
$$;

-- Liste des aliments à racheter, lisible avec un jeton Claude (sans mot de passe)
drop function if exists public.get_shopping_list(text);
create or replace function public.get_shopping_list(p_token text)
returns table (
  id uuid, name text, brand text, category text, barcode text,
  u_url text, u_product_name text, qty_to_order numeric, qty_missing numeric, unit text,
  cart_status text, cart_qty numeric, cart_added_at timestamptz, cart_note text
)
language sql security definer set search_path = public as $$
  select i.id, i.name, i.brand, i.category, i.barcode,
         i.u_url, i.u_product_name, public.item_to_order(i),
         case when public.item_is_critical(i) and i.auto_reorder
              then greatest(public.item_to_order(i) - case when i.cart_status = 'in_cart' then coalesce(i.cart_qty, 0) else 0 end, 0)
              else 0 end,
         i.unit,
         i.cart_status, i.cart_qty, i.cart_added_at, i.cart_note
  from public.items i
  join public.agent_tokens t on t.owner = i.owner and t.token = p_token
  where (public.item_is_critical(i) and i.auto_reorder) or i.cart_status = 'in_cart'
  order by i.category nulls last, i.name
$$;

-- Mise à jour du statut panier par Claude
drop function if exists public.set_cart_status(text, uuid, text, numeric, text, text, text);
create or replace function public.set_cart_status(
  p_token text, p_id uuid, p_status text,
  p_qty numeric default null, p_u_url text default null,
  p_u_product_name text default null, p_note text default null
) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_owner uuid;
begin
  if p_status not in ('none','in_cart','not_found') then
    raise exception 'statut invalide: %', p_status;
  end if;
  select owner into v_owner from public.agent_tokens where token = p_token;
  if v_owner is null then
    raise exception 'jeton invalide';
  end if;
  update public.items set
    cart_status    = p_status,
    cart_qty       = case when p_status = 'in_cart' then coalesce(p_qty, public.item_to_order(items)) else null end,
    cart_added_at  = case when p_status = 'in_cart' then now() else null end,
    u_url          = coalesce(nullif(p_u_url, ''), u_url),
    u_product_name = coalesce(nullif(p_u_product_name, ''), u_product_name),
    cart_note      = p_note
  where id = p_id and owner = v_owner;
  return found;
end $$;

-- Photos des produits Courses U (récupérées par Claude sur la fiche produit)
-- Aliments qui ont un lien Courses U mais pas encore de photo Courses U ni de photo prise par l'utilisateur
create or replace function public.get_photo_todo(p_token text)
returns table (id uuid, name text, u_url text)
language sql security definer set search_path = public as $$
  select i.id, i.name, i.u_url
  from public.items i
  join public.agent_tokens t on t.owner = i.owner and t.token = p_token
  where i.u_url is not null
    and (i.image_url is null or (i.image_url not like 'data:%' and i.image_url not like 'https://static.coursesu.com/%'))
  order by i.name
$$;

-- Enregistre la photo Courses U (adresse https://static.coursesu.com/…) ; ne remplace jamais une photo prise par l'utilisateur.
-- Complète aussi le code-barres s'il est vide.
create or replace function public.set_item_image(p_token text, p_id uuid, p_image_url text, p_barcode text default null)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_owner uuid;
begin
  if p_image_url is null or p_image_url not like 'https://static.coursesu.com/%' or length(p_image_url) > 1000 then
    raise exception 'image invalide';
  end if;
  select owner into v_owner from public.agent_tokens where token = p_token;
  if v_owner is null then
    raise exception 'jeton invalide';
  end if;
  update public.items set
    image_url = p_image_url,
    barcode   = coalesce(barcode, nullif(p_barcode, ''))
  where id = p_id and owner = v_owner
    and (image_url is null or image_url not like 'data:%');
  return found;
end $$;

revoke all on function public.get_photo_todo(text) from public;
revoke all on function public.set_item_image(text, uuid, text, text) from public;
grant execute on function public.get_photo_todo(text) to anon, authenticated;
grant execute on function public.set_item_image(text, uuid, text, text) to anon, authenticated;

-- Fiches à compléter depuis Courses U : lien renseigné mais infos pas encore recopiées
create or replace function public.get_enrich_todo(p_token text)
returns table (id uuid, name text, u_url text)
language sql security definer set search_path = public as $$
  select i.id, i.name, i.u_url
  from public.items i
  join public.agent_tokens t on t.owner = i.owner and t.token = p_token
  where i.u_url is not null and i.u_url is distinct from i.enriched_url
  order by i.name
$$;

-- Fiches déjà complétées dont le prix n'a pas été relu depuis 7 jours (relues la nuit par la tablette)
create or replace function public.get_price_refresh(p_token text)
returns table (id uuid, name text, u_url text, u_price numeric)
language sql security definer set search_path = public as $$
  select i.id, i.name, i.u_url, i.u_price
  from public.items i
  join public.agent_tokens t on t.owner = i.owner and t.token = p_token
  where i.u_url is not null and i.u_url = i.enriched_url
    and (i.enriched_at is null or i.enriched_at < now() - interval '7 days')
  order by i.enriched_at nulls first
  limit 50
$$;

-- Recopie les infos d'une fiche Courses U. Ne remplace jamais ce que l'utilisateur a saisi
-- (nom, marque, rayon, code-barres, unité, photo prise dans l'appli) ; le prix est toujours mis à jour.
create or replace function public.set_item_info(p_token text, p_id uuid, p_info jsonb)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_owner uuid;
  v_img   text := p_info->>'image_path';
begin
  select owner into v_owner from public.agent_tokens where token = p_token;
  if v_owner is null then
    raise exception 'jeton invalide';
  end if;
  if v_img is not null and (v_img not like '/dw/image/%' or v_img like '%..%' or length(v_img) > 500) then
    v_img := null;
  end if;
  update public.items set
    name           = case when coalesce(trim(name), '') = '' then coalesce(nullif(p_info->>'name', ''), name) else name end,
    brand          = coalesce(brand, nullif(p_info->>'brand', '')),
    category       = coalesce(category, nullif(p_info->>'category', '')),
    barcode        = coalesce(barcode, nullif(p_info->>'barcode', '')),
    unit           = coalesce(unit, nullif(p_info->>'unit', '')),
    image_url      = case when v_img is not null and (image_url is null or image_url not like 'data:%')
                          then 'https://static.coursesu.com' || v_img || '?sw=300&sh=300' else image_url end,
    u_product_name = coalesce(nullif(p_info->>'u_product_name', ''), u_product_name),
    u_price        = coalesce((p_info->>'u_price')::numeric, u_price),
    u_unit_price   = coalesce(nullif(p_info->>'u_unit_price', ''), u_unit_price),
    enriched_url   = u_url,
    enriched_at    = now()
  where id = p_id and owner = v_owner;
  return found;
end $$;

revoke all on function public.get_enrich_todo(text) from public;
revoke all on function public.set_item_info(text, uuid, jsonb) from public;
grant execute on function public.get_enrich_todo(text) to anon, authenticated;
revoke all on function public.get_price_refresh(text) from public;
grant execute on function public.get_price_refresh(text) to anon, authenticated;
grant execute on function public.set_item_info(text, uuid, jsonb) to anon, authenticated;

revoke all on function public.get_shopping_list(text) from public;
revoke all on function public.set_cart_status(text, uuid, text, numeric, text, text, text) from public;
grant execute on function public.get_shopping_list(text) to anon, authenticated;
grant execute on function public.set_cart_status(text, uuid, text, numeric, text, text, text) to anon, authenticated;

-- ---------- Droits des utilisateurs connectés (filtrés par les règles RLS ci-dessus) ----------
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.items, public.agent_tokens to authenticated;

-- ---------- Temps réel (synchronisation entre appareils) ----------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'items'
  ) then
    alter publication supabase_realtime add table public.items;
  end if;
end $$;
