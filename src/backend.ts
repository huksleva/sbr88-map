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

/** Все отметки: из Supabase, если он подключён, иначе из этого браузера */
export async function loadState(): Promise<State> {
  if (!sb) return { marks: readLocal(LK.marks, {}), custom: readLocal(LK.custom, []) }
  const { data, error } = await sb.from('marks').select('*')
  if (error) throw error
  const st: State = { marks: {}, custom: [] }
  for (const r of data as Row[]) {
    st.marks[r.id] = { s: r.s as Mark['s'], note: r.note ?? '', contact: r.contact ?? '', at: Date.parse(r.at) }
    if (r.place) st.custom.push(r.place)
  }
  return st
}

/** Сохраняет отметку (и свою точку, если она своя) */
export async function saveMark(next: State, id: string, mark: Mark, place?: Place) {
  if (!sb) { writeLocal(LK.marks, next.marks); writeLocal(LK.custom, next.custom); return }
  const { error } = await sb.from('marks').upsert({
    id, s: mark.s, note: mark.note || null, contact: mark.contact || null,
    place: place ?? null, at: new Date(mark.at).toISOString(),
  })
  if (error) throw error
}

export async function removeMark(next: State, id: string) {
  if (!sb) { writeLocal(LK.marks, next.marks); writeLocal(LK.custom, next.custom); return }
  const { error } = await sb.from('marks').delete().eq('id', id)
  if (error) throw error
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
