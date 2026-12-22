import { DISTRICTS, HOME } from './geo'
import type { State } from './backend'
import type { Mark, Place } from './types'

/** Дом без статуса и записей ничем не отличается от остальных домов: его не показываем и не считаем */
export const isBlankHouse = (p: Place, m?: Mark) => p.kind === 'Дом' && !m?.s && !m?.note && !m?.contact

/** Сколько объектов в каждом статусе по районам. index: id объектов OSM по районам (data/index.json) */
export function countByDistrict(index: Record<string, string[]>, st: State): Record<string, number[]> {
  const out: Record<string, number[]> = {}
  for (const d of DISTRICTS) {
    const c = out[d.id] = [0, 0, 0, 0]
    for (const id of index[d.id] ?? []) c[st.marks[id]?.s ?? 0]++
  }
  for (const p of st.custom) {
    const c = out[p.district ?? HOME]
    if (c && !isBlankHouse(p, st.marks[p.id])) c[st.marks[p.id]?.s ?? 0]++
  }
  return out
}
export const sum = (c: number[]) => c.reduce((a, b) => a + b, 0)

const WAIT = 7 * 864e5
/** Написали больше недели назад, и с тех пор ничего не менялось */
export const isOverdue = (m?: Mark) => m?.s === 1 && Date.now() - m.at > WAIT
export const daysSince = (at: number) => Math.floor((Date.now() - at) / 864e5)
