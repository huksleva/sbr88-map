export type Status = 0 | 1 | 2 | 3
export type Kind = 'Дом' | 'ЖК' | 'УК' | 'ПВЗ' | 'Спорт' | 'Другое'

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

export const KINDS: Kind[] = ['Дом', 'ЖК', 'УК', 'ПВЗ', 'Спорт', 'Другое']
