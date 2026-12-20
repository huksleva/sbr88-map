import type { Kind, Place } from './types'
import { BOUNDS, areaOf } from './geo'

const SERVERS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
]

const [[s, w], [n, e]] = BOUNDS
const QUERY = `[out:json][timeout:90][bbox:${s},${w},${n},${e}];
(
  way["landuse"="residential"]["name"];
  relation["landuse"="residential"]["name"];
  nwr["office"]["name"~"УК|ЖКС|Жилкомсервис|управля|ТСЖ",i];
  nwr["shop"="outpost"];
  nwr["amenity"="parcel_locker"]["brand"~"Ozon|Wildberries|Яндекс",i];
  nwr["shop"="sports"];
);
out center tags;`

interface El { type: string; id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> }

function kindOf(t: Record<string, string>): Kind {
  if (t.landuse === 'residential') return 'ЖК'
  if (t.office) return 'УК'
  if (t.shop === 'sports') return 'Спорт'
  return 'ПВЗ'
}

/** Загружает ЖК, УК, пункты выдачи и спортмагазины района из OpenStreetMap */
export async function loadOsm(onTry?: (url: string) => void): Promise<Place[]> {
  let last: unknown
  for (const url of SERVERS) {
    try {
      onTry?.(url)
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(QUERY),
      })
      if (!r.ok) throw new Error(`${url}: ${r.status}`)
      const j: { elements: El[] } = await r.json()
      const out: Place[] = []
      for (const el of j.elements) {
        const p = el.center ?? (el.lat != null ? { lat: el.lat, lon: el.lon! } : null)
        if (!p) continue
        const area = areaOf(p.lat, p.lon)
        if (!area) continue
        const t = el.tags ?? {}
        const kind = kindOf(t)
        const name = t.name || t.brand || t.operator || (kind === 'ПВЗ' ? 'Пункт выдачи' : 'Без названия')
        out.push({
          id: el.type[0] + el.id, name, kind, lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6), area,
          addr: [t['addr:street'], t['addr:housenumber']].filter(Boolean).join(', '),
        })
      }
      return out
    } catch (err) { last = err }
  }
  throw last
}
