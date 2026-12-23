-- Run as the project owner on the beta database. All fixtures roll back.
-- Use the Storage API separately for binary upload, download and delete checks.
begin;

insert into auth.users (id, aud, role, email)
values
  ('ae218c13-cb11-49cd-82e0-2d3ca334c3ae','authenticated','authenticated','lean-bulks-policy-a@example.invalid'),
  ('fb901a4d-9735-4544-a1df-b659ebe502be','authenticated','authenticated','lean-bulks-policy-b@example.invalid'),
  ('be6fd778-2efc-4203-8037-de6fbb98bf94','authenticated','authenticated','lean-bulks-policy-c@example.invalid');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"ae218c13-cb11-49cd-82e0-2d3ca334c3ae","role":"authenticated"}', true);
do $$
declare
  a uuid := auth.uid();
  b uuid := 'fb901a4d-9735-4544-a1df-b659ebe502be';
  object_name text := a::text || '/110ed89c-b7db-4b81-b947-7ad447322f67.jpg';
begin
  begin
    insert into public.training_logs(user_id, data) values (a, '{"sessions":{"workout":{}},"body":[]}');
    raise exception 'Training insert accepted before onboarding';
  exception when check_violation then null;
  end;

  begin
    insert into public.training_logs(user_id, data) values (b, '{"sessions":{},"body":[]}');
    raise exception 'Foreign log creation accepted';
  exception when insufficient_privilege then null;
  end;

  insert into public.training_logs(user_id, data) values (a, '{"sessions":{},"body":[]}');
  begin
    update public.training_logs set revision=1, data='{"onboardingComplete":true,"sessions":{},"body":[]}' where user_id=a;
    raise exception 'Onboarding accepted without measurements';
  exception when check_violation then null;
  end;

  begin
    insert into storage.objects(bucket_id, name, owner_id) values ('lean-bulks-progress',object_name,a::text);
    raise exception 'Storage upload accepted before onboarding';
  exception when insufficient_privilege then null;
  end;

  update public.training_logs
  set revision=1, data='{
    "onboardingComplete":true,"trainingDeferred":false,"onboardingBaselineDate":"2026-12-22",
    "sessions":{"sample":{"sets":[3]}},
    "body":[{"date":"2026-12-22","weight":175,"muscle":75,"fat":19.5,"baseline":true}],
    "photos":[{"object":"110ed89c-b7db-4b81-b947-7ad447322f67.jpg"}]
  }' where user_id=a;

  if not exists (
    select 1 from public.training_logs where user_id=a and onboarding_completed_at is not null
      and data#>>'{body,0,weight}'='175' and data#>>'{sessions,sample,sets,0}'='3'
  ) then raise exception 'Owner cannot read the workout and baseline it wrote'; end if;

  insert into storage.objects(bucket_id, name, owner_id) values ('lean-bulks-progress',object_name,a::text);
  if not exists (select 1 from storage.objects where name=object_name) then
    raise exception 'Owner cannot read its stored photo';
  end if;

  insert into public.coach_shares(client_id, coach_id, summary)
  values (a,b,'{"program":"Sample program","sessions28":1,"records":[]}');
end $$;

select set_config('request.jwt.claims',
  '{"sub":"fb901a4d-9735-4544-a1df-b659ebe502be","role":"authenticated"}', true);
do $$
declare
  a uuid := 'ae218c13-cb11-49cd-82e0-2d3ca334c3ae';
  object_name text := a::text || '/110ed89c-b7db-4b81-b947-7ad447322f67.jpg';
begin
  insert into public.training_logs(user_id, data) values (auth.uid(), '{"sessions":{},"body":[]}');
  update public.training_logs set revision=1, data='{
    "onboardingComplete":true,"trainingDeferred":true,"onboardingBaselineDate":"2026-12-22",
    "sessions":{},"body":[{"date":"2026-12-22","weight":150,"muscle":null,"fat":null,"baseline":true}]
  }' where user_id=auth.uid();
  if not exists (select 1 from public.training_logs where data#>>'{body,0,weight}'='150') then
    raise exception 'Explicitly unknown optional measurements were rejected';
  end if;
  if exists (select 1 from public.training_logs where user_id=a) then raise exception 'Cross-account log read'; end if;
  update public.training_logs set revision=2 where user_id=a;
  if found then raise exception 'Cross-account log write'; end if;
  if exists (select 1 from storage.objects where name=object_name) then raise exception 'Cross-account photo read'; end if;
  begin
    insert into storage.objects(bucket_id, name, owner_id)
    values ('lean-bulks-progress',a::text || '/22ec40fd-960c-4ecb-8ba3-85451a5c7bb1.jpg',auth.uid()::text);
    raise exception 'Foreign folder photo write';
  exception when insufficient_privilege then null;
  end;
  if not exists (select 1 from public.coach_shares where client_id=a) then raise exception 'Coaching snapshot unreadable'; end if;
end $$;

select set_config('request.jwt.claims',
  '{"sub":"be6fd778-2efc-4203-8037-de6fbb98bf94","role":"authenticated"}', true);
do $$
begin
  if exists(select 1 from public.training_logs) or exists(select 1 from public.coach_shares)
      or exists(select 1 from storage.objects where bucket_id='lean-bulks-progress') then
    raise exception 'Unrelated signed-in account can see private records';
  end if;
end $$;

-- Supabase anonymous Auth sessions carry the authenticated database role.
select set_config('request.jwt.claims',
  '{"sub":"ae218c13-cb11-49cd-82e0-2d3ca334c3ae","role":"authenticated","is_anonymous":true}', true);
do $$
begin
  if exists(select 1 from public.training_logs)
      or exists(select 1 from public.coach_shares)
      or exists(select 1 from storage.objects where bucket_id='lean-bulks-progress') then
    raise exception 'Anonymous Auth session can see private records';
  end if;
end $$;

set local role anon;
select set_config('request.jwt.claims','{"role":"anon"}',true);
do $$
begin
  begin
    perform 1 from public.training_logs;
    raise exception 'Guest training log read privilege granted';
  exception when insufficient_privilege then null;
  end;
  if exists(select 1 from storage.objects where bucket_id='lean-bulks-progress') then
    raise exception 'Guest can see photo objects';
  end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"ae218c13-cb11-49cd-82e0-2d3ca334c3ae","role":"authenticated"}', true);
do $$
begin
  delete from public.coach_shares where client_id=auth.uid();
  if not found then raise exception 'Owner could not revoke coaching snapshot'; end if;
end $$;

rollback;
select 'PASS: isolation, onboarding, private photo policy and coach snapshot' as outcome;
