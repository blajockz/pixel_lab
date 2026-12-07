-- =====================================================================
-- PIXEL LAB — align the schema with the application
--
-- Follows 20261206154124_create_game_tables. Never edit a pushed
-- migration: every change below is additive or guarded so it can run on
-- the database as it is.
--
-- Access model: the browser never touches these tables. Every read and
-- write goes through the Next.js server with the secret key
-- (service_role). RLS stays enabled with no policies, so the publishable
-- key (anon / authenticated) has no access at all.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- 1. Functions: fixed search_path (Supabase security advisor)
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- 2. Current event + team PINs (singleton row)
-- ---------------------------------------------------------------------
alter table public.events
  add column if not exists challenge_status       text not null default 'not-started',
  add column if not exists challenge_started_at   timestamptz,
  add column if not exists challenge_duration_min integer not null default 40,
  add column if not exists gallery_open           boolean not null default false,
  add column if not exists results_revealed       boolean not null default false,
  add column if not exists registration_open      boolean not null default true,
  add column if not exists check_in_open          boolean not null default true,
  add column if not exists maintenance_on         boolean not null default false,
  add column if not exists maintenance_message    text not null
    default 'The studio is paused for a moment. Please wait for the team''s instructions.',
  add column if not exists announcement_text      text,
  add column if not exists announcement_at        timestamptz,
  -- Bumped on every change of the live state so open pages know to refresh.
  add column if not exists state_version          bigint not null default 0;

alter table public.events drop constraint if exists events_challenge_status_check;
alter table public.events add constraint events_challenge_status_check
  check (challenge_status in ('not-started', 'running', 'ended'));
alter table public.events drop constraint if exists events_challenge_duration_check;
alter table public.events add constraint events_challenge_duration_check
  check (challenge_duration_min between 5 and 120);
alter table public.events drop constraint if exists events_announcement_check;
alter table public.events add constraint events_announcement_check
  check (announcement_text is null or char_length(announcement_text) <= 240);

-- The Pixel Lab event itself (only if no event exists yet).
insert into public.events (title, event_date, location)
select 'Pixel Lab', timestamptz '2026-12-09 09:00:00+01', null
where not exists (select 1 from public.events);

create table if not exists public.app_settings (
  id               boolean primary key default true check (id),
  current_event_id uuid references public.events(id) on delete set null,
  -- bcrypt hashes (pgcrypto); compare with verify_team_pin().
  host_pin_hash    text not null,
  admin_pin_hash   text not null,
  -- Bumped to sign every host out.
  host_epoch       integer not null default 0,
  updated_at       timestamptz not null default now()
);

drop trigger if exists trg_app_settings_updated_at on public.app_settings;
create trigger trg_app_settings_updated_at
  before update on public.app_settings
  for each row execute function public.set_updated_at();

insert into public.app_settings (id, current_event_id, host_pin_hash, admin_pin_hash)
select true,
       (select id from public.events order by created_at limit 1),
       extensions.crypt('945610', extensions.gen_salt('bf')),
       extensions.crypt('561789', extensions.gen_salt('bf'))
on conflict (id) do nothing;

-- PIN check / change, callable only by the server (service_role).
create or replace function public.verify_team_pin(p_role text, p_pin text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_role
    when 'host'  then s.host_pin_hash  = extensions.crypt(p_pin, s.host_pin_hash)
    when 'admin' then s.admin_pin_hash = extensions.crypt(p_pin, s.admin_pin_hash)
    else false
  end
  from public.app_settings s
  where s.id;
$$;

create or replace function public.set_team_pin(p_role text, p_pin text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_pin !~ '^[0-9]{4,10}$' then
    raise exception 'The PIN must be 4 to 10 digits';
  end if;
  if p_role = 'host' then
    update public.app_settings set host_pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf')) where id;
  elsif p_role = 'admin' then
    update public.app_settings set admin_pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf')) where id;
  else
    raise exception 'Unknown role %', p_role;
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Registrations (welcome desk) — only these phone numbers can enter
-- ---------------------------------------------------------------------
create table if not exists public.registrations (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references public.events(id) on delete cascade,
  full_name     text not null check (char_length(full_name) between 3 and 80),
  -- Canonical form from lib/phone.ts: 0XXXXXXXXX (Morocco) or +<8–15 digits>.
  phone         text not null check (phone ~ '^(0[0-9]{9}|\+[0-9]{8,15})$'),
  field         text not null check (char_length(field) between 2 and 80),
  academic_year text not null,
  affiliation   text not null check (affiliation in ('intern', 'extern')),
  school        text check (school is null or char_length(school) <= 120),
  blocked       boolean not null default false,
  created_at    timestamptz not null default now(),
  unique (event_id, phone),
  check (affiliation = 'intern' or char_length(coalesce(school, '')) >= 2)
);

create index if not exists idx_registrations_event on public.registrations(event_id);

-- ---------------------------------------------------------------------
-- 4. users (participants): fix the server copy, add what the app needs
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'users' and column_name = 'pseudonyme')
     and not exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'users' and column_name = 'pseudonym') then
    alter table public.users rename column pseudonyme to pseudonym;
  end if;
