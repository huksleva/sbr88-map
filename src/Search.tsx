import { useEffect, useState } from 'react'
import { DISTRICTS } from './geo'
import { STATUSES, type Place, type Status } from './types'

export type CityPlace = Place & { district: string }
const MAX = 40

/** ЖК и УК всех районов. Загружаются при первом поиске: обычному просмотру карты они не нужны */
export function useCity(on: boolean): CityPlace[] | 'failed' | null {
  const [city, setCity] = useState<CityPlace[] | 'failed' | null>(null)
  const ready = Array.isArray(city)
  useEffect(() => {
    if (!on || ready) return
    let live = true
    setCity(null)
    Promise.all(DISTRICTS.map(async d => {
      const r = await fetch(`${import.meta.env.BASE_URL}data/${d.id}/places.json`)
      if (!r.ok) throw new Error('network ' + r.status)
      return ((await r.json()) as { places: Place[] }).places.map(p => ({ ...p, district: d.id }))
    })).then(l => { if (live) setCity(l.flat()) }, () => { if (live) setCity('failed') })
    return () => { live = false }
  }, [on, ready])
  return city
}

export const districtName = (id: string) => DISTRICTS.find(d => d.id === id)?.n ?? ''

interface Props {
  found: CityPlace[]
  city: CityPlace[] | 'failed' | null
  statusOf: (p: Place) => Status
  onPick: (p: CityPlace) => void
}
/** Подсказки под строкой поиска на карте */
export function SearchResults({ found, city, statusOf, onPick }: Props) {
  return (
    // Без preventDefault нажатие забрало бы фокус у строки, и список закрылся бы раньше, чем сработает кнопка
    <div className="card pop found" onMouseDown={e => e.preventDefault()}>
      <div className="pop-list">
        {found.slice(0, MAX).map(p => (
          <button key={p.id} type="button" onClick={() => onPick(p)}>
            <i style={{ background: STATUSES[statusOf(p)].color }} />
            <span><b>{p.name}</b><small>{p.kind} · {districtName(p.district)} район · {p.addr || p.area}</small></span>
          </button>
        ))}
        {found.length > MAX && <p className="tip">Показаны первые {MAX} из {found.length}. Уточните запрос</p>}
        {city === null && <p className="tip">Ищу в других районах…</p>}
        {city === 'failed' && <p className="tip">Другие районы не загрузились. Проверьте интернет и начните поиск заново</p>}
        {Array.isArray(city) && !found.length && <p className="tip">Ничего не найдено</p>}
      </div>
    </div>
  )
}
