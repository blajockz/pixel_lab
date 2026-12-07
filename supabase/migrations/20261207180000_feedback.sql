-- =====================================================================
-- PIXEL LAB — visitor feedback (/feedback, reached from the QR code on /qr)
--
--   - public.feedback: star rating + comment (required), optional name and
--     up to 3 photos (stored in the private "feedback" bucket, re-encoded
--     by the server, metadata stripped).
--   - Same model as every other table: RLS on with no policies, nothing for
--     anon / authenticated, the server (service_role) only.
-- =====================================================================

create table if not exists public.feedback (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid references public.events(id) on delete set null,
  full_name   text check (full_name is null or char_length(full_name) between 1 and 80),
  rating      smallint not null check (rating between 1 and 5),
  comment     text not null check (char_length(btrim(comment)) between 1 and 1000),
  image_paths text[] not null default '{}'
              check (cardinality(image_paths) <= 3 and array_position(image_paths, null) is null),
  created_at  timestamptz not null default now()
);

create index if not exists idx_feedback_created on public.feedback(created_at desc);

alter table public.feedback enable row level security;
revoke all on public.feedback from public, anon, authenticated;
grant all on public.feedback to service_role;

-- Private bucket for the photos: WebP only (the server re-encodes every
-- upload), 2 MB per file. Never public: the admin dashboard reads them
-- through an authenticated API route.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('feedback', 'feedback', false, 2097152, array['image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