end;
$$;

alter table public.users
  add column if not exists pseudonym       text,
  add column if not exists role            text not null default 'participant',
  add column if not exists registration_id uuid references public.registrations(id) on delete cascade,
  add column if not exists event_id        uuid references public.events(id) on delete cascade,
  add column if not exists session_code    text,
  add column if not exists category_id     uuid references public.categories(id) on delete set null;

-- The pseudonym is chosen after check-in (setup step 1).
alter table public.users alter column pseudonym drop not null;
alter table public.users drop constraint if exists users_pseudonym_check;
alter table public.users add constraint users_pseudonym_check
  check (pseudonym is null or char_length(pseudonym) between 2 and 20);

alter table public.users drop constraint if exists users_role_check;
alter table public.users add constraint users_role_check
  check (role in ('participant', 'speaker', 'organizer', 'admin'));

alter table public.users drop constraint if exists users_session_code_check;
alter table public.users add constraint users_session_code_check
  check (session_code is null or session_code ~ '^PL-[A-Z2-9]{4}$');

create unique index if not exists uq_users_registration on public.users(registration_id);
create unique index if not exists uq_users_session_code on public.users(session_code);
create index if not exists idx_users_event on public.users(event_id);

-- ---------------------------------------------------------------------
-- 5. Stable ids (slugs) used by the app + categories offered
-- ---------------------------------------------------------------------
alter table public.categories
  add column if not exists slug      text,
  add column if not exists is_active boolean not null default true,
  add column if not exists position  integer not null default 0;

update public.categories set slug = 'objects',    position = 1 where name = 'Objets de jeu'    and slug is null;
update public.categories set slug = 'characters', position = 2 where name = 'Personnages'      and slug is null;
update public.categories set slug = 'moroccan',   position = 3 where name = 'Touche marocaine' and slug is null;

insert into public.categories (slug, name, description, examples, position) values
  ('objects',    'Objets de jeu',    'Objets utilisables dans un jeu vidéo',
     array['Potion', 'Épée', 'Clé', 'Coffre au trésor', 'Pièce', 'Objet magique'], 1),
  ('characters', 'Personnages',      'Héros, monstres et personnages secondaires',
     array['Héros', 'Monstre', 'Animal', 'PNJ'], 2),
  ('moroccan',   'Touche marocaine', 'Éléments de la culture marocaine revisités en pixel art',
     array['Théière', 'Tajine', 'Lanterne', 'Porte traditionnelle', 'Objet du quotidien'], 3)
on conflict do nothing;

create unique index if not exists uq_categories_slug on public.categories(slug);

alter table public.constraints add column if not exists slug text;

update public.constraints c set slug = v.slug
from (values
  ('Une seule couleur',     'one-hue'),
  ('Maximum 3 couleurs',    'max-3'),
  ('Couleurs chaudes',      'warm'),
  ('Silhouette uniquement', 'silhouette'),
  ('Symétrie',              'symmetry'),
  ('Donne-lui des jambes',  'legs'),
  ('Pouvoir caché',         'hidden-power'),
  ('Magie marocaine',       'moroccan-magic')
) as v(name, slug)
where c.name = v.name and c.slug is null;

insert into public.constraints (slug, name, type, description, rule) values
  ('one-hue',        'Une seule couleur',     'technical', 'Limiter la palette à une teinte et ses nuances', '{"single_hue": true}'),
  ('max-3',          'Maximum 3 couleurs',    'technical', 'Bloquer la sélection d''une quatrième couleur', '{"max_colors": 3}'),
  ('warm',           'Couleurs chaudes',      'technical', 'Palette restreinte de couleurs chaudes',         '{"palette": "warm"}'),
  ('silhouette',     'Silhouette uniquement', 'technical', 'Une couleur pleine et la transparence',          '{"silhouette": true, "max_colors": 1}'),
  ('symmetry',       'Symétrie',              'technical', 'Activer le dessin miroir',                       '{"mirror": true}'),
  ('legs',           'Donne-lui des jambes',  'creative',  'Ajouter des jambes au sujet',                    '{}'),
  ('hidden-power',   'Pouvoir caché',         'creative',  'Montrer visuellement une capacité spéciale',     '{}'),
  ('moroccan-magic', 'Magie marocaine',       'creative',  'Intégrer une référence marocaine fantastique',   '{}')
on conflict do nothing;

create unique index if not exists uq_constraints_slug on public.constraints(slug);

alter table public.awards add column if not exists slug text;

update public.awards a set slug = v.slug
from (values
  ('Meilleur pixel art', 'best-pixel-art'),
  ('Plus créatif',       'most-creative'),
  ('Prix du public',     'public-prize')
) as v(name, slug)
where a.name = v.name and a.slug is null;

insert into public.awards (slug, name, selection_type) values
  ('best-pixel-art', 'Meilleur pixel art', 'jury'),
  ('most-creative',  'Plus créatif',       'jury'),
  ('public-prize',   'Prix du public',     'public')
