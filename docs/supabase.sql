-- Схема базы. Выполнить в Supabase → SQL Editor. your@email.com заменить на почту владельца.

-- Статусы: видят все
create table if not exists public.marks (
  id    text primary key,           -- id объекта OSM (w123, n456) или своей точки (c…)
  s     smallint not null default 0 check (s between 0 and 3),
  place jsonb,                      -- только у своих точек: название, тип, координаты
  at    timestamptz not null default now()
);
alter table public.marks enable row level security;
create policy "marks are public" on public.marks for select using (true);
create policy "owner writes" on public.marks for all
  using (lower(auth.jwt() ->> 'email') = lower('your@email.com'))
  with check (lower(auth.jwt() ->> 'email') = lower('your@email.com'));
grant select on public.marks to anon, authenticated;
grant insert, update, delete on public.marks to authenticated;

-- Контакты и заметки: только владелец
create table if not exists public.marks_private (
  id      text primary key,
  note    text,
  contact text
);
alter table public.marks_private enable row level security;
create policy "owner only" on public.marks_private for all
  using (lower(auth.jwt() ->> 'email') = lower('your@email.com'))
  with check (lower(auth.jwt() ->> 'email') = lower('your@email.com'));
grant select, insert, update, delete on public.marks_private to authenticated;
