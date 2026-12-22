-- Схема базы и права. Выполнить целиком в Supabase → SQL Editor, повторный запуск безопасен.
-- your@email.com заменить на почту владельца (одно место, сразу ниже). Владелец должен хотя бы раз войти на сайт.
begin;

create schema if not exists private; -- наружу через API не отдаётся

-- ───── Администратор ─────
create table if not exists private.admins (
  user_id uuid primary key references auth.users on delete cascade
);
insert into private.admins (user_id)
  select id from auth.users where lower(email) = lower('your@email.com')
  on conflict do nothing;
do $$ begin
  if not exists (select 1 from private.admins) then
    raise exception 'Администратор не найден: проверьте почту в начале файла и сначала войдите на сайт';
  end if;
end $$;

-- ───── Права остальных. Нет строки = зритель ─────
create table if not exists private.access (
  user_id  uuid primary key references auth.users on delete cascade,
  state    text not null check (state in ('asked', 'granted', 'declined')),
  marks    boolean not null default false,  -- менять статусы
  points   boolean not null default false,  -- добавлять, править и удалять свои точки
  notes    boolean not null default false,  -- видеть и менять контакты и заметки
  asked_at timestamptz not null default now(),
  check (state = 'granted' or not (marks or points or notes))
);
revoke all on all tables in schema private from public, anon, authenticated;

create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.admins where user_id = auth.uid());
$$;

