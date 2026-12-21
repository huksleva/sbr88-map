import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js'
import type { Mark, Place } from './types'

/** Строка таблицы marks в Supabase (см. docs/supabase.sql) */
interface Row { id: string; s: number; note: string | null; contact: string | null; place: Place | null; at: string }

export interface State { marks: Record<string, Mark>; custom: Place[] }

const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
/** Почта владельца: только ему показываются кнопки правки (сервер проверяет сам) */
export const OWNER = (import.meta.env.VITE_OWNER_EMAIL as string | undefined)?.toLowerCase()

const sb: SupabaseClient | null = URL_ && KEY ? createClient(URL_, KEY) : null
export const cloud = Boolean(sb)

const LK = { marks: 'sbr88-marks', custom: 'sbr88-custom' }
const readLocal = <T,>(k: string, d: T): T => { try { const s = localStorage.getItem(k); return s ? JSON.parse(s) : d } catch { return d } }
const writeLocal = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* нет места */ } }

/** Все отметки: из Supabase, если он подключён, иначе из этого браузера.
 *  Контакты и заметки лежат в marks_private: их отдаёт только владельцу. */
export async function loadState(): Promise<State> {
  if (!sb) return { marks: readLocal(LK.marks, {}), custom: readLocal(LK.custom, []) }
  const { data, error } = await sb.from('marks').select('id, s, place, at')
  if (error) throw error
  const st: State = { marks: {}, custom: [] }
  for (const r of data as Row[]) {
    st.marks[r.id] = { s: r.s as Mark['s'], at: Date.parse(r.at) }
    if (r.place) st.custom.push(r.place)
  }
  const priv = await sb.from('marks_private').select('id, note, contact')
  // 42501 = нет прав: так база отвечает посетителю без входа. Любую другую ошибку показываем,
  // иначе заметки молча пропадут с экрана и их можно будет затереть пустыми.
  if (priv.error && priv.error.code !== '42501') throw priv.error
  for (const r of (priv.data ?? []) as Pick<Row, 'id' | 'note' | 'contact'>[]) {
    if (st.marks[r.id]) st.marks[r.id] = { ...st.marks[r.id], note: r.note ?? '', contact: r.contact ?? '' }
  }
  return st
}

/** На плохой связи не ждём бесконечно: лучше сказать об ошибке и дать повторить */
const limit = () => AbortSignal.timeout(15_000)

/** Сохраняет отметку (и свою точку, если она своя). text = false: контакт и заметка не менялись, не трогаем их */
export async function saveMark(next: State, id: string, mark: Mark, place?: Place, text = true) {
  if (!sb) { writeLocal(LK.marks, next.marks); writeLocal(LK.custom, next.custom); return }
  if (text) {
    const priv = await sb.from('marks_private').upsert({ id, note: mark.note || null, contact: mark.contact || null }).abortSignal(limit())
    if (priv.error) throw priv.error
  }
  const pub = await sb.from('marks').upsert({ id, s: mark.s, place: place ?? null, at: new Date(mark.at).toISOString() }).abortSignal(limit())
  if (pub.error) throw pub.error
}

export async function removeMark(next: State, id: string) {
  if (!sb) { writeLocal(LK.marks, next.marks); writeLocal(LK.custom, next.custom); return }
  const priv = await sb.from('marks_private').delete().eq('id', id).abortSignal(limit())
  if (priv.error) throw priv.error
  const pub = await sb.from('marks').delete().eq('id', id).abortSignal(limit())
  if (pub.error) throw pub.error
}

export function onSession(cb: (s: Session | null) => void) {
  if (!sb) return () => {}
  sb.auth.getSession().then(({ data }) => cb(data.session))
  const { data } = sb.auth.onAuthStateChange((_e, s) => cb(s))
  return () => data.subscription.unsubscribe()
}

/** Вход по ссылке на почту */
export async function signIn(email: string) {
  if (!sb) return
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: true } })
  if (error) throw error
}
export const signOut = () => sb?.auth.signOut()
