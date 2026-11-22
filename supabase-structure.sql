-- The platform's structure in one place (1.7.286): establishments, their brands, and (already in daftar_branches) the branches.
-- Every device and every module reads it from here; until now the company's name and the shop's own brands lived on each
-- computer (company.json). Paste into Supabase > SQL Editor of the Talabia project and Run. It only adds.

begin;

create table if not exists private.talabia_orgs (
  id          text primary key check (id ~ '^[a-z0-9-]{2,40}$'),
  name        text not null check (length(trim(name)) between 1 and 80),
  data        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists private.talabia_brands (
  key         text primary key check (key ~ '^[a-z0-9-]{2,40}$'),
  org_id      text not null references private.talabia_orgs(id),
  wordmark    text not null check (length(trim(wordmark)) between 1 and 24),
  look        text,
  custom      boolean not null default false,
  paused      boolean not null default false,
  deleted_at  timestamptz,
  data        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- the one establishment there is today, and the brands its branches name
insert into private.talabia_orgs (id, name)
select 'main', coalesce((select name from public.companies where id = private.tf_uuid('company')), 'Cake Village')
on conflict (id) do nothing;
insert into private.talabia_brands (key, org_id, wordmark, custom)
select b.brand, 'main', case b.brand when 'caneles' then 'CANELÉS' when 'chezzz' then 'CHEZZZ' else upper(b.brand) end, b.brand not in ('caneles', 'chezzz')
from (select distinct brand from public.daftar_branches where brand ~ '^[a-z0-9-]{2,40}$') b
on conflict (key) do nothing;

/** The structure, for every signed-in account of the shop: establishments, brands, and each branch's brand. */
create or replace function public.talabia_structure() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not (private.talabia_is_admin() or exists (select 1 from private.talabia_users where user_id = (select auth.uid()))) then
    return null;
  end if;
  return jsonb_build_object(
    'orgs', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name) order by o.created_at) from private.talabia_orgs o), '[]'::jsonb),
    'brands', coalesce((select jsonb_agg(jsonb_build_object('key', b.key, 'org', b.org_id, 'wordmark', b.wordmark, 'look', b.look, 'custom', b.custom,
                                                            'paused', b.paused, 'deleted', b.deleted_at is not null) order by b.created_at) from private.talabia_brands b), '[]'::jsonb));
end $$;
revoke all on function public.talabia_structure() from public, anon;
grant execute on function public.talabia_structure() to authenticated;

/** The owner changes the structure: an establishment's name, a brand (added, renamed, paused, deleted or back). */
create or replace function public.talabia_structure_set(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare k text := p ->> 'kind';
begin
  if not private.talabia_is_admin() then return jsonb_build_object('ok', false, 'error', 'للمالك فقط'); end if;
  if k = 'org' then
    insert into private.talabia_orgs (id, name) values (p ->> 'id', p ->> 'name')
    on conflict (id) do update set name = excluded.name, updated_at = now();
    -- the task module's company carries the same name
    update public.companies set name = p ->> 'name', updated_at = now() where id = private.tf_uuid('company') and p ->> 'id' = 'main';
  elsif k = 'brand' then
    insert into private.talabia_brands (key, org_id, wordmark, look, custom, paused, deleted_at)
    values (p ->> 'key', coalesce(p ->> 'org', 'main'), p ->> 'wordmark', p ->> 'look', coalesce((p ->> 'custom')::boolean, true),
            coalesce((p ->> 'paused')::boolean, false), case when (p ->> 'deleted')::boolean then now() end)
    on conflict (key) do update set org_id = excluded.org_id, wordmark = excluded.wordmark, look = coalesce(excluded.look, private.talabia_brands.look),
      paused = excluded.paused, deleted_at = case when (p ->> 'deleted')::boolean then coalesce(private.talabia_brands.deleted_at, now()) end, updated_at = now();
  else
    return jsonb_build_object('ok', false, 'error', 'unknown');
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.talabia_structure_set(jsonb) from public, anon;
grant execute on function public.talabia_structure_set(jsonb) to authenticated;

commit;

select public.talabia_structure() is null as needs_sign_in, (select count(*) from private.talabia_orgs) orgs, (select count(*) from private.talabia_brands) brands;
