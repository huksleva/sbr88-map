import type { Session, SupabaseClient } from '@supabase/supabase-js'
import type { Mark, Place } from './types'

/** Строка таблицы marks в Supabase (см. docs/supabase.sql) */
interface Row { id: string; s: number; note: string | null; contact: string | null; place: Place | null; at: string }

export interface State { marks: Record<string, Mark>; custom: Place[] }

const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
/** Почта владельца нужна, только пока в базе не выполнен новый docs/supabase.sql с ролями */
const OWNER = (import.meta.env.VITE_OWNER_EMAIL as string | undefined)?.toLowerCase()

/** Ошибка входа, с которой вернул Google или ссылка из письма. Читаем сразу: клиент Supabase чистит адрес */
export const loginError = new URLSearchParams(location.hash.slice(1)).get('error_description') ?? new URLSearchParams(location.search).get('error_description')
if (loginError) history.replaceState(null, '', location.pathname)

export const cloud = Boolean(URL_ && KEY)
let client: Promise<SupabaseClient> | null = null
/** Клиент Supabase, или null, если база не подключена. Библиотека большая: грузим её отдельно, чтобы не задерживать первый экран */
const db = async (): Promise<SupabaseClient | null> => {
  if (!URL_ || !KEY) return null
  client ??= import('@supabase/supabase-js').then(m => m.createClient(URL_, KEY))
  try { return await client } catch (e) { client = null; throw e } // не загрузилась: в следующий раз пробуем снова
}

const LK = { marks: 'sbr88-marks', custom: 'sbr88-custom' }
const readLocal = <T,>(k: string, d: T): T => { try { const s = localStorage.getItem(k); return s ? JSON.parse(s) : d } catch { return d } }
const writeLocal = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* нет места */ } }

const PAGE = 1000
/** Все строки запроса. База отдаёт не больше тысячи за раз, а об остальных молчит */
async function every<T>(ask: (from: number, to: number) => PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>): Promise<T[]> {
  const all: T[] = []
  for (;;) {
    const { data, error } = await ask(all.length, all.length + PAGE - 1)
    if (error) throw error
    const rows = data as T[]
    all.push(...rows)
    if (rows.length < PAGE) return all
  }
}

/** Все отметки: из Supabase, если он подключён, иначе из этого браузера.
 *  Контакты и заметки лежат в marks_private: база отдаёт их только тем, у кого есть право notes. */
export async function loadState(): Promise<State> {
  const sb = await db()
  if (!sb) return { marks: readLocal(LK.marks, {}), custom: readLocal(LK.custom, []) }
  const rows = await every<Row>((a, b) => sb.from('marks').select('id, s, place, at').order('id').range(a, b))
  const st: State = { marks: {}, custom: [] }
  for (const r of rows) {
    st.marks[r.id] = { s: r.s as Mark['s'], at: Date.parse(r.at) }
    if (r.place) st.custom.push(r.place)
  }
  // Без входа заметки закрыты всегда, не спрашиваем
  if (!(await sb.auth.getSession()).data.session) return st
  type Priv = Pick<Row, 'id' | 'note' | 'contact'>
  const priv = await every<Priv>((a, b) => sb.from('marks_private').select('id, note, contact').order('id').range(a, b))
  // 42501 = нет прав на заметки. Любую другую ошибку показываем,
  // иначе заметки молча пропадут с экрана и их можно будет затереть пустыми.
    .catch((e: { code?: string }) => { if (e.code === '42501') return []; throw e })
  for (const r of priv) {
    if (st.marks[r.id]) st.marks[r.id] = { ...st.marks[r.id], note: r.note ?? '', contact: r.contact ?? '' }
  }
  return st
}

/** На плохой связи не ждём бесконечно: лучше сказать об ошибке и дать повторить */
const limit = () => AbortSignal.timeout(15_000)

/** Сохраняет отметку (и свою точку, если она своя). text = false: контакт и заметка не менялись, не трогаем их */
export async function saveMark(next: State, id: string, mark: Mark, place?: Place, text = true) {
  const sb = await db()
  if (!sb) { writeLocal(LK.marks, next.marks); writeLocal(LK.custom, next.custom); return }
  if (text) {
    const priv = await sb.from('marks_private').upsert({ id, note: mark.note || null, contact: mark.contact || null }).abortSignal(limit())
    if (priv.error) throw priv.error
  }
  const pub = await sb.from('marks').upsert({ id, s: mark.s, place: place ?? null, at: new Date(mark.at).toISOString() }).abortSignal(limit())
  if (pub.error) throw pub.error
}

