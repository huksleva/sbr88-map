import { useLayoutEffect, useRef, useState } from 'react'
import boxes from './boxes.json'
import type { District } from './geo'
import { STATUSES, type Place, type Status } from './types'

const X = (lon: number) => (lon + 180) / 360
const Y = (lat: number) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI)

interface Dot { x: number; y: number; n: number; done: number; work: number }
/** Группы точек по тем же правилам, что у карты (cluster в MapView): иначе при её запуске они бы перескочили */
function cluster(places: Place[], statusOf: (p: Place) => Status, zoom: number): Dot[] {
  let dots: Dot[] = places.map(p => { const s = statusOf(p); return { x: X(p.lon), y: Y(p.lat), n: 1, done: +(s === 3), work: +(s === 1 || s === 2) } })
  for (let z = 11; z >= Math.floor(zoom); z--) {
    const r = 30 / 512 / 2 ** z, used = new Set<Dot>(), next: Dot[] = []
    for (const d of dots) {
      if (used.has(d)) continue
      const near = dots.filter(o => !used.has(o) && Math.hypot(o.x - d.x, o.y - d.y) <= r)
      for (const o of near) used.add(o)
      const n = near.reduce((a, o) => a + o.n, 0), sum = (k: 'x' | 'y' | 'done' | 'work') => near.reduce((a, o) => a + o[k] * (k === 'x' || k === 'y' ? o.n : 1), 0)
      next.push(near.length > 1 ? { x: sum('x') / n, y: sum('y') / n, n, done: sum('done'), work: sum('work') } : d)
    }
    dots = next
  }
  return dots
}

interface Props { district: District; places: Place[]; statusOf: (p: Place) => Status; live: boolean }
/**
 * Первый экран, пока не запустилась настоящая карта: готовая картинка района (scripts/preview.mjs) и точки поверх.
 * Лежит точно там же, где потом окажется район на карте.
 */
export function Preview({ district, places, statusOf, live }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ w: number; h: number; top: number } | null>(null)
  useLayoutEffect(() => {
    const el = ref.current!, set = () => setSize({ w: el.clientWidth, h: el.clientHeight, top: (document.querySelector<HTMLElement>('.top')?.offsetHeight ?? 84) + 16 })
    const o = new ResizeObserver(set)
    o.observe(el); set()
    return () => o.disconnect()
  }, [])
  let body = null
  if (size) {
    const [w, s, e, n] = boxes[district.id as keyof typeof boxes], x0 = X(w), y0 = Y(n), dx = X(e) - x0, dy = Y(s) - y0
    const px = Math.min((size.w - 32) / dx, (size.h - size.top - 80) / dy) // отступы как у карты: 16 по бокам, 80 снизу
    const left = size.w / 2 - (dx * px) / 2, up = size.top + (size.h - size.top - 80) / 2 - (dy * px) / 2
    body = <>
      <img src={`${import.meta.env.BASE_URL}data/${district.id}/preview.svg`} alt="" draggable={false} fetchPriority="high" style={{ left, top: up, width: dx * px, height: dy * px }} />
      <svg width={size.w} height={size.h} aria-hidden="true">
        {cluster(places, statusOf, Math.log2(px / 512)).map(d => {
          const one = d.n === 1, color = d.done ? STATUSES[3].color : d.work ? STATUSES[1].color : '#AEB4BF'
          return <g key={`${d.x},${d.y}`} transform={`translate(${left + (d.x - x0) * px} ${up + (d.y - y0) * px})`}>
            <circle r={one ? 7 : d.n < 20 ? 15 : d.n < 100 ? 19 : 24} fill={one ? (d.done ? STATUSES[3].color : d.work ? STATUSES[1].color : STATUSES[0].color) : d.done ? '#E3F3E8' : d.work ? '#FFF4D1' : '#FFFFFF'} stroke={one ? '#FFFFFF' : color} />
            {!one && <text dy="4">{d.n}</text>}
          </g>
        })}
      </svg>
      <small>© участники OpenStreetMap</small>
      <button className="locate card" aria-label="Моё местоположение" tabIndex={live ? -1 : 0}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7" /><circle className="dot" cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></svg>
      </button>
    </>
  }
  return <div className={'preview' + (live ? ' live' : '')} ref={ref}>{body}</div>
}
