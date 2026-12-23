-- Run in the Supabase SQL editor. Each authenticated user owns exactly one log.
begin;
create table if not exists public.training_logs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  revision bigint not null default 0 check (revision >= 0),
  updated_at timestamptz not null default now()
);
alter table public.training_logs enable row level security;
revoke all on public.training_logs from anon, public;
revoke all on public.training_logs from authenticated;
grant select, insert, update on public.training_logs to authenticated;
drop policy if exists "Read own log" on public.training_logs;
create policy "Read own log" on public.training_logs for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Create own log" on public.training_logs;
create policy "Create own log" on public.training_logs for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Update own log" on public.training_logs;
create policy "Update own log" on public.training_logs for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Explicit, revocable coach summary sharing.
create table if not exists public.coach_shares (
  client_id uuid not null references auth.users(id) on delete cascade,
  coach_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null default '' check (length(display_name) <= 60),
  summary jsonb not null check (jsonb_typeof(summary) = 'object' and octet_length(summary::text) <= 10000),
  updated_at timestamptz not null default now(),
  primary key(client_id, coach_id), check(client_id <> coach_id)
);
alter table public.coach_shares enable row level security;
revoke all on public.coach_shares from public, anon, authenticated;
grant select, insert, update, delete on public.coach_shares to authenticated;
drop policy if exists "Read shared snapshots" on public.coach_shares;
create policy "Read shared snapshots" on public.coach_shares for select to authenticated using ((select auth.uid()) in (client_id, coach_id));
drop policy if exists "Client shares" on public.coach_shares;
create policy "Client shares" on public.coach_shares for insert to authenticated with check ((select auth.uid()) = client_id);
drop policy if exists "Client updates share" on public.coach_shares;
create policy "Client updates share" on public.coach_shares for update to authenticated using ((select auth.uid()) = client_id) with check ((select auth.uid()) = client_id);
drop policy if exists "Client revokes share" on public.coach_shares;
create policy "Client revokes share" on public.coach_shares for delete to authenticated using ((select auth.uid()) = client_id);

-- Lean Bulks 3.0. Server-side onboarding and private progress photo storage.

alter table public.training_logs
  add column if not exists onboarding_completed_at timestamptz;

-- Preserve accounts that completed onboarding before this migration.
update public.training_logs
set onboarding_completed_at = updated_at
where onboarding_completed_at is null
  and data->'onboardingComplete' = 'true'::jsonb;

create schema if not exists lean_bulks_private;
revoke all on schema lean_bulks_private from public, anon, authenticated;

create or replace function lean_bulks_private.guard_training_log()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  baseline jsonb;
  weight numeric;
  muscle numeric;
  fat numeric;
  is_complete boolean := new.data->'onboardingComplete' is not distinct from 'true'::jsonb;
  is_empty boolean :=
    coalesce(new.data->'sessions' = '{}'::jsonb and new.data->'body' = '[]'::jsonb, false)
    and not (new.data ?| array['programs', 'activeProgram', 'photos', 'wellness', 'assessment']);
