-- =====================================================================
-- PIXEL LAB — backend API support
--
-- Sessions (participants and team), rate limiting and IP bans, security
-- events, live-state assembly, atomic submission numbering, and the
-- administrator's reset / wipe / restore operations.
--
-- Every function here is SECURITY DEFINER with an empty search_path and is
-- executable by service_role only (the Next.js server). The publishable key
-- cannot reach any table or function.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Columns used by the API
-- ---------------------------------------------------------------------
alter table public.users
  -- Client timestamp (ms) of an administrator "clear drawing": older
  -- autosaves are ignored so the cleared drawing doesn't come back.
  add column if not exists draft_cleared_at bigint not null default 0;

alter table public.submissions
  -- Server-side constraint check (same rules as the editor). null = OK.
  add column if not exists compliance text;

alter table public.sessions
  add column if not exists ip         text,
  add column if not exists user_agent text;

-- Size and length limits (defence in depth: the API checks them first).
alter table public.submissions drop constraint if exists submissions_title_check;
alter table public.submissions add constraint submissions_title_check
  check (char_length(title) between 2 and 40);
alter table public.submissions drop constraint if exists submissions_size_check;
alter table public.submissions add constraint submissions_size_check
  check (pg_column_size(pixel_data) <= 262144 and pg_column_size(before_pixel_data) <= 262144);
alter table public.artworks drop constraint if exists artworks_size_check;
alter table public.artworks add constraint artworks_size_check
  check (pg_column_size(pixel_data) <= 262144 and pg_column_size(layers) <= 2097152);
alter table public.artwork_versions drop constraint if exists artwork_versions_size_check;
alter table public.artwork_versions add constraint artwork_versions_size_check
  check (pg_column_size(pixel_data) <= 262144);
alter table public.demo_guides drop constraint if exists demo_guides_size_check;
alter table public.demo_guides add constraint demo_guides_size_check
  check (pg_column_size(guide_data) <= 262144);
alter table public.activity_log drop constraint if exists activity_log_action_check;
alter table public.activity_log add constraint activity_log_action_check
  check (char_length(action) <= 500);

-- One "before constraint" snapshot per artwork and announcement.
create unique index if not exists uq_artwork_versions_before
  on public.artwork_versions(artwork_id, event_constraint_id)
  where version_type = 'before_constraint';

-- ---------------------------------------------------------------------
-- 2. Team sessions (hosts / administrator), opened with a PIN
-- ---------------------------------------------------------------------
create table if not exists public.team_sessions (
  id         uuid primary key default gen_random_uuid(),
  role       text not null check (role in ('host', 'admin')),
  -- SHA-256 of the cookie token; the token itself is never stored.
  token_hash text not null unique,
  -- Host sessions are valid while this equals app_settings.host_epoch.
  host_epoch integer not null default 0,
  ip         text,
  user_agent text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '12 hours'),
  revoked_at timestamptz
);

-- ---------------------------------------------------------------------
-- 3. Rate limiting, IP bans and security events
-- ---------------------------------------------------------------------
create table if not exists public.rate_limits (
  key          text primary key,
  window_start timestamptz not null default now(),
  hits         integer not null default 0
);

create table if not exists public.ip_bans (
  ip           text primary key,
  reason       text not null,
  banned_until timestamptz not null,
  created_by   text not null default 'system' check (created_by in ('system', 'admin')),
  created_at   timestamptz not null default now()
);

create table if not exists public.security_events (
  id         bigint generated always as identity primary key,
  ip         text,
  kind       text not null,
  detail     text,
  created_at timestamptz not null default now()
);

create index if not exists idx_security_events_created on public.security_events(created_at desc);

-- Fixed-window counter. Counts a hit (unless p_peek) and says whether the
-- caller is still within p_limit hits per p_window_seconds.
create or replace function public.rate_limit_hit(
  p_key text, p_limit integer, p_window_seconds integer, p_peek boolean default false)
