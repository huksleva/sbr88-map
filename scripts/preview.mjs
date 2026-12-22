// Картинка каждого района для первого экрана: public/data/<район>/preview.svg.
// Она видна, пока не запустилась настоящая карта, поэтому проекция и цвета те же, что в src/MapView.tsx.
// Делается при каждой сборке из уже выгруженных данных, сеть не нужна.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { boxOf } from './geom.mjs'

const json = f => JSON.parse(readFileSync(new URL(f, import.meta.url)))
const SIZE = 1600 // длинная сторона в единицах рисунка: точности хватает и большому экрану
const my = lat => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * (180 / Math.PI) // Меркатор в градусах, как долгота

let total = 0
const boxes = {}
for (const { id, n } of json('../src/data/districts.json')) {
  const dir = new URL(`../public/data/${id}/`, import.meta.url)
  boxes[id] = boxOf(json(`../src/data/areas/${id}.json`).p.map(q => q[0]))
  if (!existsSync(new URL('base.json', dir))) { console.warn(`${n}: данных нет, картинку пропускаю`); continue }
  const { p: shape, mo } = json(`../src/data/areas/${id}.json`)
  const [w, s, e, nn] = boxOf(shape.map(q => q[0])), top = my(nn), k = SIZE / Math.max(e - w, top - my(s))
  const W = Math.round((e - w) * k), H = Math.round((top - my(s)) * k)
  /** Путь без точек, которые при таком размере сливаются. Мельче min единиц не рисуем совсем */
  const path = (pts, close, min = 0) => {
    const out = []
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9
    for (const [lon, lat] of pts) {
      const x = Math.round((lon - w) * k), y = Math.round((top - my(lat)) * k), l = out.at(-1)
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
      if (!l || Math.hypot(x - l[0], y - l[1]) >= 3) out.push([x, y])
    }
    if (x1 < 0 || y1 < 0 || x0 > W || y0 > H || Math.max(x1 - x0, y1 - y0) < min || out.length < 2) return ''
    return 'M' + out.map(([x, y], i) => (i ? `${x - out[i - 1][0]} ${y - out[i - 1][1]}` : `${x} ${y}l`)).join(' ').replace('l ', 'l').replaceAll(' -', '-') + (close ? 'z' : '')
  }
  const polys = g => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates)
  const fill = (fs, min) => fs.flatMap(f => polys(f.geometry)).flatMap(p => p.map(r => path(r, true, min))).join('')
  const base = json(new URL('base.json', dir)).features, zk = json(new URL('zk.json', dir)).features
  const road = c => base.filter(f => f.properties.k === 'road' && f.properties.c === c).map(f => path(f.geometry.coordinates, false, c === 3 ? 8 : 0)).join('')
  const [r1, r2, r3] = [1, 2, 3].map(road)
  const areas = mo.flatMap(m => m.p).flatMap(p => p.map(r => path(r, true))).join('')
  const line = (d, color, width) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}"/>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="none"><style>path{fill-rule:evenodd;vector-effect:non-scaling-stroke;stroke-linejoin:round}</style>` +
    `<path d="${areas}" fill="#F1F3F6"/><path d="${fill(base.filter(f => f.properties.k === 'green'), 5)}" fill="#DCEBD5"/><path d="${fill(base.filter(f => f.properties.k === 'water'), 4)}" fill="#D4E4F4"/>` +
    line(r3, '#DFE2E8', 0.5) + line(r2, '#D5D9E0', 1.6) + line(r1, '#D5D9E0', 2.6) + line(r2, '#fff', 1) + line(r1, '#fff', 1.8) +
    `<path d="${fill(zk, 3)}" fill="#1F3C88" fill-opacity=".22" stroke="#1F3C88" stroke-opacity=".7" stroke-width=".8"/>` +
    `<path d="M-9-9H${W + 9}V${H + 9}H-9z${shape.flatMap(p => p.map(r => path(r, true))).join('')}" fill="#fff"/>` + line(areas, '#B8BEC9', 1.2) + '</svg>'
  writeFileSync(new URL('preview.svg', dir), svg)
  total += svg.length
  if (process.argv.includes('-v')) console.log(n, Math.round(svg.length / 1024), 'KB')
}
// Рамки районов: по ним картинку ставят на место, не дожидаясь файла с границами
writeFileSync(new URL('../src/boxes.json', import.meta.url), JSON.stringify(boxes).replaceAll('],', '],\n') + '\n')
console.log(`Картинки районов: ${Math.round(total / 1024)} KB`)
