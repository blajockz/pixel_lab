-- =====================================================================
-- PIXEL LAB - création des 19 tables
-- =====================================================================

-- ---------- Fonction utilitaire : mise à jour automatique de updated_at
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- =====================================================================
-- 1. users
-- =====================================================================
create table if not exists public.users (
  id           uuid primary key default gen_random_uuid(),
  pseudonym    text not null,
  role         text not null default 'participant'
               check (role in ('participant', 'speaker', 'organizer')),
  device_type  text check (device_type in ('desktop', 'tablet', 'mobile')),
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

-- =====================================================================
-- 3. events (créée avant sessions car sessions la référence)
-- =====================================================================
create table if not exists public.events (
  id                uuid primary key default gen_random_uuid(),
  title             text not null,
  event_date        timestamptz,
  location          text,
  phase             text not null default 'welcome'
                    check (phase in ('welcome', 'intro', 'demo', 'creation',
                                     'constraint', 'submission', 'gallery',
                                     'vote', 'awards', 'closing')),
  creation_open     boolean not null default false,
  submissions_open  boolean not null default false,
  voting_open       boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create trigger trg_events_updated_at
  before update on public.events
  for each row execute function public.set_updated_at();

-- =====================================================================
-- 2. sessions
-- =====================================================================
create table if not exists public.sessions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.users(id) on delete cascade,
  event_id      uuid not null references public.events(id) on delete cascade,
  session_token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  status        text not null default 'active'
                check (status in ('active', 'expired', 'closed')),
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null default (now() + interval '1 day')
);

create index if not exists idx_sessions_user  on public.sessions(user_id);
create index if not exists idx_sessions_event on public.sessions(event_id);

-- =====================================================================
-- 4. categories
-- =====================================================================
create table if not exists public.categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  description text,
  examples    text[] not null default '{}'
);

