begin;

create table if not exists public.dc_catalog_admin (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null references auth.users (id) on delete cascade
);

alter table public.dc_catalog_admin enable row level security;
revoke all on table public.dc_catalog_admin from public, anon, authenticated;

create or replace function public.dc_is_catalog_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.dc_catalog_admin
    where user_id = (select auth.uid())
  )
$$;

revoke all on function public.dc_is_catalog_admin() from public, anon, authenticated;
grant execute on function public.dc_is_catalog_admin() to authenticated;

notify pgrst, 'reload schema';

commit;