returns table (o_allowed boolean, o_hits integer, o_retry_after integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.rate_limits;
  win interval := make_interval(secs => p_window_seconds);
begin
  if p_peek then
    select * into r from public.rate_limits where key = p_key;
    if not found or r.window_start < now() - win then
      return query select true, 0, 0;
      return;
    end if;
  else
    insert into public.rate_limits as rl (key, window_start, hits)
    values (p_key, now(), 1)
    on conflict (key) do update set
      hits         = case when rl.window_start < now() - win then 1 else rl.hits + 1 end,
      window_start = case when rl.window_start < now() - win then now() else rl.window_start end
    returning * into r;
  end if;
  -- A peek asks "may one more go through?"; a hit asks "was this one allowed?".
  return query select
    case when p_peek then r.hits < p_limit else r.hits <= p_limit end,
    r.hits,
    greatest(0, ceil(extract(epoch from (r.window_start + win - now()))))::integer;
end;
$$;

-- Housekeeping, called now and then by the server.
create or replace function public.prune_security_data()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.rate_limits     where window_start < now() - interval '1 day';
  delete from public.ip_bans         where banned_until < now() - interval '1 day';
  delete from public.security_events where created_at   < now() - interval '30 days';
  delete from public.team_sessions   where expires_at   < now() - interval '1 day' or revoked_at < now() - interval '1 day';
  delete from public.sessions        where expires_at   < now() - interval '7 days';
$$;

-- ---------------------------------------------------------------------
-- 4. Live state: every change bumps events.state_version
-- ---------------------------------------------------------------------
create or replace function public.bump_state_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.state_version := old.state_version + 1;
  return new;
end;
$$;

drop trigger if exists trg_events_bump_version on public.events;
create trigger trg_events_bump_version
  before update on public.events
  for each row execute function public.bump_state_version();

-- Changes elsewhere that pages show (guide, announcements, awards,
-- artworks, votes, pseudonyms) touch the event row, which bumps it.
create or replace function public.touch_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  ev uuid;
begin
  if tg_op = 'DELETE' then
    ev := old.event_id;
  else
    ev := new.event_id;
  end if;
  if ev is null then
    update public.events set updated_at = now() where true;
  else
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
       for each row execute function public.touch_event()', t);
  end loop;
end;
$$;

-- users: only a pseudonym or category change matters to other pages.
drop trigger if exists trg_users_touch_event on public.users;
create trigger trg_users_touch_event
  after update of pseudonym, category_id on public.users
  for each row execute function public.touch_event();

-- categories have no event: touching all events is fine (one event).
create or replace function public.touch_all_events()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.events set updated_at = now() where true;
  return null;
end;
$$;

drop trigger if exists trg_categories_touch_event on public.categories;
create trigger trg_categories_touch_event
  after update of is_active on public.categories
  for each statement execute function public.touch_all_events();

-- The whole event state as the app's EventState JSON (lib/types.ts).
create or replace function public.live_state(p_event_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'version', e.state_version,
    'challenge', jsonb_build_object(
      'status', e.challenge_status,
      'startedAt', (extract(epoch from e.challenge_started_at) * 1000)::bigint,
      'durationMin', e.challenge_duration_min),
    'constraint', (
      select jsonb_build_object(
        'id', c.slug,
        'announcementId', ec.id,
        'announcedAt', (extract(epoch from ec.announced_at) * 1000)::bigint)
      from public.event_constraints ec
      join public.constraints c on c.id = ec.constraint_id
      where ec.id = e.current_constraint_id),
    'submissionsOpen', e.submissions_open,
    'galleryOpen', e.gallery_open,
    'votingOpen', e.voting_open,
    'guide', coalesce(
      (select jsonb_build_object(
         'active', g.is_active,
         'color', g.color,
         'opacity', g.opacity,
         'doc', case when jsonb_typeof(g.guide_data) = 'object' then g.guide_data else null end)
       from public.demo_guides g where g.event_id = e.id),
      jsonb_build_object('active', false, 'color', 'cyan', 'opacity', 0.3, 'doc', null)),
    'awards', jsonb_build_object(
      'bestPixelArt', (select ar.submission_id from public.award_results ar
                       join public.awards a on a.id = ar.award_id
                       where a.slug = 'best-pixel-art' and ar.event_id = e.id),
      'mostCreative', (select ar.submission_id from public.award_results ar
                       join public.awards a on a.id = ar.award_id
                       where a.slug = 'most-creative' and ar.event_id = e.id),
      'revealed', e.results_revealed),
    'announcement', case when e.announcement_text is null then null else jsonb_build_object(
      'id', md5(e.announcement_text || coalesce(e.announcement_at::text, '')),
      'text', e.announcement_text,
      'at', (extract(epoch from e.announcement_at) * 1000)::bigint) end,
    'maintenance', jsonb_build_object('on', e.maintenance_on, 'message', e.maintenance_message),
    'categories', coalesce(
      (select jsonb_agg(c.slug order by c.position) from public.categories c where c.is_active and c.slug is not null),
      '[]'::jsonb),
    'registrationOpen', e.registration_open,
    'checkInOpen', e.check_in_open)
  from public.events e
  where e.id = p_event_id;
$$;

-- ---------------------------------------------------------------------
-- 5. Submission: atomic, stable gallery numbers, re-submit replaces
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
  -- Serialises submissions of one event so numbers never collide.
  perform pg_advisory_xact_lock(hashtext('pixellab:submit:' || p_event_id::text));

  select * into s from public.submissions where user_id = p_user_id and event_id = p_event_id;
  if found then
    update public.submissions set
      artwork_id = p_artwork_id, category_id = p_category_id, title = p_title,
      pixel_data = p_pixel_data, before_pixel_data = p_before,
      constraint_id = p_constraint_id, compliance = p_compliance, submitted_at = now()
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
-- 6. Administrator operations
-- ---------------------------------------------------------------------

-- Live event back to the start; people, drawings and artworks are kept.
create or replace function public.admin_reset_event(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.events set
    challenge_status = 'not-started', challenge_started_at = null, challenge_duration_min = 40,
    current_constraint_id = null, submissions_open = false, gallery_open = false,
    voting_open = false, results_revealed = false
  where id = p_event_id;
  delete from public.demo_guides   where event_id = p_event_id;
  delete from public.award_results where event_id = p_event_id;
end;
$$;

-- Deletes every row of the event (people, drawings, artworks, votes, log).
create or replace function public.wipe_event_data(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.events set current_constraint_id = null where id = p_event_id;
  delete from public.votes             where event_id = p_event_id;
  delete from public.award_results     where event_id = p_event_id;
  delete from public.submissions       where event_id = p_event_id;
  delete from public.artworks          where event_id = p_event_id;
  delete from public.sessions          where event_id = p_event_id;
  delete from public.users             where event_id = p_event_id;
  delete from public.registrations     where event_id = p_event_id;
  delete from public.event_constraints where event_id = p_event_id;
  delete from public.demo_guides       where event_id = p_event_id;
  delete from public.activity_log      where event_id = p_event_id or event_id is null;
end;
$$;

-- Everything of the event is deleted and the settings go back to default.
-- Administrator sessions are kept; hosts are signed out.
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
  update public.app_settings set
    host_pin_hash = extensions.crypt('945610', extensions.gen_salt('bf')),
    host_epoch = host_epoch + 1
  where id;
end;
$$;

-- Restores a backup made by the dashboard (GET /api/admin/export) into the
-- current event: wipes it first, then inserts every row with its id.
create or replace function public.admin_restore(p_event_id uuid, p_data jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  ev jsonb := p_data -> 'event';
begin
  if p_data ->> 'app' is distinct from 'pixel-lab' or (p_data ->> 'format')::int is distinct from 2 then
    raise exception 'Not a Pixel Lab backup';
  end if;

  perform public.wipe_event_data(p_event_id);

  -- Rows of the backup, moved to the current event.
  create temporary table _rows (tbl text, row jsonb) on commit drop;
  insert into _rows
    select t, case when r ? 'event_id' then r || jsonb_build_object('event_id', p_event_id) else r end
    from unnest(array['registrations', 'users', 'artworks', 'artwork_versions', 'event_constraints',
                      'submissions', 'votes', 'demo_guides', 'award_results', 'activity_log']) t,
         jsonb_array_elements(coalesce(p_data -> t, '[]'::jsonb)) r;

  insert into public.registrations     select (jsonb_populate_record(null::public.registrations, row)).*     from _rows where tbl = 'registrations';
  insert into public.users             select (jsonb_populate_record(null::public.users, row)).*             from _rows where tbl = 'users';
  -- Sessions are not restored: everyone checks in again.
  insert into public.artworks          select (jsonb_populate_record(null::public.artworks, row - 'session_id')).* from _rows where tbl = 'artworks';
  insert into public.event_constraints select (jsonb_populate_record(null::public.event_constraints, row)).* from _rows where tbl = 'event_constraints';
  insert into public.artwork_versions  select (jsonb_populate_record(null::public.artwork_versions, row)).*  from _rows where tbl = 'artwork_versions';
  insert into public.submissions       select (jsonb_populate_record(null::public.submissions, row)).*       from _rows where tbl = 'submissions';
  -- Votes for hidden artworks were removed when they were hidden.
  insert into public.votes             select (jsonb_populate_record(null::public.votes, row)).*             from _rows v
    where tbl = 'votes'
      and not exists (select 1 from public.submissions s where s.id = (v.row ->> 'submission_id')::uuid and s.hidden);
  insert into public.demo_guides       select (jsonb_populate_record(null::public.demo_guides, row)).*       from _rows where tbl = 'demo_guides';
  insert into public.award_results     select (jsonb_populate_record(null::public.award_results, row)).*     from _rows where tbl = 'award_results';
  insert into public.activity_log overriding system value
                                       select (jsonb_populate_record(null::public.activity_log, row)).*      from _rows where tbl = 'activity_log';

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

  update public.categories c set is_active = (c.slug in (select jsonb_array_elements_text(p_data -> 'categories')))
  where p_data ? 'categories';
end;
$$;

-- Drafts for the dashboard, with the layer count instead of every layer.
create or replace function public.admin_draft_summaries(p_event_id uuid)
returns table (user_id uuid, pixel_data jsonb, client_updated_at bigint, layer_count integer)
language sql
stable
security definer
set search_path = ''
as $$
  select a.user_id, a.pixel_data, a.client_updated_at,
         coalesce(jsonb_array_length(case when jsonb_typeof(a.layers) = 'array' then a.layers end), 1)
  from public.artworks a
  where a.event_id = p_event_id;
$$;

-- Presence ("online now"): called by the live endpoint, throttled.
create or replace function public.touch_participant(p_token_hash text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.users u set last_seen_at = now()
  from public.sessions s
  where s.session_token = p_token_hash and s.status = 'active' and s.expires_at > now() and u.id = s.user_id;
$$;

-- ---------------------------------------------------------------------
-- 7. Security: RLS, server-only privileges, nothing for the public key
-- ---------------------------------------------------------------------
alter table public.team_sessions   enable row level security;
alter table public.rate_limits     enable row level security;
alter table public.ip_bans         enable row level security;
alter table public.security_events enable row level security;

grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- Functions are executable by PUBLIC by default in Postgres: close that.
alter default privileges in schema public revoke execute on functions from public;
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;

revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
