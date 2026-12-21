// Выгружает из OpenStreetMap всё, что рисует карта: ЖК, УК,
// здания, дороги, воду и зелень Приморского района. Результат: public/data/*.json.
// Запускается при каждой сборке в GitHub Actions: сайт не ходит в Overpass сам.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { addrOf, addressIndex } from './address.mjs'

const AREAS = JSON.parse(readFileSync(new URL('../src/data/mo.json', import.meta.url)))
const SERVERS = process.env.OVERPASS ? [process.env.OVERPASS] : [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
]
const OUT = new URL('../public/data/', import.meta.url)

let s = 90, w = 180, n = -90, e = -180
for (const m of AREAS) for (const r of m.r) for (const [x, y] of r) {
  s = Math.min(s, y); n = Math.max(n, y); w = Math.min(w, x); e = Math.max(e, x)
}
const BBOX = `${s},${w},${n},${e}`

function inRing(x, y, r) {
  let c = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [a, b] = r[i], [p, q] = r[j]
    if (b > y !== q > y && x < ((p - a) * (y - b)) / (q - b) + a) c = !c
  }
  return c
}
const areaOf = (lon, lat) => AREAS.find(m => m.r.some(r => inRing(lon, lat, r)))?.n ?? null
const rd = v => Math.round(v * 1e5) / 1e5

/** Серверы Overpass часто перегружены: обходим все по кругу с паузой, а не долбим один */
const ROUNDS = 3, PAUSE = Number(process.env.OVERPASS_PAUSE ?? 15_000)
async function overpass(query) {
  let last
  for (let round = 0; round < ROUNDS; round++) {
    if (round) await new Promise(f => setTimeout(f, PAUSE))
    for (const url of SERVERS) {
      try {
        const r = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'sbr88-map (github.com/huksleva/sbr88-map)' },
          body: 'data=' + encodeURIComponent(query),
          signal: AbortSignal.timeout(300_000),
        })
        if (!r.ok) throw new Error(`${url} ${r.status}`)
        const j = await r.json()
        // Перегруженный сервер может отдать с кодом 200 обрывок (remark) или старую копию: так с карты пропадали ЖК
        if (j.remark) throw new Error(`${url} неполный ответ: ${j.remark}`)
        const age = (Date.now() - Date.parse(j.osm3s?.timestamp_osm_base)) / 864e5
        if (!(age < 7)) throw new Error(`${url} устаревшие данные: ${j.osm3s?.timestamp_osm_base}`)
        if (!j.elements?.length) throw new Error(`${url} пустой ответ`)
        return j.elements
      } catch (err) { last = err; console.warn(String(err)) }
    }
  }
  throw last
}

/** Не ответил ни один сервер: берём прошлую выгрузку с самого сайта, чтобы сборка не падала */
const SITE = 'https://huksleva.github.io/sbr88-map/data/'
let stale = false
async function previous(name, err) {
  console.warn(`::warning::${name}: OpenStreetMap не ответил (${err}), беру прошлые данные с сайта`)
  stale = true
  const r = await fetch(SITE + name, { signal: AbortSignal.timeout(60_000) })
  if (!r.ok) throw new Error(`${name}: прошлых данных тоже нет (${r.status})`)
  return r.json()
}
const previousPlaces = async err => (await previous('places.json', err)).filter(p => p.kind === 'ЖК' || p.kind === 'УК')

/** Кольцо из геометрии пути Overpass, если оно хоть одной точкой в районе */
function ring(geom) {
  if (!geom?.length) return null
  const c = geom.map(p => [rd(p.lon), rd(p.lat)])
  const mid = geom[Math.floor(geom.length / 2)]
  if (!areaOf(geom[0].lon, geom[0].lat) && !areaOf(mid.lon, mid.lat)) return null
  return c
}
const closed = c => c.length > 3 && c[0][0] === c.at(-1)[0] && c[0][1] === c.at(-1)[1]
const fc = features => ({ type: 'FeatureCollection', features })
const save = (name, data) => {
  const txt = JSON.stringify(data)
  writeFileSync(new URL(name, OUT), txt)
  console.log(`${name}: ${(txt.length / 1024).toFixed(0)} KB, ${data.features?.length ?? data.length} объектов`)
}

mkdirSync(OUT, { recursive: true })

