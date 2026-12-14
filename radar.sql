create table if not exists public.livy_radar (user_id uuid primary key references auth.users(id) on delete cascade, watchlist jsonb not null default '[]', releases jsonb not null default '[]', checked_at timestamptz);
alter table public.livy_radar add column if not exists scan_errors jsonb not null default '[]';
alter table public.livy_radar enable row level security;
drop policy if exists "Own radar" on public.livy_radar;
create policy "Own radar" on public.livy_radar for all to authenticated using (auth.uid()=user_id) with check (auth.uid()=user_id);
grant select,insert,update,delete on public.livy_radar to authenticated;
