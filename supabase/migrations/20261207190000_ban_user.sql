-- =====================================================================
-- PIXEL LAB — ban a participant by username
--
-- Administrators ban a person, not an address: the account is blocked
-- (registrations.blocked) and, when nobody else uses it, the network
-- address they checked in from is banned too. ip_bans remembers which
-- participant a ban was made for, so unbanning the person lifts it, and
-- the dashboard can show names instead of raw IP addresses.
-- =====================================================================

alter table public.ip_bans
  add column if not exists user_id uuid references public.users(id) on delete set null,
  add column if not exists label   text check (label is null or char_length(label) <= 80);

create index if not exists idx_ip_bans_user on public.ip_bans(user_id) where user_id is not null;

-- Finding who used an address (shared-network check, names in the dashboard).
create index if not exists idx_sessions_ip on public.sessions(ip) where ip is not null;

-- Same model as every other table: the server only.
revoke all on public.ip_bans from public, anon, authenticated;
grant all on public.ip_bans to service_role;