export async function removeMark(next: State, id: string) {
  const sb = await db()
  if (!sb) { writeLocal(LK.marks, next.marks); writeLocal(LK.custom, next.custom); return }
  const pub = await sb.from('marks').delete().eq('id', id).select('id').abortSignal(limit())
  if (pub.error) throw pub.error
  if (!pub.data.length) { // без прав база молча ничего не удаляет: отличаем это от «уже удалили до нас»
    const left = await sb.from('marks').select('id').eq('id', id).abortSignal(limit())
    if (left.error) throw left.error
    if (left.data.length) throw Object.assign(new Error('нет прав на удаление'), { code: '42501' })
  }
  const priv = await sb.from('marks_private').delete().eq('id', id).abortSignal(limit())
  if (priv.error && priv.error.code !== '42501') throw priv.error
}

/** Функции, которые администратор включает каждому отдельно */
export interface Rights { marks: boolean; points: boolean; notes: boolean }
export interface Access extends Rights { admin: boolean; state: 'asked' | 'granted' | 'declined' | null; photos?: boolean /* нет, пока база не обновлена */ }
export interface User extends Access { user_id: string; email: string; name: string; asked_at: string | null }

export const VIEWER: Access = { admin: false, state: null, marks: false, points: false, notes: false }
const FULL: Access = { admin: false, state: null, marks: true, points: true, notes: true }

/** Что можно текущему посетителю. Это только для кнопок: запреты проверяет база */
export async function loadAccess(): Promise<Access> {
  const sb = await db()
  if (!sb) return FULL
  const { data: { session } } = await sb.auth.getSession()
  if (!session) return VIEWER
  const { data, error } = await sb.rpc('my_access').abortSignal(limit())
  if (error?.code === 'PGRST202') return session.user.email?.toLowerCase() === OWNER ? FULL : VIEWER // роли в базе ещё не заведены
  if (error) throw error
  return data as Access
}

/** Кто последним менял отметку. Не редактору или в необновлённой базе: пусто */
export async function loadAuthors(): Promise<Record<string, string>> {
  const sb = await db()
  if (!sb) return {}
  const rows = await every<{ id: string; name: string }>((a, b) => sb.rpc('mark_authors').order('id').range(a, b).abortSignal(limit())).catch(() => [])
  return Object.fromEntries(rows.map(a => [a.id, a.name]))
}

export interface Photo { path: string; url: string; at: number }
/** Фото объекта, новые первыми. Ссылки временные: хранилище закрыто от посторонних */
export async function listPhotos(id: string): Promise<Photo[]> {
  const sb = await db()
  if (!sb) return []
  const box = sb.storage.from('photos')
  const { data, error } = await box.list(id, { sortBy: { column: 'name', order: 'desc' } })
  if (error) throw error
  if (!data.length) return []
  const paths = data.map(f => `${id}/${f.name}`)
  const urls = await box.createSignedUrls(paths, 3600)
  if (urls.error) throw urls.error
  return urls.data.flatMap((u, i) => (u.signedUrl ? [{ path: paths[i], url: u.signedUrl, at: parseInt(data[i].name) }] : []))
}
export async function addPhoto(id: string, blob: Blob) {
  const sb = await db()
  const { error } = await sb!.storage.from('photos').upload(`${id}/${Date.now()}.jpg`, blob, { contentType: 'image/jpeg' })
  if (error) throw error
}
export async function removePhoto(...paths: string[]) {
  const sb = await db()
  if (!sb || !paths.length) return
  const { data, error } = await sb.storage.from('photos').remove(paths)
  if (error) throw error
  if (!data.length) throw new Error('нет прав на удаление')
}

async function call(fn: string, args?: Record<string, unknown>) {
  const sb = await db()
  if (!sb) throw new Error('база не подключена')
  const { data, error } = await sb.rpc(fn, args).abortSignal(limit())
  if (error) throw error
  return data
}
export const requestAccess = () => call('request_access')
export const listUsers = () => call('list_users') as Promise<User[]>
export const setAccess = (id: string, r: Rights) => call('set_access', { target: id, can_marks: r.marks, can_points: r.points, can_notes: r.notes })
export const declineAccess = (id: string) => call('decline_access', { target: id })

/** Включён ли в Supabase вход через Google: пока нет, кнопку не показываем */
export async function googleEnabled(): Promise<boolean> {
  if (!URL_ || !KEY) return false
  const r = await fetch(`${URL_}/auth/v1/settings`, { headers: { apikey: KEY }, signal: limit() })
  return r.ok && Boolean((await r.json()).external?.google)
}
export async function signInGoogle() {
  const sb = await db()
  if (!sb) return
  const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: 'select_account' } } })
  if (error) throw error
}

export function onSession(cb: (s: Session | null) => void) {
  let off = () => {}, gone = false
  db().then(sb => {
    if (!sb || gone) return
    const { data } = sb.auth.onAuthStateChange((_e, s) => cb(s))
    off = () => data.subscription.unsubscribe()
  }, () => {}) // об этом уже скажет загрузка отметок
  return () => { gone = true; off() }
}

/** Вход по ссылке на почту */
export async function signIn(email: string) {
  const sb = await db()
  if (!sb) return
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: true } })
  if (error) throw error
}
export const signOut = async () => { await (await db())?.auth.signOut() }