-- =====================================================================
-- 6. palettes
-- =====================================================================
create table if not exists public.palettes (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  is_preset  boolean not null default false,
  max_colors integer check (max_colors is null or max_colors > 0),
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- =====================================================================
-- 7. palette_colors
-- =====================================================================
create table if not exists public.palette_colors (
  id         uuid primary key default gen_random_uuid(),
  palette_id uuid not null references public.palettes(id) on delete cascade,
  hex        text not null check (hex ~* '^#[0-9a-f]{6}$'),
  position   integer not null default 0,
  unique (palette_id, position)
);

create index if not exists idx_palette_colors_palette on public.palette_colors(palette_id);

-- =====================================================================
-- 5. artworks (dessin en cours, autosauvegarde)
-- =====================================================================
create table if not exists public.artworks (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.users(id) on delete cascade,
  session_id   uuid references public.sessions(id) on delete set null,
  event_id     uuid references public.events(id) on delete cascade,
  category_id  uuid references public.categories(id) on delete set null,
  palette_id   uuid references public.palettes(id) on delete set null,
  title        text,
  canvas_size  integer not null default 32 check (canvas_size in (32, 64)),
  pixel_data   jsonb not null default '[]'::jsonb,
  colors_count integer not null default 0 check (colors_count >= 0),
  status       text not null default 'draft'
               check (status in ('draft', 'submitted')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists idx_artworks_user     on public.artworks(user_id);
create index if not exists idx_artworks_event    on public.artworks(event_id);
create index if not exists idx_artworks_category on public.artworks(category_id);

create trigger trg_artworks_updated_at
  before update on public.artworks
  for each row execute function public.set_updated_at();

-- =====================================================================
-- 8. submissions (soumission finale)
-- =====================================================================
create table if not exists public.submissions (
  id             uuid primary key default gen_random_uuid(),
  artwork_id     uuid not null unique references public.artworks(id) on delete cascade,
  user_id        uuid not null references public.users(id) on delete cascade,
  event_id       uuid references public.events(id) on delete cascade,
  category_id    uuid references public.categories(id) on delete set null,
  title          text not null,
  png_url        text,
  gallery_number integer,
  is_validated   boolean not null default false,
  submitted_at   timestamptz not null default now()
);

create index if not exists idx_submissions_user  on public.submissions(user_id);
create index if not exists idx_submissions_event on public.submissions(event_id);

-- =====================================================================
-- 9. artwork_versions
-- =====================================================================
create table if not exists public.artwork_versions (
  id               uuid primary key default gen_random_uuid(),
  artwork_id       uuid not null references public.artworks(id) on delete cascade,
  version_type     text not null
                   check (version_type in ('autosave', 'before_constraint',
                                           'after_constraint', 'final')),
  pixel_data       jsonb not null default '[]'::jsonb,
  palette_snapshot jsonb not null default '[]'::jsonb,
  created_at       timestamptz not null default now()
);

create index if not exists idx_artwork_versions_artwork on public.artwork_versions(artwork_id);

-- =====================================================================
-- 10. constraints
-- =====================================================================
create table if not exists public.constraints (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  type        text not null check (type in ('technical', 'creative')),
  description text,
  rule        jsonb not null default '{}'::jsonb,
  is_active   boolean not null default true
);

-- =====================================================================
-- 11. event_constraints
-- =====================================================================
create table if not exists public.event_constraints (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references public.events(id) on delete cascade,
  constraint_id uuid not null references public.constraints(id) on delete restrict,
  announced_at  timestamptz not null default now(),
  ends_at       timestamptz
);

create index if not exists idx_event_constraints_event on public.event_constraints(event_id);

-- =====================================================================
-- 12. demo_guides
-- =====================================================================
create table if not exists public.demo_guides (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid not null references public.events(id) on delete cascade,
  speaker_id uuid references public.users(id) on delete set null,
  guide_data jsonb not null default '[]'::jsonb,
  opacity    numeric(3,2) not null default 0.30 check (opacity between 0 and 1),
  color      text not null default 'cyan' check (color in ('cyan', 'magenta')),
  is_active  boolean not null default false,
  updated_at timestamptz not null default now()
);

create index if not exists idx_demo_guides_event on public.demo_guides(event_id);

create trigger trg_demo_guides_updated_at
  before update on public.demo_guides
  for each row execute function public.set_updated_at();

-- =====================================================================
-- 13. guide_steps
-- =====================================================================
create table if not exists public.guide_steps (
  id          uuid primary key default gen_random_uuid(),
  guide_id    uuid not null references public.demo_guides(id) on delete cascade,
  step_number integer not null,
  image_url   text,
  instruction text,
  unique (guide_id, step_number)
);

-- =====================================================================
-- 14. votes
-- =====================================================================
create table if not exists public.votes (
  id            uuid primary key default gen_random_uuid(),
  voter_id      uuid not null references public.users(id) on delete cascade,
  submission_id uuid not null references public.submissions(id) on delete cascade,
  created_at    timestamptz not null default now(),
  unique (voter_id, submission_id)
);

create index if not exists idx_votes_submission on public.votes(submission_id);

-- Interdit de voter pour sa propre création
create or replace function public.prevent_self_vote()
returns trigger
language plpgsql
as $$
begin
  if exists (
    select 1 from public.submissions s
    where s.id = new.submission_id and s.user_id = new.voter_id
  ) then
    raise exception 'Un participant ne peut pas voter pour sa propre création';
  end if;
  return new;
end;
$$;

create trigger trg_votes_no_self_vote
  before insert or update on public.votes
  for each row execute function public.prevent_self_vote();

-- =====================================================================
-- 15. awards
-- =====================================================================
create table if not exists public.awards (
  id             uuid primary key default gen_random_uuid(),
  name           text not null unique,
  selection_type text not null check (selection_type in ('jury', 'public'))
);

-- =====================================================================
-- 16. award_results
-- =====================================================================
create table if not exists public.award_results (
  id            uuid primary key default gen_random_uuid(),
  award_id      uuid not null references public.awards(id) on delete cascade,
  submission_id uuid not null references public.submissions(id) on delete cascade,
  event_id      uuid not null references public.events(id) on delete cascade,
  unique (award_id, event_id)
);

-- =====================================================================
-- 17. evaluation_criteria
-- =====================================================================
create table if not exists public.evaluation_criteria (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  description text
);

-- =====================================================================
-- 18. jury_scores
-- =====================================================================
create table if not exists public.jury_scores (
  id            uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions(id) on delete cascade,
  jury_id       uuid not null references public.users(id) on delete cascade,
  criterion_id  uuid not null references public.evaluation_criteria(id) on delete cascade,
  score         integer not null check (score between 0 and 10),
  comment       text,
  unique (submission_id, jury_id, criterion_id)
);

-- =====================================================================
-- 19. consents
-- =====================================================================
create table if not exists public.consents (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.users(id) on delete cascade,
  display_allowed boolean not null default false,
  storage_allowed boolean not null default false,
  given_at        timestamptz not null default now()
);

create index if not exists idx_consents_user on public.consents(user_id);

-- =====================================================================
-- Données de départ (seed)
-- =====================================================================
insert into public.categories (name, description, examples) values
  ('Objets de jeu',   'Objets utilisables dans un jeu vidéo',
     array['Potion', 'Épée', 'Clé', 'Coffre au trésor', 'Pièce', 'Objet magique']),
  ('Personnages',     'Héros, monstres et personnages secondaires',
     array['Héros', 'Monstre', 'Animal', 'PNJ']),
  ('Touche marocaine','Éléments de la culture marocaine revisités en pixel art',
     array['Théière', 'Tajine', 'Lanterne', 'Porte traditionnelle', 'Objet du quotidien'])
on conflict (name) do nothing;

insert into public.constraints (name, type, description, rule) values
  ('Une seule couleur',  'technical', 'Limiter la palette à une teinte et ses nuances', '{"single_hue": true}'),
  ('Maximum 3 couleurs', 'technical', 'Bloquer la sélection d''une quatrième couleur', '{"max_colors": 3}'),
  ('Couleurs chaudes',   'technical', 'Palette restreinte de couleurs chaudes',         '{"palette": "warm"}'),
  ('Silhouette uniquement','technical','Une couleur pleine et la transparence',         '{"silhouette": true, "max_colors": 1}'),
  ('Symétrie',           'technical', 'Activer le dessin miroir',                       '{"mirror": true}'),
  ('Donne-lui des jambes','creative', 'Ajouter des jambes au sujet',                    '{}'),
  ('Pouvoir caché',      'creative',  'Montrer visuellement une capacité spéciale',     '{}'),
  ('Magie marocaine',    'creative',  'Intégrer une référence marocaine fantastique',   '{}')
on conflict (name) do nothing;

insert into public.awards (name, selection_type) values
  ('Meilleur pixel art', 'jury'),
  ('Plus créatif',       'jury'),
  ('Prix du public',     'public')
on conflict (name) do nothing;

insert into public.evaluation_criteria (name, description) values
  ('Lisibilité',                  'Le sujet est-il reconnaissable à petite taille ?'),
  ('Palette et cohérence',        'Les couleurs sont-elles utilisées de façon cohérente ?'),
  ('Créativité',                  'L''idée ou le traitement visuel est-il original ?'),
  ('Adaptation à la contrainte',  'La contrainte a-t-elle été intégrée de manière pertinente ?')
on conflict (name) do nothing;

-- =====================================================================
-- Sécurité : RLS activée sur toutes les tables
-- (sans policy, seul le service_role côté serveur peut lire/écrire ;
--  les policies pour le client seront ajoutées dans une prochaine migration)
-- =====================================================================
alter table public.users               enable row level security;
alter table public.sessions            enable row level security;
alter table public.events              enable row level security;
alter table public.categories          enable row level security;
alter table public.artworks            enable row level security;
alter table public.palettes            enable row level security;
alter table public.palette_colors      enable row level security;
alter table public.submissions         enable row level security;
alter table public.artwork_versions    enable row level security;
alter table public.constraints         enable row level security;
alter table public.event_constraints   enable row level security;
alter table public.demo_guides         enable row level security;
alter table public.guide_steps         enable row level security;
alter table public.votes               enable row level security;
alter table public.awards              enable row level security;
alter table public.award_results       enable row level security;
alter table public.evaluation_criteria enable row level security;
alter table public.jury_scores         enable row level security;
alter table public.consents            enable row level security;