-- what: marks, points, notes или any
create or replace function private.can(what text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_admin() or exists (
    select 1 from private.access a where a.user_id = auth.uid() and a.state = 'granted' and case what
      when 'marks' then a.marks when 'points' then a.points when 'notes' then a.notes
      when 'any' then a.marks or a.points or a.notes else false end);
$$;
revoke all on function private.is_admin(), private.can(text) from public;
grant usage on schema private to authenticated;
grant execute on function private.is_admin(), private.can(text) to authenticated;

-- ───── Статусы: видят все ─────
create table if not exists public.marks (
  id    text primary key,           -- id объекта OSM (w123, n456) или своей точки (c…)
  s     smallint not null default 0 check (s between 0 and 3),
  place jsonb,                      -- у своих точек и отмеченных домов: название, тип, координаты
  at    timestamptz not null default now()
);
alter table public.marks enable row level security;
drop policy if exists "marks are public" on public.marks;
drop policy if exists "owner writes" on public.marks;
drop policy if exists "editors insert" on public.marks;
drop policy if exists "editors update" on public.marks;
drop policy if exists "editors delete" on public.marks;
create policy "marks are public" on public.marks for select using (true);
create policy "editors insert" on public.marks for insert to authenticated with check ((select private.can('any')));
create policy "editors update" on public.marks for update to authenticated using ((select private.can('any'))) with check ((select private.can('any')));
create policy "editors delete" on public.marks for delete to authenticated using ((select private.can('any')));
revoke all on public.marks from anon, authenticated;
grant select on public.marks to anon, authenticated;
grant insert, update, delete on public.marks to authenticated;

-- ───── Контакты и заметки: только с правом notes ─────
create table if not exists public.marks_private (
  id      text primary key,
  note    text,
  contact text
);
alter table public.marks_private enable row level security;
drop policy if exists "owner only" on public.marks_private;
drop policy if exists "notes access" on public.marks_private;
create policy "notes access" on public.marks_private for all to authenticated
  using ((select private.can('notes'))) with check ((select private.can('notes')));
revoke all on public.marks_private from anon, authenticated;
grant select, insert, update, delete on public.marks_private to authenticated;

-- ───── Кто последним менял отметку ─────
create table if not exists private.authors (
  mark_id text primary key,
  user_id uuid not null references auth.users on delete cascade
);
revoke all on private.authors from public, anon, authenticated;
create or replace function private.set_author() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then
    insert into private.authors values (new.id, auth.uid()) on conflict (mark_id) do update set user_id = excluded.user_id;
  end if;
  return null;
end $$;

-- Дом с карты: его id из OSM, поэтому отмечать дома можно и без права на свои точки
create or replace function private.is_house(id text, place jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(id ~ '^[wr][0-9]+$' and place ->> 'kind' = 'Дом', false);
$$;

-- Какое именно право нужно для правки строки marks
create or replace function private.check_mark() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return case tg_op when 'DELETE' then old else new end; end if; -- правка из панели Supabase
  if tg_op = 'INSERT' then
    -- upsert существующей строки: её проверит ветка UPDATE
    if exists (select 1 from public.marks m where m.id = new.id) then return new; end if;
    if new.place is not null and not private.is_house(new.id, new.place) and not private.can('points') then raise exception 'нет прав добавлять точки' using errcode = '42501'; end if;
    if new.s <> 0 and not private.can('marks') then raise exception 'нет прав менять статусы' using errcode = '42501'; end if;
    return new;
  elsif tg_op = 'UPDATE' then
    if new.id <> old.id then raise exception 'id менять нельзя' using errcode = '42501'; end if;
    if new.place is distinct from old.place and not private.can('points')
      and not (private.is_house(old.id, old.place) and private.is_house(new.id, new.place)) then raise exception 'нет прав менять точки' using errcode = '42501'; end if;
    if new.s <> old.s and not private.can('marks') then raise exception 'нет прав менять статусы' using errcode = '42501'; end if;
    return new;
  end if;
  if not private.can(case when old.place is null or private.is_house(old.id, old.place) then 'marks' else 'points' end) then
    raise exception 'нет прав на удаление' using errcode = '42501';
  end if;
  if not private.can('notes') and exists (
    select 1 from public.marks_private p where p.id = old.id and (p.note is not null or p.contact is not null)) then
    raise exception 'здесь есть контакт или заметка, удалить может тот, у кого есть к ним доступ' using errcode = '42501';
  end if;
  return old;
end $$;
create or replace function private.drop_note() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.marks_private where id = old.id;
  delete from private.authors where mark_id = old.id;
  return null;
end $$;
revoke all on function private.check_mark(), private.drop_note(), private.set_author(), private.is_house(text, jsonb) from public;
drop trigger if exists check_mark on public.marks;
create trigger check_mark before insert or update or delete on public.marks for each row execute function private.check_mark();
drop trigger if exists drop_note on public.marks;
create trigger drop_note after delete on public.marks for each row execute function private.drop_note();
drop trigger if exists set_author on public.marks;
create trigger set_author after insert or update on public.marks for each row execute function private.set_author();

-- ───── Фото: видят и добавляют редакторы, файлы лежат в папке с id объекта ─────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('photos', 'photos', false, 3145728, array['image/jpeg'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "photos read" on storage.objects;
drop policy if exists "photos add" on storage.objects;
drop policy if exists "photos delete" on storage.objects;
create policy "photos read" on storage.objects for select to authenticated using (bucket_id = 'photos' and (select private.can('any')));
create policy "photos add" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and name ~ '^[a-z0-9]+/[0-9]+[.]jpg$' and (select private.can('marks')));
create policy "photos delete" on storage.objects for delete to authenticated using (bucket_id = 'photos' and (select private.can('marks')));

-- ───── Что вызывает сайт ─────
-- Мои права
create or replace function public.my_access() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('admin', private.is_admin(), 'marks', private.can('marks'), 'points', private.can('points'),
    'notes', private.can('notes'), 'photos', private.can('any'), 'state', (select state from private.access where user_id = auth.uid()));
$$;

-- Кто последним менял отметки: только редакторам, имена наружу не отдаются
create or replace function public.mark_authors() returns table (id text, name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can('any') then raise exception 'только для редакторов' using errcode = '42501'; end if;
  return query select a.mark_id, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), nullif(u.raw_user_meta_data ->> 'name', ''), split_part(u.email::text, '@', 1))::text
    from private.authors a join auth.users u on u.id = a.user_id;
end $$;

-- Запросить права. После отказа повторно попросить нельзя, но администратор может выдать права сам
create or replace function public.request_access() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from auth.users where id = auth.uid() and email is not null and email_confirmed_at is not null) then
    raise exception 'сначала войдите на сайт' using errcode = '42501';
  end if;
  if private.is_admin() then return; end if;
  insert into private.access (user_id, state) values (auth.uid(), 'asked') on conflict (user_id) do nothing;
end $$;

-- Все, кто входил на сайт: только администратору
create or replace function public.list_users()
returns table (user_id uuid, email text, name text, admin boolean, state text, marks boolean, points boolean, notes boolean, asked_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'только для администратора' using errcode = '42501'; end if;
  return query
    select u.id, u.email::text, coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', '')::text,
      exists (select 1 from private.admins d where d.user_id = u.id), a.state,
      coalesce(a.marks, false), coalesce(a.points, false), coalesce(a.notes, false), a.asked_at
    from auth.users u left join private.access a on a.user_id = u.id
    where u.email_confirmed_at is not null
    order by a.asked_at desc nulls last, u.email;
end $$;

-- Выдать или изменить права. Все выключены = снова зритель
create or replace function public.set_access(target uuid, can_marks boolean, can_points boolean, can_notes boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'только для администратора' using errcode = '42501'; end if;
  if exists (select 1 from private.admins where user_id = target) then raise exception 'права администратора здесь не меняются' using errcode = '42501'; end if;
  if coalesce(can_marks or can_points or can_notes, false) then
    insert into private.access (user_id, state, marks, points, notes)
      values (target, 'granted', coalesce(can_marks, false), coalesce(can_points, false), coalesce(can_notes, false))
      on conflict (user_id) do update set state = 'granted', marks = excluded.marks, points = excluded.points, notes = excluded.notes;
  else
    delete from private.access where user_id = target;
  end if;
end $$;

create or replace function public.decline_access(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'только для администратора' using errcode = '42501'; end if;
  update private.access set state = 'declined' where user_id = target and state = 'asked';
end $$;

revoke all on function public.my_access(), public.mark_authors(), public.request_access(), public.list_users(),
  public.set_access(uuid, boolean, boolean, boolean), public.decline_access(uuid) from public, anon;
grant execute on function public.my_access(), public.mark_authors(), public.request_access(), public.list_users(),
  public.set_access(uuid, boolean, boolean, boolean), public.decline_access(uuid) to authenticated;

commit;
notify pgrst, 'reload schema';
