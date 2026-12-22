// Адрес точки по зданиям OpenStreetMap: у пунктов выдачи он обычно не заполнен,
// но известен у дома, в котором они находятся.

export const short = st => st.replace(/^улица /, 'ул. ').replace(/ улица$/, ' ул.').replace(/^проспект /, 'пр. ').replace(/ проспект$/, ' пр.')
  .replace(/^переулок /, 'пер. ').replace(/ переулок$/, ' пер.').replace(/ шоссе$/, ' ш.').replace(/ бульвар$/, ' б-р').replace(/ набережная$/, ' наб.')

/** «Яхтенная ул., 24 к1» из тегов или пустая строка, если нет улицы или номера */
export function addrOf(t = {}) {
  const street = t['addr:street'] ? short(t['addr:street']) : t['addr:place']
  return street && t['addr:housenumber'] ? `${street}, ${t['addr:housenumber']}` : ''
}

const MAX = 80 // метров: дальше дом уже не ориентир
const M_LAT = 111_320

/** Расстояние в метрах от точки до отрезка */
function toSegment(lon, lat, a, b) {
  const kx = M_LAT * Math.cos((lat * Math.PI) / 180)
  const ax = (a.lon - lon) * kx, ay = (a.lat - lat) * M_LAT
  const dx = (b.lon - a.lon) * kx, dy = (b.lat - a.lat) * M_LAT
  const len = dx * dx + dy * dy
  const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0
  return Math.hypot(ax + t * dx, ay + t * dy)
}
function inside(lon, lat, g) {
  const z = g.at(-1)
  if (g.length < 4 || g[0].lon !== z.lon || g[0].lat !== z.lat) return false
  let c = false
  for (let i = 0, j = g.length - 1; i < g.length; j = i++) {
    const a = g[i], b = g[j]
    if (a.lat > lat !== b.lat > lat && lon < ((b.lon - a.lon) * (lat - a.lat)) / (b.lat - a.lat) + a.lon) c = !c
  }
  return c
}

/** Принимает элементы Overpass (out geom), возвращает функцию (lon, lat) → адрес */
export function addressIndex(elements) {
  const items = []
  for (const el of elements) {
    const addr = addrOf(el.tags)
    if (!addr) continue
    const lines = el.type === 'node' ? [[el]]
      : el.type === 'relation' ? (el.members ?? []).filter(m => m.role === 'outer' && m.geometry).map(m => m.geometry)
      : el.geometry ? [el.geometry] : []
    for (const g of lines) {
      const lats = g.map(p => p.lat), lons = g.map(p => p.lon)
      items.push({ addr, g, s: Math.min(...lats), n: Math.max(...lats), w: Math.min(...lons), e: Math.max(...lons) })
    }
  }
  return (lon, lat) => {
    const dy = MAX / M_LAT, dx = dy / Math.cos((lat * Math.PI) / 180)
    let best = '', min = MAX
    for (const { addr, g, s, n, w, e } of items) {
      if (lat < s - dy || lat > n + dy || lon < w - dx || lon > e + dx) continue
      if (inside(lon, lat, g)) return addr
      for (let i = 0; i < g.length; i++) {
        const d = toSegment(lon, lat, g[Math.max(0, i - 1)], g[i])
        if (d < min) { min = d; best = addr }
      }
    }
    return best && 'рядом с ' + best
  }
}

/** Это управляющая организация? Ищем целые слова: «ук» есть и в «конструкторском бюро», и в «Науке» */
export const isUk = name => /(^|[^а-яё])(УК|ТСЖ|ТСН|ЖКС|ЖЭС|ЖЭУ)(?![а-яё])|жилкомсервис|управляющ|домоуправл/i.test(name)

/** Телефон и сайт из тегов. Сайт только http(s): адрес попадает в ссылку */
export function contactsOf(t = {}) {
  const tel = t.phone ?? t['contact:phone'] ?? t['contact:mobile'], url = (t.website ?? t['contact:website'] ?? t.url)?.trim()
  const email = (t.email ?? t['contact:email'])?.split(/[;,\s]+/).find(s => /^[^@]+@[^@]+\.[^@.]+$/.test(s))
  const web = url && (/^https?:\/\//i.test(url) ? url : /^[^\s:/]+\.[^\s:]+$/.test(url) ? 'https://' + url : '')
  return { ...(tel && { tel: tel.split(/[;,]/).map(s => s.trim()).filter(Boolean).join('; ') }), ...(web && { web }), ...(email && { email }) }
}
