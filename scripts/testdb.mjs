// База в памяти с заглушкой auth от Supabase: на ней проверяются права из docs/supabase.sql
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

export const U = { admin: 1, anna: 2, boris: 3, vera: 4 }
for (const k in U) U[k] = `00000000-0000-0000-0000-00000000000${U[k]}`

export const schema = async () => (await readFile(new URL('../docs/supabase.sql', import.meta.url), 'utf8')).replaceAll('your@email.com', 'admin@test.dev')

export async function testDb(before = '') {
  const db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; grant usage on schema auth, public to anon, authenticated;
    create table auth.users (id uuid primary key, email varchar, email_confirmed_at timestamptz, raw_user_meta_data jsonb);
    create schema storage; grant usage on schema storage to anon, authenticated;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (bucket_id text, name text);
    alter table storage.objects enable row level security; grant all on storage.objects to anon, authenticated;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('email', (select email from auth.users where id = auth.uid())) $$;
    grant execute on all functions in schema auth to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
    insert into auth.users values
      ('${U.admin}', 'admin@test.dev', now(), '{"full_name":"Админ"}'),
      ('${U.anna}', 'anna@test.dev', now(), '{"full_name":"Анна Петрова"}'),
      ('${U.boris}', 'boris@test.dev', now(), '{"full_name":"Борис"}'),
      ('${U.vera}', 'vera@test.dev', null, '{}');`)
  if (before) await db.exec(before)
  await db.exec(await schema())
  /** Запрос от имени пользователя (null = без входа), как его выполняет API Supabase */
  const as = (uid, sql, params = []) => db.transaction(async tx => {
    await tx.query(`select set_config('request.uid', $1, true)`, [uid ?? ''])
    await tx.exec(`set local role ${uid ? 'authenticated' : 'anon'}`)
    return (await tx.query(sql, params)).rows
  })
  return { db, as }
}
