-- =====================================================================
-- PIXEL LAB — security hardening & production-parity fixes
--
-- Additive migration following 20261207140000_backend_api.sql:
--   1. Start events.state_version at 1 (prevents initial ?v= mismatch).
--   2. Drop jury awards when a submission is hidden.
--   3. Switch touch_event triggers to FOR EACH STATEMENT (reduces row-lock
--      contention) and touch on registration block / session close so open
--      studios kick out blocked/signed-out participants immediately.
--   4. Keep host_pin_hash on admin_wipe (never revert to hardcoded PIN).
--   5. Fix admin_restore: reset activity_log identity sequence, remap
--      category/constraint/award UUIDs by slug across databases (format 3),
--      and validate categories / JSON shapes safely.
--   6. Preserve before_pixel_data on re-submit when no constraint is active.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. state_version starts at 1 so version 0 never collides with missing ?v=
-- ---------------------------------------------------------------------
alter table public.events alter column state_version set default 1;
update public.events set state_version = 1 where state_version = 0;

-- ---------------------------------------------------------------------
-- 2. Hiding a submission removes both its votes and any jury awards
-- ---------------------------------------------------------------------
create or replace function public.drop_votes_of_hidden_submission()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.hidden and not old.hidden then
    delete from public.votes where submission_id = new.id;
    delete from public.award_results where submission_id = new.id;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Statement-level live-state version bumping (avoids per-row lock
--    thrashing on bulk operations and covers block / sign-out kick-outs)
-- ---------------------------------------------------------------------
create or replace function public.touch_current_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  ev uuid;
begin
  select current_event_id into ev from public.app_settings where id;
  if ev is not null then
    update public.events set updated_at = now() where id = ev;
  end if;
  return null;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['demo_guides', 'event_constraints', 'award_results', 'submissions', 'votes'] loop
    execute format('drop trigger if exists trg_%1$s_touch_event on public.%1$I', t);
    execute format(
      'create trigger trg_%1$s_touch_event after insert or update or delete on public.%1$I
       for each statement execute function public.touch_current_event()', t);
  end loop;
end;
$$;

drop trigger if exists trg_users_touch_event on public.users;
create trigger trg_users_touch_event
  after update of pseudonym, category_id, draft_cleared_at on public.users
  for each statement execute function public.touch_current_event();

drop trigger if exists trg_registrations_blocked_touch_event on public.registrations;
create trigger trg_registrations_blocked_touch_event
  after update of blocked on public.registrations
  for each statement execute function public.touch_current_event();

drop trigger if exists trg_sessions_closed_touch_event on public.sessions;
create trigger trg_sessions_closed_touch_event
  after update of status on public.sessions
  for each statement execute function public.touch_current_event();

-- ---------------------------------------------------------------------
-- 4. submit_artwork: preserve prior before_pixel_data when re-submitting
--    after a constraint was cleared
-- ---------------------------------------------------------------------
create or replace function public.submit_artwork(
  p_user_id uuid, p_event_id uuid, p_artwork_id uuid, p_category_id uuid, p_title text,
  p_pixel_data jsonb, p_before jsonb, p_constraint_id uuid, p_compliance text)
returns public.submissions
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.submissions;
  n integer;
begin
  perform pg_advisory_xact_lock(hashtext('pixellab:submit:' || p_event_id::text));

  select * into s from public.submissions where user_id = p_user_id and event_id = p_event_id;
  if found then
    update public.submissions set
      artwork_id = p_artwork_id,
      category_id = p_category_id,
      title = p_title,
      pixel_data = p_pixel_data,
      before_pixel_data = case
        when p_before is not null then p_before
        when p_constraint_id is null then s.before_pixel_data
        else null
      end,
      constraint_id = case
        when p_constraint_id is not null then p_constraint_id
        else s.constraint_id
      end,
      compliance = p_compliance,
      submitted_at = now()
    where id = s.id
    returning * into s;
  else
    select coalesce(max(gallery_number), 0) + 1 into n from public.submissions where event_id = p_event_id;
    insert into public.submissions (artwork_id, user_id, event_id, category_id, title, pixel_data,
                                    before_pixel_data, constraint_id, compliance, gallery_number)
    values (p_artwork_id, p_user_id, p_event_id, p_category_id, p_title, p_pixel_data,
            p_before, p_constraint_id, p_compliance, n)
    returning * into s;
  end if;

  update public.artworks set status = 'submitted', title = p_title where id = p_artwork_id;
  insert into public.artwork_versions (artwork_id, version_type, pixel_data)
  values (p_artwork_id, 'final', p_pixel_data);
  return s;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. admin_wipe: preserve the configured host PIN (never reset to default)
-- ---------------------------------------------------------------------
create or replace function public.admin_wipe(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.wipe_event_data(p_event_id);
  delete from public.team_sessions where role = 'host';
  update public.categories set is_active = true where not is_active;
  update public.events set
    challenge_status = 'not-started', challenge_started_at = null, challenge_duration_min = 40,
    submissions_open = false, gallery_open = false, voting_open = false, results_revealed = false,
    registration_open = true, check_in_open = true, maintenance_on = false,
    maintenance_message = 'The studio is paused for a moment. Please wait for the team''s instructions.',
    announcement_text = null, announcement_at = null
  where id = p_event_id;
  update public.app_settings set host_epoch = host_epoch + 1 where id;
end;
$$;

-- ---------------------------------------------------------------------
-- 6. admin_restore: supports format 2 and 3 (slug-based cross-DB FK
--    remapping), validates category list, and resets activity_log sequence
-- ---------------------------------------------------------------------
create or replace function public.admin_restore(p_event_id uuid, p_data jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  ev jsonb := case when jsonb_typeof(p_data -> 'event') = 'object' then p_data -> 'event' else null end;
  fmt integer;
  cat_refs jsonb := case when jsonb_typeof(p_data -> 'refs' -> 'categories') = 'object' then p_data -> 'refs' -> 'categories' else '{}'::jsonb end;
  con_refs jsonb := case when jsonb_typeof(p_data -> 'refs' -> 'constraints') = 'object' then p_data -> 'refs' -> 'constraints' else '{}'::jsonb end;
  awd_refs jsonb := case when jsonb_typeof(p_data -> 'refs' -> 'awards') = 'object' then p_data -> 'refs' -> 'awards' else '{}'::jsonb end;
  active_cats integer;
begin
  if jsonb_typeof(p_data) <> 'object'
     or p_data ->> 'app' is distinct from 'pixel-lab'
     or jsonb_typeof(p_data -> 'format') <> 'number' then
    raise exception 'Not a Pixel Lab backup';
  end if;

  fmt := (p_data ->> 'format')::integer;
  if fmt not in (2, 3) then
    raise exception 'Unsupported Pixel Lab backup format';
  end if;

  perform public.wipe_event_data(p_event_id);

  create temporary table _cat_map (old_id uuid primary key, new_id uuid not null) on commit drop;
  insert into pg_temp._cat_map (old_id, new_id)
  select k::uuid, c.id
  from jsonb_each_text(cat_refs) as e(k, slug)
  join public.categories c on c.slug = e.slug;

  create temporary table _con_map (old_id uuid primary key, new_id uuid not null) on commit drop;
  insert into pg_temp._con_map (old_id, new_id)
  select k::uuid, c.id
  from jsonb_each_text(con_refs) as e(k, slug)
  join public.constraints c on c.slug = e.slug;

  create temporary table _awd_map (old_id uuid primary key, new_id uuid not null) on commit drop;
  insert into pg_temp._awd_map (old_id, new_id)
  select k::uuid, a.id
  from jsonb_each_text(awd_refs) as e(k, slug)
  join public.awards a on a.slug = e.slug;

  create temporary table _rows (tbl text, row jsonb) on commit drop;
  insert into pg_temp._rows
    select
      t,
      (case when r ? 'event_id' then r || jsonb_build_object('event_id', p_event_id) else r end)
      || case when r ? 'category_id' and (r ->> 'category_id') is not null then
           jsonb_build_object('category_id', coalesce((select m.new_id from pg_temp._cat_map m where m.old_id = (r ->> 'category_id')::uuid), (r ->> 'category_id')::uuid))
         else '{}'::jsonb end
      || case when r ? 'constraint_id' and (r ->> 'constraint_id') is not null then
           jsonb_build_object('constraint_id', coalesce((select m.new_id from pg_temp._con_map m where m.old_id = (r ->> 'constraint_id')::uuid), (r ->> 'constraint_id')::uuid))
         else '{}'::jsonb end
      || case when r ? 'award_id' and (r ->> 'award_id') is not null then
           jsonb_build_object('award_id', coalesce((select m.new_id from pg_temp._awd_map m where m.old_id = (r ->> 'award_id')::uuid), (r ->> 'award_id')::uuid))
         else '{}'::jsonb end
    from unnest(array['registrations', 'users', 'artworks', 'artwork_versions', 'event_constraints',
                      'submissions', 'votes', 'demo_guides', 'award_results', 'activity_log']) t,
         jsonb_array_elements(
           case when jsonb_typeof(p_data -> t) = 'array' then p_data -> t else '[]'::jsonb end
         ) r;

  insert into public.registrations     select (jsonb_populate_record(null::public.registrations, row)).*     from pg_temp._rows where tbl = 'registrations';
  insert into public.users             select (jsonb_populate_record(null::public.users, row)).*             from pg_temp._rows where tbl = 'users';
  insert into public.artworks          select (jsonb_populate_record(null::public.artworks, row - 'session_id' - 'palette_id')).* from pg_temp._rows where tbl = 'artworks';
  insert into public.event_constraints select (jsonb_populate_record(null::public.event_constraints, row)).* from pg_temp._rows where tbl = 'event_constraints';
  insert into public.artwork_versions  select (jsonb_populate_record(null::public.artwork_versions, row)).*  from pg_temp._rows where tbl = 'artwork_versions';
  insert into public.submissions       select (jsonb_populate_record(null::public.submissions, row)).*       from pg_temp._rows where tbl = 'submissions';
  insert into public.votes             select (jsonb_populate_record(null::public.votes, row)).*             from pg_temp._rows v
    where tbl = 'votes'
      and not exists (select 1 from public.submissions s where s.id = (v.row ->> 'submission_id')::uuid and s.hidden);
  insert into public.demo_guides       select (jsonb_populate_record(null::public.demo_guides, row)).*       from pg_temp._rows where tbl = 'demo_guides';
  insert into public.award_results     select (jsonb_populate_record(null::public.award_results, row)).*     from pg_temp._rows a
    where tbl = 'award_results'
      and not exists (select 1 from public.submissions s where s.id = (a.row ->> 'submission_id')::uuid and s.hidden);
  insert into public.activity_log overriding system value
                                       select (jsonb_populate_record(null::public.activity_log, row)).*      from pg_temp._rows where tbl = 'activity_log';

  -- Advance the identity sequence past any restored activity_log ids.
  perform pg_catalog.setval(
    pg_catalog.pg_get_serial_sequence('public.activity_log', 'id'),
    coalesce((select max(id) from public.activity_log), 1),
    exists (select 1 from public.activity_log)
  );

  if ev is not null then
    update public.events e set
      challenge_status = coalesce(ev ->> 'challenge_status', e.challenge_status),
      challenge_started_at = (ev ->> 'challenge_started_at')::timestamptz,
      challenge_duration_min = coalesce((ev ->> 'challenge_duration_min')::int, e.challenge_duration_min),
      current_constraint_id = (ev ->> 'current_constraint_id')::uuid,
      submissions_open = coalesce((ev ->> 'submissions_open')::boolean, false),
      gallery_open = coalesce((ev ->> 'gallery_open')::boolean, false),
      voting_open = coalesce((ev ->> 'voting_open')::boolean, false),
      results_revealed = coalesce((ev ->> 'results_revealed')::boolean, false),
      registration_open = coalesce((ev ->> 'registration_open')::boolean, true),
      check_in_open = coalesce((ev ->> 'check_in_open')::boolean, true),
      maintenance_on = coalesce((ev ->> 'maintenance_on')::boolean, false),
      maintenance_message = coalesce(ev ->> 'maintenance_message', e.maintenance_message),
      announcement_text = ev ->> 'announcement_text',
      announcement_at = (ev ->> 'announcement_at')::timestamptz
    where e.id = p_event_id;
  end if;

  if p_data ? 'categories' and jsonb_typeof(p_data -> 'categories') = 'array' then
    select count(*) into active_cats
    from public.categories c
    where c.slug in (select jsonb_array_elements_text(p_data -> 'categories'));
    if active_cats < 1 then
      raise exception 'At least one category must remain active';
    end if;
    -- "where true": Supabase's safeupdate refuses an UPDATE without WHERE.
    update public.categories c
    set is_active = (c.slug in (select jsonb_array_elements_text(p_data -> 'categories')))
    where true;
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 7. Privileges: service_role only
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
