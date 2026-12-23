-- Restrict beta data even if anonymous Auth sessions are enabled later.
begin;

drop policy if exists "Lean Bulks accounts only" on public.training_logs;
create policy "Lean Bulks accounts only" on public.training_logs as restrictive
for all to authenticated
using ((select auth.jwt()->>'is_anonymous') is distinct from 'true')
with check ((select auth.jwt()->>'is_anonymous') is distinct from 'true');

drop policy if exists "Lean Bulks accounts only" on public.coach_shares;
create policy "Lean Bulks accounts only" on public.coach_shares as restrictive
for all to authenticated
using ((select auth.jwt()->>'is_anonymous') is distinct from 'true')
with check ((select auth.jwt()->>'is_anonymous') is distinct from 'true');

drop policy if exists "Lean Bulks accounts only" on storage.objects;
create policy "Lean Bulks accounts only" on storage.objects as restrictive
for all to authenticated
using (bucket_id <> 'lean-bulks-progress' or (select auth.jwt()->>'is_anonymous') is distinct from 'true')
with check (bucket_id <> 'lean-bulks-progress' or (select auth.jwt()->>'is_anonymous') is distinct from 'true');

commit;