// 1. Объекты для обхода
let places = []
try {
for (const el of await overpass(`[out:json][timeout:240][bbox:${BBOX}];
(
  way["landuse"="residential"]["name"];
  relation["landuse"="residential"]["name"];
  nwr["office"]["name"~"УК|ЖКС|Жилкомсервис|управля|ТСЖ",i];
);
out center tags;`)) {
  const p = el.center ?? (el.lat != null ? el : null)
  if (!p) continue
  const area = areaOf(p.lon, p.lat)
  if (!area) continue
  const t = el.tags ?? {}
  const kind = t.landuse === 'residential' ? 'ЖК' : 'УК'
  places.push({
    id: el.type[0] + el.id, kind, area, lat: rd(p.lat), lon: rd(p.lon),
    name: t.name,
    addr: addrOf(t),
  })
}
} catch (err) { places = await previousPlaces(err) }
// 1а. Контуры ЖК: территории с названиями, чтобы их было видно на карте целиком
let zk = []
try {
for (const el of await overpass(`[out:json][timeout:240][bbox:${BBOX}];
(way["landuse"="residential"]["name"]; relation["landuse"="residential"]["name"];);
out geom;`)) {
  const geoms = el.type === 'relation'
    ? (el.members ?? []).filter(m => m.role === 'outer').map(m => m.geometry)
    : [el.geometry]
  const rings = geoms.map(ring).filter(c => c && closed(c))
  if (!rings.length) continue
  zk.push({ type: 'Feature', properties: { id: el.type[0] + el.id, n: el.tags?.name ?? '' }, geometry: { type: 'MultiPolygon', coordinates: rings.map(r => [r]) } })
}
} catch (err) { zk = (await previous('zk.json', err)).features }
save('zk.json', fc(zk))

// 2. Подложка: вода, зелень, дороги
const ROADS = 'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|pedestrian'
let base = []
try {
for (const el of await overpass(`[out:json][timeout:240][bbox:${BBOX}];
(
  way["natural"="water"]; way["waterway"="riverbank"]; relation["natural"="water"];
  way["leisure"="park"]; way["landuse"~"^(forest|grass|recreation_ground|meadow)$"]; way["natural"="wood"];
  way["highway"~"^(${ROADS})$"];
);
out geom;`)) {
  const t = el.tags ?? {}
  const k = t.highway ? 'road' : t.natural === 'water' || t.waterway ? 'water' : 'green'
  const geoms = el.type === 'relation'
    ? (el.members ?? []).filter(m => m.role === 'outer').map(m => m.geometry)
    : [el.geometry]
  for (const g of geoms) {
    const c = ring(g)
    if (!c) continue
    if (k === 'road') {
      const cls = /motorway|trunk|primary/.test(t.highway) ? 1 : /secondary|tertiary/.test(t.highway) ? 2 : t.highway === 'service' ? 4 : 3
      base.push({ type: 'Feature', properties: { k, c: cls, n: t.name ?? '' }, geometry: { type: 'LineString', coordinates: c } })
    } else if (closed(c)) {
      base.push({ type: 'Feature', properties: { k }, geometry: { type: 'Polygon', coordinates: [c] } })
    }
  }
}
} catch (err) { base = (await previous('base.json', err)).features }
save('base.json', fc(base))

// 3. Здания: рисуем их и берём из них адреса
let buildings = [], els = []
try {
els = await overpass(`[out:json][timeout:300][bbox:${BBOX}];way["building"];out geom;`)
for (const el of els) {
  const c = ring(el.geometry)
  const n = el.tags?.['addr:housenumber'] // номер дома подписан на карте, чтобы ориентироваться
  if (c && closed(c)) buildings.push({ type: 'Feature', properties: n ? { n } : {}, geometry: { type: 'Polygon', coordinates: [c] } })
}
} catch (err) { buildings = (await previous('buildings.json', err)).features }
save('buildings.json', fc(buildings))

// 4. Адреса для УК, у которых в OSM они не заполнены
// Дома-отношения (с дворами) и адреса отдельными точками. Без них обойдёмся: сборку из-за них не роняем
const extra = !els.length ? [] : await overpass(`[out:json][timeout:120][bbox:${BBOX}];
(relation["building"]["addr:housenumber"]; node["addr:housenumber"]["addr:street"];);
out geom;`).catch(err => { console.warn('Дополнительные адреса не загрузились: ' + err); return [] })
const addressAt = addressIndex([...els, ...extra])
for (const p of places) if (!p.addr && p.kind === 'УК') p.addr = addressAt(p.lon, p.lat)
if (!els.length && places.some(p => !p.addr && p.kind === 'УК')) { // здания не загрузились: адреса УК берём прошлые
  const old = new Map((await previousPlaces('нет зданий').catch(() => [])).map(p => [p.id, p.addr]))
  for (const p of places) if (!p.addr && p.kind === 'УК') p.addr = old.get(p.id) ?? ''
}
console.log(`без адреса: ${places.filter(p => !p.addr && p.kind === 'УК').length}`)
save('places.json', places)
// Дата в меню сайта: если хоть что-то взято из прошлой выгрузки, оставляем прошлую
const meta = stale ? await previous('meta.json', 'часть данных прошлая').catch(() => null) : null
writeFileSync(new URL('meta.json', OUT), JSON.stringify(meta ?? { at: new Date().toISOString() }))
