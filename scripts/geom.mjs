// Геометрия для выгрузки: сборка контуров OSM из отрезков, обрезка по рамке, упрощение.
// Полигон = [внешнее кольцо, ...дырки], кольцо = замкнутый список [lon, lat].

export const rd = v => Math.round(v * 1e5) / 1e5
const same = (a, b) => a[0] === b[0] && a[1] === b[1]
export const isClosed = c => c.length > 3 && same(c[0], c.at(-1))

export function inRing(x, y, r) {
  let c = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [a, b] = r[i], [p, q] = r[j]
    if (b > y !== q > y && x < ((p - a) * (y - b)) / (q - b) + a) c = !c
  }
  return c
}
export const inPoly = (x, y, [outer, ...holes]) => inRing(x, y, outer) && !holes.some(h => inRing(x, y, h))
export function boxOf(rings) {
  let w = 180, s = 90, e = -180, n = -90
  for (const r of rings) for (const [x, y] of r) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y) }
  return [w, s, e, n]
}

/** Соединяет отрезки концами в кольца. Что не замкнулось, отбрасывает */
export function stitch(lines) {
  const rings = [], open = [], ends = new Map(), key = p => p.join()
  for (const l of lines) {
    if (l.length < 2) continue
    if (isClosed(l)) { rings.push(l); continue }
    const i = open.push(l) - 1
    for (const p of [l[0], l.at(-1)]) ends.set(key(p), [...(ends.get(key(p)) ?? []), i])
  }
  const used = new Set()
  for (let i = 0; i < open.length; i++) {
    if (used.has(i)) continue
    used.add(i)
    const c = [...open[i]]
    while (!isClosed(c)) {
      const next = ends.get(key(c.at(-1)))?.find(k => !used.has(k))
      if (next === undefined) break
      used.add(next)
      const l = open[next]
      for (const p of (same(l[0], c.at(-1)) ? l : [...l].reverse()).slice(1)) c.push(p)
    }
    if (isClosed(c)) rings.push(c)
  }
  return rings
}

/** Дугласа — Пекера, eps в градусах широты. Концы линии не двигаются, поэтому общие границы соседей совпадают */
export function simplify(l, eps) {
  if (l.length < 3) return l
  const kx = Math.cos((l[0][1] * Math.PI) / 180)
  const keep = new Set([0, l.length - 1]), todo = [[0, l.length - 1]]
  while (todo.length) {
    const [a, b] = todo.pop()
    const [ax, ay] = l[a], dx = (l[b][0] - ax) * kx, dy = l[b][1] - ay, len = dx * dx + dy * dy
    let far = eps, at = -1
    for (let i = a + 1; i < b; i++) {
      const px = (l[i][0] - ax) * kx, py = l[i][1] - ay
      const t = len ? Math.max(0, Math.min(1, (px * dx + py * dy) / len)) : 0
      const d = Math.hypot(px - t * dx, py - t * dy)
      if (d > far) { far = d; at = i }
    }
    if (at > 0) { keep.add(at); todo.push([a, at], [at, b]) }
  }
  return l.filter((_, i) => keep.has(i))
}

/** Обрезает кольцо по рамке [w, s, e, n] (Сазерленд — Ходжман). null, если внутри ничего нет */
export function clipRing(ring, [w, s, e, n]) {
  let c = ring.slice(0, -1)
  for (const [axis, lim, sign] of [[0, w, 1], [0, e, -1], [1, s, 1], [1, n, -1]]) {
    const src = c, inside = p => (p[axis] - lim) * sign >= 0
    c = []
    for (let i = 0; i < src.length; i++) {
      const a = src.at(i - 1), b = src[i]
      if (inside(a) !== inside(b)) {
        const t = (lim - a[axis]) / (b[axis] - a[axis])
        c.push(axis ? [rd(a[0] + (b[0] - a[0]) * t), lim] : [lim, rd(a[1] + (b[1] - a[1]) * t)])
      }
      if (inside(b)) c.push(b)
    }
  }
  return c.length > 2 ? [...c, c[0]] : null
}

/** Полигоны элемента Overpass (way или multipolygon). prep обрабатывает каждый отрезок до сборки */
export function polygons(el, prep = l => l) {
  const line = g => prep(g.filter(Boolean).map(p => [rd(p.lon), rd(p.lat)]))
  if (el.type !== 'relation') { const c = el.geometry ? line(el.geometry) : []; return isClosed(c) ? [[c]] : [] }
  const of = inner => stitch((el.members ?? []).filter(m => m.type === 'way' && m.geometry && (m.role === 'inner') === inner && /^(inner|outer|)$/.test(m.role)).map(m => line(m.geometry)))
  const out = of(false).map(r => [r])
  for (const h of of(true)) out.find(([o]) => inRing(...h[0], o) || inRing(...h[Math.floor(h.length / 2)], o))?.push(h)
  return out
}
