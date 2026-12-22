// Границы районов и муниципальных округов: src/data/areas/<район>.json и залив src/data/sea.json.
// Меняются редко, поэтому лежат в репозитории. Запускать вручную, если границы изменились: npm run areas
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { boxOf, clipRing, inPoly, polygons, simplify } from './geom.mjs'
import { overpass } from './overpass.mjs'

const DATA = new URL('../src/data/', import.meta.url)
const districts = JSON.parse(readFileSync(new URL('districts.json', DATA)))
const prep = l => simplify(l, 3e-5) // около 3 м
const save = (name, data) => { const t = JSON.stringify(data); writeFileSync(new URL(name, DATA), t); console.log(name, Math.round(t.length / 1024) + ' KB') }

const RENAMED = { Ланское: 'Чёрная речка' } // в OSM ещё старое название
function title(name) {
  const n = name.replace(/^округ (?!№)/, '').replace(/^округ/, 'Округ')
  return RENAMED[n] ?? n
}

const [adm, sea] = await Promise.all([
  overpass('[out:json][timeout:240];area["ISO3166-2"="RU-SPE"][admin_level=4]->.a;relation(area.a)[boundary=administrative][admin_level~"^(5|8)$"];out geom;'),
  overpass('[out:json][timeout:240];relation(id:1114253,9408222);out geom;', 1), // Невская губа и Финский залив
])
mkdirSync(new URL('areas/', DATA), { recursive: true })
const okrugs = adm.filter(e => e.tags.admin_level === '8').map(e => ({ n: title(e.tags.name), p: polygons(e, prep) }))
let used = 0
for (const d of districts) {
  const p = polygons(adm.find(e => e.id === d.osm), prep)
  // Округ принадлежит району, внутри которого лежит большинство его вершин (часть всегда на общей границе)
  const mo = okrugs.filter(o => {
    const v = o.p.flatMap(q => q[0]), [w, s, e, n] = boxOf([v]), grid = []
    for (let i = 1; i < 20; i++) for (let j = 1; j < 20; j++) { const x = w + (e - w) * i / 20, y = s + (n - s) * j / 20; if (o.p.some(q => inPoly(x, y, q))) grid.push([x, y]) }
    return grid.filter(([x, y]) => p.some(q => inPoly(x, y, q))).length > grid.length / 2
  }).sort((a, b) => a.n.localeCompare(b.n, 'ru', { numeric: true }))
  used += mo.length
  console.log(d.n, p.length, mo.map(m => m.n).join(', '))
  save(`areas/${d.id}.json`, { p, mo })
}
if (used !== okrugs.length) throw new Error(`округов ${okrugs.length}, разложено по районам ${used}`)

const box = [29.3, 59.55, 30.9, 60.35]
save('sea.json', sea.flatMap(e => polygons(e, prep)).flatMap(([o, ...h]) => {
  const c = clipRing(o, box)
  return c ? [[c, ...h.map(r => clipRing(r, box)).filter(Boolean)]] : []
}))
