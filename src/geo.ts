import mo from './data/mo.json'

/** Муниципальные округа Приморского района: название и кольца [lon, lat] */
export const AREAS = mo as { n: string; r: [number, number][][] }[]

function inRing(lon: number, lat: number, r: [number, number][]) {
  let c = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [a, b] = r[i], [e, f] = r[j]
    if (b > lat !== f > lat && lon < ((e - a) * (lat - b)) / (f - b) + a) c = !c
  }
  return c
}

/** Название округа, в который попадает точка, или null вне района */
export function areaOf(lat: number, lon: number): string | null {
  for (const m of AREAS) for (const r of m.r) if (inRing(lon, lat, r)) return m.n
  return null
}

/** Границы района [[south, west], [north, east]] */
export const BOUNDS: [[number, number], [number, number]] = (() => {
  let s = 90, w = 180, n = -90, e = -180
  for (const m of AREAS) for (const r of m.r) for (const [x, y] of r) {
    s = Math.min(s, y); n = Math.max(n, y); w = Math.min(w, x); e = Math.max(e, x)
  }
  return [[s, w], [n, e]]
})()
