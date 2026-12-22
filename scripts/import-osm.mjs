// Выгружает из OpenStreetMap всё, что рисует карта: ЖК, УК, здания, дороги, воду и зелень
// каждого района. Результат: public/data/<район>/*.json. Сайт не ходит в Overpass сам.
// Запускается при сборке в GitHub Actions. Только некоторые районы: npm run data -- nevsky primorsky
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { addrOf, addressIndex, contactsOf, isUk } from './address.mjs'
import { boxOf, clipRing, inPoly, polygons, rd } from './geom.mjs'
import { overpass } from './overpass.mjs'

const json = f => JSON.parse(readFileSync(new URL(f, import.meta.url)))
const OUT = new URL('../public/data/', import.meta.url)
const SITE = 'https://huksleva.github.io/sbr88-map/data/'
const FILES = ['places', 'zk', 'base', 'buildings']
const ROADS = 'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|pedestrian'
const SHEDS = /^(garages?|shed|roof|service|hut|kiosk|greenhouse|carport|toilets|transformer_tower|container|storage_tank|bridge|ruins)$/ // отмечать их незачем
const SEA = json('../src/data/sea.json')
const only = process.argv.slice(2)
const districts = json('../src/data/districts.json').filter(d => !only.length || only.includes(d.id))

const fc = features => ({ type: 'FeatureCollection', features })
const feature = (properties, polys) => ({ type: 'Feature', properties, geometry: polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys } })

async function load({ id, n }, server) {
  const { p: shape, mo } = json(`../src/data/areas/${id}.json`)
  const [w, s, e, nn] = boxOf(shape.map(q => q[0]))
  const inside = ([x, y]) => x >= w && x <= e && y >= s && y <= nn && shape.some(q => inPoly(x, y, q))
  const bbox = `${s},${w},${nn},${e}`
  const view = [w - 0.01, s - 0.005, e + 0.01, nn + 0.005] // Нева и залив огромные: нужен только кусок у района

  const main = await overpass(`[out:json][timeout:240][bbox:${bbox}];
(
  way["landuse"="residential"]["name"]; relation["landuse"="residential"]["name"];
  nwr["office"]["name"~"УК|ЖКС|Жилкомсервис|управля|ТСЖ|ТСН|ЖЭС|ЖЭУ",i];
  way["natural"="water"]; way["waterway"="riverbank"]; relation["natural"="water"];
  way["leisure"="park"]; relation["leisure"="park"]; way["natural"="wood"]; relation["natural"="wood"];
  way["landuse"~"^(forest|grass|recreation_ground|meadow)$"]; relation["landuse"="forest"];
  way["highway"~"^(${ROADS})$"];
);
out geom;`, server)
  const houses = await overpass(`[out:json][timeout:300][bbox:${bbox}];
(way["building"]; relation["building"]; node["addr:housenumber"]["addr:street"];);
out geom;`, server)

  const places = [], zk = [], base = []
  const fill = (k, polys) => {
    const part = polys.flatMap(([o, ...h]) => { const c = clipRing(o, view); return c ? [[c, ...h.map(r => clipRing(r, view)).filter(Boolean)]] : [] })
    // Свои вершины есть почти у всех; у залива и больших лесов район может целиком лежать внутри
    const near = part.filter(q => q[0].some(inside) || shape.some(([o]) => inPoly(...o[0], q)))
    if (near.length) base.push(feature({ k }, near))
  }
  fill('water', SEA)
  for (const el of main) {
    const t = el.tags ?? {}, b = el.bounds
    const at = el.lat != null ? [el.lon, el.lat] : b && [(b.minlon + b.maxlon) / 2, (b.minlat + b.maxlat) / 2]
    const isZk = t.landuse === 'residential' && t.name
    if ((isZk || (t.office && isUk(t.name))) && at && inside(at)) {
      const area = mo.find(m => m.p.some(q => inPoly(...at, q)))
      if (area) places.push({ id: el.type[0] + el.id, kind: isZk ? 'ЖК' : 'УК', area: area.n, lat: rd(at[1]), lon: rd(at[0]), name: t.name, addr: addrOf(t), ...contactsOf(t) })
    }
    if (isZk) { // контур: территория с названием, чтобы её было видно на карте целиком
      const p = polygons(el).filter(q => q[0].some(inside))
      if (p.length && at && inside(at)) zk.push({ type: 'Feature', properties: { id: el.type[0] + el.id, n: t.name }, geometry: { type: 'MultiPolygon', coordinates: p } })
    } else if (t.highway) {
      const c = (el.geometry ?? []).map(p => [rd(p.lon), rd(p.lat)])
      if (!c.some(inside)) continue
      const cls = /motorway|trunk|primary/.test(t.highway) ? 1 : /secondary|tertiary/.test(t.highway) ? 2 : 3
      base.push({ type: 'Feature', properties: { k: 'road', c: cls, n: t.name ?? '' }, geometry: { type: 'LineString', coordinates: c } })
    } else if (t.natural === 'water' || t.waterway) fill('water', polygons(el))
    else if (!t.office) fill('green', polygons(el))
  }

  const buildings = []
  for (const el of houses) {
    if (!el.tags?.building) continue
    const p = polygons(el).filter(q => inside(q[0][0]) || inside(q[0][Math.floor(q[0].length / 2)]))
    const num = el.tags['addr:housenumber'] // номер дома подписан на карте, чтобы ориентироваться
    if (!p.length) continue
    const addr = addrOf(el.tags)
    buildings.push(feature({
      ...(num && { n: num }), ...(addr && { a: addr }),
      ...((addr || !SHEDS.test(el.tags.building)) && { id: el.type[0] + el.id }), // с id дом можно нажать и отметить
    }, p))
  }
  // У УК адрес в OSM обычно не заполнен: берём у дома, в котором она находится
  const need = places.filter(p => !p.addr && p.kind === 'УК')
  if (need.length) { const addressAt = addressIndex(houses); for (const p of need) p.addr = addressAt(p.lon, p.lat) }

  if (!buildings.length || !base.some(f => f.properties.k === 'road')) throw new Error(`${n}: нет домов или дорог`)
  return { places: { at: new Date().toISOString(), places }, zk: fc(zk), base: fc(base), buildings: fc(buildings) }
}

