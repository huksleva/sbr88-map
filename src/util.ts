export const errText = (e: unknown) => {
  const m = String((e as Error)?.message ?? e)
  if (/fetch|network|abort|timeout|timed out/i.test(m)) return 'нет связи, попробуйте ещё раз'
  if ((e as { code?: string })?.code === '42501' && !/[а-я]/i.test(m)) return 'нет прав на это действие'
  if (/signups? (is |are )?(not allowed|disabled)/i.test(m)) return 'регистрация новых пользователей сейчас закрыта'
  if (/not authorized/i.test(m)) return 'на эту почту ссылка не отправляется, войдите через Google'
  return m
}
export const fmt = (t: number) => new Date(t).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Расстояние в метрах, для пары километров по городу точности хватает */
export const meters = ([a, b]: [number, number], [c, d]: [number, number]) => Math.hypot((c - a) * 111_320, (d - b) * 111_320 * Math.cos((a * Math.PI) / 180))
export const fmtMeters = (m: number) => (m < 950 ? `${Math.max(10, Math.round(m / 10) * 10)} м` : `${(m / 1000).toLocaleString('ru-RU', { maximumFractionDigits: m < 9950 ? 1 : 0 })} км`)

const plain = (s: string) => s.toLowerCase().replaceAll('ё', 'е')
/** Поиск: каждое слово запроса есть где-то в тексте, порядок слов и «ё» не важны */
export function matches(q: string, ...texts: (string | undefined)[]) {
  const text = plain(texts.join(' '))
  return plain(q).split(/\s+/).every(w => text.includes(w))
}
