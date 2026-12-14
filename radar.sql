create table if not exists public.livy_radar (user_id uuid primary key references auth.users(id) on delete cascade, watchlist jsonb not null default '[]', releases jsonb not null default '[]', checked_at timestamptz);
alter table public.livy_radar enable row level security;
create policy "Own radar" on public.livy_radar for all to authenticated using (auth.uid()=user_id) with check (auth.uid()=user_id);
grant select,insert,update,delete on public.livy_radar to authenticated;
