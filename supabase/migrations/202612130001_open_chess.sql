-- Open Chess room storage. Edge Functions alone use the service-role key to mutate this table.
create table if not exists public.chess_rooms (
  code text primary key check (code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$'),
  status text not null check (status in ('waiting', 'active', 'finished')),
  time_control text not null check (time_control in ('1+0', '3+2', '5+0', '10+0', '15+10', 'unlimited')),
  fen text not null,
  moves jsonb not null default '[]'::jsonb,
  revision bigint not null default 1 check (revision >= 1),
  ply bigint not null default 0 check (ply >= 0),
  active_seat text check (active_seat in ('white', 'black')),
  white_ms bigint,
  black_ms bigint,
  increment_ms integer not null default 0 check (increment_ms >= 0),
  turn_started_at bigint,
  white_token_hash text,
  black_token_hash text,
  white_last_seen_at bigint,
  black_last_seen_at bigint,
  draw_offer_by text check (draw_offer_by in ('white', 'black')),
  rematch_offered_by text check (rematch_offered_by in ('white', 'black')),
  result text,
  result_reason text,
  last_activity_at bigint not null,
  create_action_id text not null unique,
  action_ids text[] not null default '{}'::text[],
  recent_action_times bigint[] not null default '{}'::bigint[]
);

create index if not exists chess_rooms_last_activity_idx on public.chess_rooms (last_activity_at);
alter table public.chess_rooms enable row level security;
revoke all on table public.chess_rooms from anon, authenticated;
grant all on table public.chess_rooms to service_role;

-- The custom, short-lived JWT is signed only by the Edge Function. It carries a signed room_code
-- claim; the random room code alone is not authorization to join a private Realtime topic.
alter table realtime.messages enable row level security;
drop policy if exists "Open Chess room members receive private events" on realtime.messages;
create policy "Open Chess room members receive private events"
  on realtime.messages
  for select
  to authenticated
  using (
    split_part((select realtime.topic()), ':', 2) = (select auth.jwt() ->> 'room_code')
    and split_part((select realtime.topic()), ':', 1) = 'open-chess'
  );

create or replace function public.cleanup_expired_chess_rooms()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  deleted_count integer;
begin
  delete from public.chess_rooms
  where last_activity_at < (extract(epoch from clock_timestamp()) * 1000)::bigint - 7200000;
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

revoke all on function public.cleanup_expired_chess_rooms() from public, anon, authenticated;
grant execute on function public.cleanup_expired_chess_rooms() to service_role;
