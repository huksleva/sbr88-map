import list from './data/districts.json'

type Ring = [number, number][]
type Poly = Ring[] // внешнее кольцо и дырки, [lon, lat]
export interface District { id: string; n: string; gen: string }
/** Границы района и его муниципальных округов */
export interface Shape { p: Poly[]; mo: { n: string; p: Poly[] }[] }

export const DISTRICTS: District[] = list
/** До выбора районов карта была только про Приморский: он открывается первым, к нему относятся и старые свои точки */
export const HOME = 'primorsky'

const files = import.meta.glob<Shape>('./data/areas/*.json', { import: 'default' })
export const loadShape = (id: string) => files[`./data/areas/${id}.json`]()

const get = async (path: string) => {
  const r = await fetch(import.meta.env.BASE_URL + 'data/' + path)
  if (!r.ok) throw new Error('network ' + r.status)
  return r.json()
}
/** Начатые заранее загрузки. Забрали: забываем, чтобы не держать в памяти слои прошлых районов */
const early = new Map<string, Promise<unknown>>()
/** Слои района качаются, пока ещё готовится код карты */
export function preloadLayers(id: string) {
  early.clear()
  for (const f of ['zk', 'base']) { const p = get(`${id}/${f}.json`); p.catch(() => {}); early.set(`${id}/${f}.json`, p) }
}
export function loadLayer(path: string) {
  const p = early.get(path)
  early.delete(path)
  return p ? p.catch(() => get(path)) : get(path)
}

const KEY = 'sbr88-district'
const known = (id: string | null) => DISTRICTS.find(d => d.id === id)
/** Район из ссылки (?district=nevsky), иначе прошлый выбор */
export function firstDistrict(): District {
  let saved: string | null = null
  try { saved = localStorage.getItem(KEY) } catch { /* хранилище закрыто */ }
  return known(new URLSearchParams(location.search).get('district')) ?? known(saved) ?? known(HOME)!
}
/** Запоминает выбор в браузере и в адресе, чтобы ссылкой на район можно было поделиться */
export function rememberDistrict(id: string) {
  try { localStorage.setItem(KEY, id) } catch { /* хранилище закрыто */ }
  const u = new URL(location.href)
  u.searchParams.set('district', id)
  history.replaceState(null, '', u)
}

function inRing(lon: number, lat: number, r: Ring) {
  let c = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [a, b] = r[i], [e, f] = r[j]
    if (b > lat !== f > lat && lon < ((e - a) * (lat - b)) / (f - b) + a) c = !c
  }
  return c
}

/** Название округа, в который попадает точка, или null вне района */
export function areaOf(shape: Shape, lat: number, lon: number): string | null {
  return shape.mo.find(m => m.p.some(([o, ...h]) => inRing(lon, lat, o) && !h.some(r => inRing(lon, lat, r))))?.n ?? null
}

/** Границы района [[south, west], [north, east]] */
export function boundsOf(shape: Shape): [[number, number], [number, number]] {
  let s = 90, w = 180, n = -90, e = -180
  for (const [o] of shape.p) for (const [x, y] of o) {
    s = Math.min(s, y); n = Math.max(n, y); w = Math.min(w, x); e = Math.max(e, x)
  }
  return [[s, w], [n, e]]
}
