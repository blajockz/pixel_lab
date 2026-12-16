-- =====================================================================
-- PIXEL LAB — Disk IO reduction (additive, safe to apply any time)
--
--   1. Guard touch_participant() at the database level so even across
--      multiple serverless instances, users.last_seen_at is written at
--      most once every 60 seconds (zero wasted WAL / Disk IO writes).
--   2. Add composite / partial indexes for the hottest event queries so
--      Postgres uses fast index scans instead of scanning full tables.
-- =====================================================================

-- 1. Skip redundant presence writes if last_seen_at was updated < 60 s ago.
create or replace function public.touch_participant(p_token_hash text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.users u
     set last_seen_at = now()
    from public.sessions s
   where s.session_token = p_token_hash
     and s.status = 'active'
     and s.expires_at > now()
     and u.id = s.user_id
     and (u.last_seen_at is null or u.last_seen_at < now() - interval '60 seconds');
$$;

revoke execute on function public.touch_participant(text) from public, anon, authenticated;
grant execute on function public.touch_participant(text) to service_role;

-- 2. Indexes for hot queries (online count, activity log, active bans, team sessions).
create index if not exists idx_users_event_last_seen
  on public.users(event_id, last_seen_at);

create index if not exists idx_activity_log_event_created
  on public.activity_log(event_id, created_at desc);

create index if not exists idx_ip_bans_until
  on public.ip_bans(banned_until);

create index if not exists idx_team_sessions_active_host
  on public.team_sessions(role, expires_at)
  where revoked_at is null;

create index if not exists idx_sessions_event_ip
  on public.sessions(event_id)
  where ip is not null;