begin
  if tg_op = 'INSERT' then
    if not is_empty or is_complete or new.revision <> 0 then
      raise exception 'Initialize an empty log before onboarding' using errcode = '23514';
    end if;
    new.onboarding_completed_at := null;
    return new;
  end if;

  if new.revision <> old.revision + 1 then
    raise exception 'Unexpected training log revision' using errcode = '23514';
  end if;

  if not is_complete then
    if not is_empty then
      raise exception 'Complete onboarding before logging training data' using errcode = '23514';
    end if;
    new.onboarding_completed_at := null;
    return new;
  end if;

  if old.onboarding_completed_at is not null then
    new.onboarding_completed_at := old.onboarding_completed_at;
    return new;
  end if;

  if jsonb_typeof(new.data->'body') is distinct from 'array'
      or jsonb_typeof(new.data->'trainingDeferred') is distinct from 'boolean'
      or jsonb_typeof(new.data->'onboardingBaselineDate') is distinct from 'string'
      or new.data->>'onboardingBaselineDate' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'Onboarding requires a dated baseline' using errcode = '23514';
  end if;

  select entry into baseline
  from jsonb_array_elements(new.data->'body') as m(entry)
  where entry->>'date' = new.data->>'onboardingBaselineDate'
    and entry->'baseline' = 'true'::jsonb
  limit 1;

  if jsonb_typeof(baseline->'weight') is distinct from 'number'
      or coalesce(jsonb_typeof(baseline->'muscle'), '') not in ('number', 'null')
      or coalesce(jsonb_typeof(baseline->'fat'), '') not in ('number', 'null') then
    raise exception 'Enter body weight and record the status of both optional measurements'
      using errcode = '23514';
  end if;

  weight := (baseline->>'weight')::numeric;
  muscle := (baseline->>'muscle')::numeric;
  fat := (baseline->>'fat')::numeric;
  if weight not between 1 and 1000 or muscle not between 1 and weight
      or fat not between 0.1 and 80 or muscle > weight * (1 - fat / 100) + 0.1 then
    raise exception 'Invalid onboarding measurements' using errcode = '23514';
  end if;

  new.onboarding_completed_at := now();
  return new;
end;
$$;

revoke all on function lean_bulks_private.guard_training_log() from public, anon, authenticated;
drop trigger if exists lean_bulks_guard_training_log on public.training_logs;
create trigger lean_bulks_guard_training_log
before insert or update on public.training_logs
for each row execute function lean_bulks_private.guard_training_log();

revoke insert, update on public.training_logs from authenticated;
grant insert (user_id, data, revision), update (data, revision, updated_at)
on public.training_logs to authenticated;

create index if not exists coach_shares_coach_id_idx on public.coach_shares(coach_id);

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('lean-bulks-progress', 'lean-bulks-progress', false, 262144, array['image/jpeg'])
on conflict (id) do update
set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- The restrictive policy prevents another project's permissive storage policy from
-- accidentally opening this bucket to either a different account or a guest.
drop policy if exists "Lean Bulks photo boundary" on storage.objects;
create policy "Lean Bulks photo boundary" on storage.objects as restrictive
for all to anon, authenticated
using (
  bucket_id <> 'lean-bulks-progress'
  or (owner_id = (select auth.uid())::text and split_part(name, '/', 1) = (select auth.uid())::text)
)
with check (
  bucket_id <> 'lean-bulks-progress'
  or (owner_id = (select auth.uid())::text and split_part(name, '/', 1) = (select auth.uid())::text)
);

drop policy if exists "Lean Bulks read own photos" on storage.objects;
create policy "Lean Bulks read own photos" on storage.objects for select to authenticated
using (bucket_id = 'lean-bulks-progress' and owner_id = (select auth.uid())::text
  and split_part(name, '/', 1) = (select auth.uid())::text);

drop policy if exists "Lean Bulks upload own photos after onboarding" on storage.objects;
create policy "Lean Bulks upload own photos after onboarding" on storage.objects for insert to authenticated
with check (
  bucket_id = 'lean-bulks-progress' and owner_id = (select auth.uid())::text
  and split_part(name, '/', 1) = (select auth.uid())::text
  and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}[.]jpg$'
  and exists (
    select 1 from public.training_logs
    where user_id = (select auth.uid()) and onboarding_completed_at is not null
  )
);

drop policy if exists "Lean Bulks delete own unlinked photos" on storage.objects;
create policy "Lean Bulks delete own unlinked photos" on storage.objects for delete to authenticated
using (
  bucket_id = 'lean-bulks-progress' and owner_id = (select auth.uid())::text
  and split_part(name, '/', 1) = (select auth.uid())::text
  and not exists (
    select 1 from public.training_logs
    where user_id = (select auth.uid())
      and data->'photos' @> jsonb_build_array(jsonb_build_object('object', split_part(name, '/', 2)))
  )
);

commit;
