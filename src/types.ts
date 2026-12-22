export type Status = 0 | 1 | 2 | 3
/** ЖК и УК берутся из OpenStreetMap, «Точка» только своя */
export type Kind = 'ЖК' | 'УК' | 'Точка'

/** Объект на карте: из OpenStreetMap или добавленный вручную */
export interface Place {
  id: string
  name: string
  kind: Kind
  lat: number
  lon: number
  addr: string
  area: string // муниципальный округ
  custom?: boolean
  district?: string // только у своих точек: район, на карте которого точку поставили
}

/** Отметка пользователя по объекту */
export interface Mark {
  s: Status
  note?: string
  contact?: string
  at: number
}

export const STATUSES: { name: string; color: string }[] = [
  { name: 'Не были', color: '#9aa3ad' },
  { name: 'Написали', color: '#f5b700' },
  { name: 'Отказ', color: '#e5322d' },
  { name: 'Расклеено', color: '#1f9d55' },
]

export const KINDS: Kind[] = ['ЖК', 'УК', 'Точка']
export const KIND_NAMES: Record<Kind, string> = { ЖК: 'ЖК', УК: 'УК', Точка: 'Свои точки' }