on conflict do nothing;

create unique index if not exists uq_awards_slug on public.awards(slug);

insert into public.evaluation_criteria (name, description) values
  ('Lisibilité',                 'Le sujet est-il reconnaissable à petite taille ?'),
  ('Palette et cohérence',       'Les couleurs sont-elles utilisées de façon cohérente ?'),
  ('Créativité',                 'L''idée ou le traitement visuel est-il original ?'),
  ('Adaptation à la contrainte', 'La contrainte a-t-elle été intégrée de manière pertinente ?')
on conflict do nothing;

-- The surprise constraint currently announced (null = none). Each row of
-- event_constraints is one announcement; announcing again inserts a new row.
alter table public.events
  add column if not exists current_constraint_id uuid
    references public.event_constraints(id) on delete set null;

-- ---------------------------------------------------------------------
-- 6. Drafts (artworks): one per participant per event, layers, client clock
-- ---------------------------------------------------------------------
alter table public.artworks
  add column if not exists layers            jsonb,
  -- Client timestamp (ms) of the last edit: the newest copy wins between
  -- devices. updated_at stays the server time of the last write.
  add column if not exists client_updated_at bigint not null default 0;

create unique index if not exists uq_artworks_user_event on public.artworks(user_id, event_id);

-- Before-constraint snapshots belong to one announcement.
alter table public.artwork_versions
  add column if not exists event_constraint_id uuid
    references public.event_constraints(id) on delete set null;

-- ---------------------------------------------------------------------
-- 7. Submissions: frozen copy, moderation, one per participant per event
-- ---------------------------------------------------------------------
alter table public.submissions
  add column if not exists pixel_data        jsonb,
  add column if not exists before_pixel_data jsonb,
  add column if not exists constraint_id     uuid references public.constraints(id) on delete set null,
  add column if not exists hidden            boolean not null default false;

create unique index if not exists uq_submissions_user_event   on public.submissions(user_id, event_id);
create unique index if not exists uq_submissions_event_number on public.submissions(event_id, gallery_number);

-- Hiding an artwork removes the votes it received.
create or replace function public.drop_votes_of_hidden_submission()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.hidden and not old.hidden then
    delete from public.votes where submission_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_submissions_hidden on public.submissions;
create trigger trg_submissions_hidden
  after update of hidden on public.submissions
  for each row execute function public.drop_votes_of_hidden_submission();

-- ---------------------------------------------------------------------
-- 8. Votes: ONE vote per participant per event
-- ---------------------------------------------------------------------
alter table public.votes
  add column if not exists event_id uuid references public.events(id) on delete cascade;

update public.votes v set event_id = s.event_id
from public.submissions s
where s.id = v.submission_id and v.event_id is null;

alter table public.votes drop constraint if exists votes_voter_id_submission_id_key;
create unique index if not exists uq_votes_voter_event on public.votes(voter_id, event_id);
create index if not exists idx_votes_event on public.votes(event_id);

-- No vote for your own artwork or a hidden one; event_id always follows the artwork.
create or replace function public.prevent_self_vote()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  s record;
begin
  select user_id, event_id, hidden into s
  from public.submissions
  where id = new.submission_id;

  if not found then
    raise exception 'Artwork not found';
  end if;
  if s.user_id = new.voter_id then
    raise exception 'Un participant ne peut pas voter pour sa propre création';
  end if;
  if s.hidden then
    raise exception 'This artwork is not open to votes';
  end if;
  new.event_id := s.event_id;
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- 9. Speaker guide: one per event. Awards: the public prize is computed
--    from the votes (ties allowed); award_results holds the jury picks.
-- ---------------------------------------------------------------------
create unique index if not exists uq_demo_guides_event on public.demo_guides(event_id);

comment on table public.award_results is
  'Jury awards (one winner per award and event). The public prize is computed from votes, so ties are possible and it is not stored here.';

-- ---------------------------------------------------------------------
-- 10. Activity log (administrator dashboard)
-- ---------------------------------------------------------------------
create table if not exists public.activity_log (
  id         bigint generated always as identity primary key,
  event_id   uuid references public.events(id) on delete cascade,
  actor      text not null check (actor in ('admin', 'host', 'system')),
  action     text not null,
  details    jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_activity_log_created on public.activity_log(created_at desc);

-- ---------------------------------------------------------------------
-- 11. Security: RLS everywhere, privileges for the server role only
-- ---------------------------------------------------------------------
alter table public.registrations enable row level security;
alter table public.app_settings  enable row level security;
alter table public.activity_log  enable row level security;

grant usage on schema public to service_role;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

alter default privileges in schema public grant all on tables    to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;

-- The publishable key gets nothing: no table access, no PIN functions.
revoke all on all tables in schema public from anon, authenticated;
revoke execute on function public.verify_team_pin(text, text) from public, anon, authenticated;
revoke execute on function public.set_team_pin(text, text)    from public, anon, authenticated;
