import test from 'node:test'
import assert from 'node:assert/strict'
import { U, schema, testDb } from './testdb.mjs'

const DENY = { code: '42501' }
const upMark = `insert into marks (id, s, place) values ($1, $2, $3) on conflict (id) do update set s = excluded.s, place = excluded.place, at = now()`
const upNote = `insert into marks_private (id, note) values ($1, $2) on conflict (id) do update set note = excluded.note`
const P = { id: 'c1', name: 'Точка', lat: 60.00715, lon: 30.29422 }
const grant = (as, who, m, p, n) => as(U.admin, 'select set_access($1, $2, $3, $4)', [who, m, p, n])
const me = async (as, who) => (await as(who, 'select my_access() a'))[0].a

test('переход со старой схемы сохраняет данные, повторный запуск безопасен', async () => {
  const { db, as } = await testDb(`
    create table public.marks (id text primary key, s smallint not null default 0, place jsonb, at timestamptz not null default now());
    alter table public.marks enable row level security;
    create policy "owner writes" on public.marks for all using (auth.jwt() ->> 'email' = 'boris@test.dev') with check (true);
    create table public.marks_private (id text primary key, note text, contact text);
    alter table public.marks_private enable row level security;
    create policy "owner only" on public.marks_private for all using (auth.jwt() ->> 'email' = 'boris@test.dev') with check (true);
    insert into marks values ('w1', 2); insert into marks_private values ('w1', 'старая');`)
  await grant(as, U.anna, true, false, false)
  await db.exec(await schema())
  assert.equal((await as(U.admin, 'select note from marks_private'))[0].note, 'старая')
  assert.equal((await me(as, U.anna)).marks, true)
  assert.equal((await as(U.boris, 'select * from marks_private')).length, 0)
  await assert.rejects(as(U.boris, upMark, ['w2', 1, null]), DENY)
})

test('без входа и без прав можно только смотреть статусы', async () => {
  const { as } = await testDb()
  await as(U.admin, upMark, ['w1', 1, null]); await as(U.admin, upNote, ['w1', 'секрет'])
  for (const who of [null, U.anna]) {
    assert.equal((await as(who, 'select * from marks')).length, 1)
    await assert.rejects(as(who, upMark, ['w1', 3, null]), DENY)
    await assert.rejects(as(who, upMark, ['w2', 0, null]), DENY)
    await assert.rejects(as(who, upNote, ['w1', 'взлом']), DENY)
    await as(who, `delete from marks`).catch(e => assert.equal(e.code, '42501'))
    await assert.rejects(as(who, 'select * from private.access'), DENY)
    await assert.rejects(as(who, `insert into private.admins values ('${U.anna}')`), DENY)
    await assert.rejects(as(who, 'select * from list_users()'), DENY)
    await assert.rejects(as(who, 'select set_access($1, true, true, true)', [U.anna]), DENY)
    await assert.rejects(as(who, 'select decline_access($1)', [U.boris]), DENY)
  }
  await assert.rejects(as(null, 'select * from marks_private'), DENY)
  assert.equal((await as(U.anna, 'select * from marks_private')).length, 0)
  await assert.rejects(as(null, 'select my_access()'), DENY)
  await assert.rejects(as(null, 'select request_access()'), DENY)
  assert.equal((await as(U.admin, 'select s from marks'))[0].s, 1)
})

test('запрос: принять, отклонить, забрать', async () => {
  const { as } = await testDb()
  await as(U.anna, 'select request_access()'); await as(U.anna, 'select request_access()')
  await as(U.boris, 'select request_access()')
  await assert.rejects(as(U.vera, 'select request_access()'), DENY) // почта не подтверждена
  assert.deepEqual(await me(as, U.anna), { admin: false, marks: false, points: false, notes: false, state: 'asked' })
  await assert.rejects(as(U.anna, upMark, ['w1', 1, null]), DENY)
  const users = await as(U.admin, 'select * from list_users()')
  assert.equal(users.length, 3)
  assert.equal(users.filter(u => u.state === 'asked').length, 2)
  await grant(as, U.anna, true, true, true)
  await as(U.anna, upMark, ['w1', 1, null]); await as(U.anna, upNote, ['w1', 'ок'])
  await assert.rejects(as(U.anna, 'select set_access($1, true, true, true)', [U.boris]), DENY)
  await as(U.admin, 'select decline_access($1)', [U.boris])
  await as(U.boris, 'select request_access()')
  assert.equal((await me(as, U.boris)).state, 'declined')
  await as(U.admin, 'select decline_access($1)', [U.anna]) // запоздалый отказ не отбирает выданное
  assert.equal((await me(as, U.anna)).notes, true)
  await grant(as, U.anna, false, false, false)
  assert.equal((await me(as, U.anna)).state, null)
  await assert.rejects(as(U.anna, upMark, ['w1', 2, null]), DENY)
  assert.equal((await as(U.anna, 'select * from marks_private')).length, 0)
  await assert.rejects(grant(as, U.admin, false, false, false), DENY)
  assert.equal((await me(as, U.admin)).admin, true)
})

test('каждая функция включается отдельно', async () => {
  const { as } = await testDb()
  await as(U.admin, upMark, ['c1', 0, P]); await as(U.admin, upMark, ['c2', 0, P]); await as(U.admin, upNote, ['c2', 'звонить Ивану'])
  await grant(as, U.anna, true, false, false) // только статусы
  await as(U.anna, upMark, ['c1', 3, P])
  await assert.rejects(as(U.anna, upMark, ['c1', 3, { ...P, name: 'Другая' }]), DENY)
  await assert.rejects(as(U.anna, upMark, ['c9', 0, P]), DENY)
  await assert.rejects(as(U.anna, `delete from marks where id = 'c1'`), DENY)
  await assert.rejects(as(U.anna, upNote, ['c1', 'x']), DENY)
  await grant(as, U.anna, false, true, false) // только точки
  await as(U.anna, upMark, ['c3', 0, P]); await as(U.anna, `delete from marks where id = 'c3'`)
  await assert.rejects(as(U.anna, upMark, ['c1', 1, P]), DENY)
  await assert.rejects(as(U.anna, `delete from marks where id = 'c2'`), /контакт или заметка/)
  await assert.rejects(as(U.anna, `update marks set id = 'zz' where id = 'c1'`), DENY)
  await grant(as, U.anna, false, false, true) // только заметки
  await as(U.anna, upNote, ['w5', 'x']); await as(U.anna, upMark, ['w5', 0, null])
  await assert.rejects(as(U.anna, upMark, ['w5', 1, null]), DENY)
  await as(U.admin, `delete from marks where id = 'c2'`)
  assert.equal((await as(U.admin, `select * from marks_private where id = 'c2'`)).length, 0) // заметка ушла вместе с точкой
})

test('без почты администратора ничего не меняется', async () => {
  const { db } = await testDb()
  await db.exec('delete from private.admins')
  await assert.rejects(db.exec((await schema()).replaceAll('admin@test.dev', 'nobody@test.dev')), /Администратор не найден/)
})