/** Не ответил ни один сервер: берём прошлую выгрузку района с самого сайта, чтобы сборка не падала */
async function previous(id) {
  return Object.fromEntries(await Promise.all(FILES.map(async f => {
    const r = await fetch(`${SITE}${id}/${f}.json`, { signal: AbortSignal.timeout(60_000) })
    if (!r.ok) throw new Error(`${id}/${f}: прошлых данных тоже нет (${r.status})`)
    return [f, await r.json()]
  })))
}

// В Actions помним, какие районы на этой неделе уже выгружены: повторный запуск берёт только остальные
const DONE = process.env.OSM_DONE
const done = new Set(DONE && existsSync(DONE) ? JSON.parse(readFileSync(DONE)) : [])
const queue = districts.filter(d => !done.has(d.id)), failed = []
async function worker(server) {
  for (let d; (d = queue.shift());) {
    const t = Date.now()
    try {
      const data = await load(d, server).then(x => { done.add(d.id); return x }, err => {
        console.warn(`::warning::${d.n}: OpenStreetMap не ответил (${err}), беру прошлые данные с сайта`)
        return previous(d.id)
      })
      mkdirSync(new URL(d.id + '/', OUT), { recursive: true })
      const size = FILES.map(f => { const txt = JSON.stringify(data[f]); writeFileSync(new URL(`${d.id}/${f}.json`, OUT), txt); return `${f} ${(data[f].features ?? data[f].places).length} (${Math.round(txt.length / 1024)} KB)` })
      console.log(`${d.n}, ${Math.round((Date.now() - t) / 1000)} с: ${size.join(', ')}`)
    } catch (err) { failed.push(d.n); console.error(`::error::${d.n}: ${err}`) }
  }
}
// По одному потоку на сервер: быстрее и не перегружает ни один из них
await Promise.all([0, 1, 2].map(worker))
if (failed.length) { console.error('Нет данных: ' + failed.join(', ')); process.exit(1) }
// Список объектов по районам: по нему сайт считает сводку, не загружая сами районы
const index = Object.fromEntries(json('../src/data/districts.json').map(d => [d.id, new URL(`${d.id}/places.json`, OUT)])
  .filter(([, f]) => existsSync(f)).map(([id, f]) => [id, json(f).places.map(p => p.id)]))
writeFileSync(new URL('index.json', OUT), JSON.stringify(index))
if (DONE) writeFileSync(DONE, JSON.stringify([...done]))
