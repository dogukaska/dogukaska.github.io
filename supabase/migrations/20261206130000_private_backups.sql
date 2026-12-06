begin;

create table if not exists public.dc_backup_heads (
  user_id uuid not null references auth.users(id) on delete cascade,
  slot text not null,
  revision uuid not null,
  parts integer not null check (parts between 0 and 128),
  updated_at timestamptz not null default now(),
  primary key (user_id, slot)
);

alter table public.dc_backup_heads drop constraint if exists dc_backup_heads_slot_check;
alter table public.dc_backup_heads add constraint dc_backup_heads_slot_check check (slot in ('notes', 'voice', 'profile'));
alter table public.dc_backup_heads enable row level security;
revoke all on public.dc_backup_heads from public, anon, authenticated;
grant select on public.dc_backup_heads to authenticated;
drop policy if exists dc_read_own_head on public.dc_backup_heads;
create policy dc_read_own_head on public.dc_backup_heads for select to authenticated
  using (user_id = (select auth.uid()));

insert into storage.buckets (id, name, public, file_size_limit)
values ('dc-private-backups', 'dc-private-backups', false, 8388608)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists dc_read_own_backup_parts on storage.objects;
drop policy if exists dc_stage_own_backup_parts on storage.objects;
drop policy if exists dc_discard_unused_backup_parts on storage.objects;
drop policy if exists dc_isolate_backup_parts on storage.objects;
drop policy if exists dc_immutable_backup_parts on storage.objects;
drop policy if exists dc_preserve_current_backup_parts on storage.objects;

create policy dc_read_own_backup_parts on storage.objects for select to authenticated
  using (bucket_id = 'dc-private-backups');
create policy dc_stage_own_backup_parts on storage.objects for insert to authenticated
  with check (bucket_id = 'dc-private-backups');
create policy dc_discard_unused_backup_parts on storage.objects for delete to authenticated
  using (bucket_id = 'dc-private-backups');

-- Restrictive policies keep existing permissive policies from opening this bucket.
create policy dc_isolate_backup_parts on storage.objects as restrictive for all
  using (bucket_id <> 'dc-private-backups' or (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id <> 'dc-private-backups' or name ~ (
    '^' || (select auth.uid())::text || '/(notes|voice|profile)/[0-9a-f-]{36}/[0-9]{3}$'
  ));
create policy dc_immutable_backup_parts on storage.objects as restrictive for update
  using (bucket_id <> 'dc-private-backups') with check (bucket_id <> 'dc-private-backups');
create policy dc_preserve_current_backup_parts on storage.objects as restrictive for delete to authenticated
  using (
    bucket_id <> 'dc-private-backups' or not exists (
      select 1 from public.dc_backup_heads h where h.user_id = (select auth.uid())
        and h.slot = (storage.foldername(name))[2] and h.revision::text = (storage.foldername(name))[3]
    )
  );

create or replace function public.dc_commit_backup(
  target_slot text, expected_revision uuid, next_revision uuid, next_parts integer
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  prefix text;
begin
  if owner_id is null or target_slot is null or target_slot not in ('notes', 'voice', 'profile')
    or next_revision is null or next_revision is not distinct from expected_revision
    or next_parts is null or next_parts not between 0 and 128
    or (target_slot <> 'voice' and next_parts = 0)
    or (target_slot = 'profile' and next_parts <> 1) then
    raise exception 'Invalid backup request';
  end if;

  -- Lock the staged object rows against deletion until the new head is committed.
  prefix := owner_id::text || '/' || target_slot || '/' || next_revision::text || '/';
  perform 1 from storage.objects where bucket_id = 'dc-private-backups'
    and starts_with(name, prefix) for share;
  if exists (
    select 1 from pg_catalog.generate_series(0, next_parts - 1) part
      where not exists (
        select 1 from storage.objects where bucket_id = 'dc-private-backups'
          and name = prefix || pg_catalog.lpad(part::text, 3, '0')
      )
  ) then
    raise exception 'Incomplete backup';
  end if;

  if expected_revision is null then
    insert into public.dc_backup_heads(user_id, slot, revision, parts)
      values (owner_id, target_slot, next_revision, next_parts) on conflict do nothing;
  else
    update public.dc_backup_heads set revision = next_revision, parts = next_parts, updated_at = now()
      where user_id = owner_id and slot = target_slot and revision = expected_revision;
  end if;
  return found;
end
$$;
revoke all on function public.dc_commit_backup(text, uuid, uuid, integer) from public, anon;
grant execute on function public.dc_commit_backup(text, uuid, uuid, integer) to authenticated;

create or replace function public.dc_backup_ready() returns boolean
language sql stable set search_path = '' as $$ select true $$;
revoke all on function public.dc_backup_ready() from public;
grant execute on function public.dc_backup_ready() to anon, authenticated;

commit;
