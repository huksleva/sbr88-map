// Выгружает из OpenStreetMap всё, что рисует карта: ЖК, УК, ПВЗ, спортмагазины,
// здания, дороги, воду и зелень Приморского района. Результат: public/data/*.json.
// Запускается при каждой сборке в GitHub Actions: сайт не ходит в Overpass сам.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { addrOf, addressIndex, short } from './address.mjs'

const AREAS = JSON.parse(readFileSync(new URL('../src/data/mo.json', import.meta.url)))
const SERVERS = [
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

async function overpass(query) {
  let last
  for (const url of SERVERS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'sbr88-map (github.com/huksleva/sbr88-map)' },
          body: 'data=' + encodeURIComponent(query),
          signal: AbortSignal.timeout(300_000),
        })
        if (!r.ok) throw new Error(`${url} ${r.status}`)
        return (await r.json()).elements
      } catch (err) { last = err; console.warn(String(err)); await new Promise(f => setTimeout(f, 5000)) }
    }
  }
  throw last
}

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
const places = []
for (const el of await overpass(`[out:json][timeout:240][bbox:${BBOX}];
(
  way["landuse"="residential"]["name"];
  relation["landuse"="residential"]["name"];
  nwr["office"]["name"~"УК|ЖКС|Жилкомсервис|управля|ТСЖ",i];
  nwr["shop"="outpost"];
  nwr["amenity"="parcel_locker"]["brand"~"Ozon|Wildberries|Яндекс",i];
  nwr["shop"="sports"];
);
out center tags;`)) {
  const p = el.center ?? (el.lat != null ? el : null)
  if (!p) continue
  const area = areaOf(p.lon, p.lat)
  if (!area) continue
  const t = el.tags ?? {}
  const kind = t.landuse === 'residential' ? 'ЖК' : t.office ? 'УК' : t.shop === 'sports' ? 'Спорт' : 'ПВЗ'
  places.push({
    id: el.type[0] + el.id, kind, area, lat: rd(p.lat), lon: rd(p.lon),
    name: t.name || t.brand || t.operator || (kind === 'ПВЗ' ? 'Пункт выдачи' : 'Без названия'),
    addr: addrOf(t),
  })
}
// 1а. Жилые дома: каждый многоквартирный дом района с адресом
let houses = 0
for (const el of await overpass(`[out:json][timeout:240][bbox:${BBOX}];
(
  way["building"~"^(apartments|residential|dormitory)$"];
  way["building"="yes"]["addr:housenumber"]["building:levels"~"^([4-9]|[1-9][0-9])$"];
);
out center tags;`)) {
  const p = el.center
  if (!p) continue
  const area = areaOf(p.lon, p.lat)
  if (!area) continue
  const t = el.tags ?? {}
  const street = t['addr:street'] ? short(t['addr:street']) : t['addr:place'] ?? ''
  const num = t['addr:housenumber'] ?? ''
  const addr = [street, num].filter(Boolean).join(', ')
  places.push({ id: el.type[0] + el.id, kind: 'Дом', area, lat: rd(p.lat), lon: rd(p.lon), name: addr || 'Жилой дом', addr: t['building:levels'] ? `${t['building:levels']} эт.` : '' })
  houses++
}
console.log(`жилых домов: ${houses}`)

// 1б. Контуры ЖК: территории с названиями, чтобы их было видно на карте целиком
const zk = []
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
save('zk.json', fc(zk))

// 2. Подложка: вода, зелень, дороги
const ROADS = 'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|pedestrian'
const base = []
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
save('base.json', fc(base))

// 3. Здания: рисуем их и берём из них адреса
const buildings = []
const els = await overpass(`[out:json][timeout:300][bbox:${BBOX}];way["building"];out geom;`)
for (const el of els) {
  const c = ring(el.geometry)
  if (c && closed(c)) buildings.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [c] } })
}
save('buildings.json', fc(buildings))

// 4. Адреса для УК, ПВЗ и магазинов, у которых в OSM они не заполнены
// Дома-отношения (с дворами) и адреса отдельными точками. Без них обойдёмся: сборку из-за них не роняем
const extra = await overpass(`[out:json][timeout:120][bbox:${BBOX}];
(relation["building"]["addr:housenumber"]; node["addr:housenumber"]["addr:street"];);
out geom;`).catch(err => { console.warn('Дополнительные адреса не загрузились: ' + err); return [] })
const addressAt = addressIndex([...els, ...extra])
for (const p of places) if (!p.addr && p.kind !== 'ЖК' && p.kind !== 'Дом') p.addr = addressAt(p.lon, p.lat)
console.log(`без адреса: ${places.filter(p => !p.addr && p.kind !== 'ЖК' && p.kind !== 'Дом').length}`)
save('places.json', places)
writeFileSync(new URL('meta.json', OUT), JSON.stringify({ at: new Date().toISOString() }))
