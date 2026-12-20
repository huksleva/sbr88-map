-- Таблица отметок и правила доступа. Выполнить один раз в Supabase → SQL Editor.
-- Замените your@email.com на почту, с которой будете входить на сайт.

create table if not exists public.marks (
  id      text primary key,          -- id объекта OSM (w123, n456) или своей точки (c…)
  s       smallint not null default 0 check (s between 0 and 3),
  note    text,
  contact text,
  place   jsonb,                     -- только у своих точек: название, тип, координаты
  at      timestamptz not null default now()
);

alter table public.marks enable row level security;

-- Читать могут все, кто открыл сайт
create policy "marks are public" on public.marks for select using (true);

-- Менять может только владелец
create policy "owner writes" on public.marks for all
  using (lower(auth.jwt() ->> 'email') = lower('your@email.com'))
  with check (lower(auth.jwt() ->> 'email') = lower('your@email.com'));

-- Доступ к таблице через API сайта
grant select on public.marks to anon, authenticated;
grant insert, update, delete on public.marks to authenticated;
