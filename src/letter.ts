// Текст письма и его упаковка. Без браузера и React, чтобы проверять в scripts/letter.test.mjs
import type { Mark, Place } from './types'

export interface Letter { to: string; subject: string; body: string }

const EMAIL = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/i
/** Первая почта в строке: в «Контакте» она может стоять рядом с телефоном и именем */
export const emailIn = (s = '') => s.match(EMAIL)?.[0] ?? ''
/** Контакт, в котором адрес точно есть */
export const withEmail = (contact = '', email: string) => (contact.toLowerCase().includes(email.toLowerCase()) ? contact : [contact.trim(), email].filter(Boolean).join(', '))

/** О каком месте речь: адрес «рядом с …» приблизительный, в письмо его не ставим */
function where(p: Place) {
  const addr = p.addr.startsWith('рядом') ? '' : p.addr
  if (p.kind === 'УК') return ' в парадных домов, которыми вы управляете'
  const place = (name: string) => ': ' + [name, addr].filter(Boolean).join(', ')
  if (p.kind === 'ЖК' && NO_HALLS.test(p.name)) return place(p.name)
  // Название с кавычками внутри уже полное: «Клубный дом «Тепло»»
  const bare = p.kind === 'ЖК' && !/[«"]/.test(p.name) && !/(^|[^а-яё])(ЖК|жилой|квартал|комплекс)(?![а-яё])/i.test(p.name)
  return ' в парадных' + place(bare ? `ЖК «${p.name}»` : p.name)
}
/** Посёлки, садоводства и пансионаты: парадных там нет */
const NO_HALLS = /(^|[^а-яё])(КП|СНТ|ТСН|пос[её]лок|коттеджн|садоводств|загородн|дачи|деревня|ферма|приют|престарелых)/i

/** Почта местной администрации стоит там, где своей организации нет. Домами администрация не управляет, просьба к ней другая */
const isTown = (p: Place, to: string) => !!p.by?.startsWith('Местная администрация') && to === emailIn(p.email)
const request = (p: Place, to: string) => (isTown(p, to)
  ? `Просим разрешить разместить плакат А4 о наборе детей и взрослых на информационных стендах в вашем округе${p.kind === 'УК' ? '' : `, ближайших к месту: ${p.name}`}.

Подскажите, пожалуйста, возможно ли это и на каких условиях. Если стендами там распоряжается другая организация, напишите, к кому обратиться. Макет пришлю в ответ.`
  : `Просим разрешить разместить плакат А4 о наборе детей и взрослых на информационных стендах${where(p)}.

Подскажите, пожалуйста, возможно ли это и на каких условиях. Макет пришлю в ответ.`)

export const letterFor = (p: Place, contact: string | undefined, me: string, to = emailIn(contact) || emailIn(p.email)): Letter => ({
  to,
  subject: 'Размещение плаката детской секции плавания',
  body: `Здравствуйте!

Я представляю секцию плавания и триатлона SBR 88, мы занимаемся в бассейне на Яхтенной улице в Приморском районе. ${request(p, to)}

С уважением${me ? `, ${me}` : ''}
8 911 126-06-69, 8 904 336-77-17`,
})

/** Другие объекты с той же почтой, по которым уже есть статус: одна УК ведёт десятки домов, и второе такое же письмо ей ни к чему */
export function writtenBefore(to: string, id: string, places: Place[], marks: Record<string, Mark>): { place: Place; mark: Mark }[] {
  const key = to.trim().toLowerCase()
  if (!key) return []
  return places.flatMap(place => {
    const mark = marks[place.id]
    if (place.id === id || !mark?.s) return []
    return (emailIn(mark.contact) || emailIn(place.email)).toLowerCase() === key ? [{ place, mark }] : []
  }).sort((a, b) => b.mark.at - a.mark.at)
}

function base64(s: string) {
  let bin = ''
  for (const b of new TextEncoder().encode(s)) bin += String.fromCharCode(b)
  return btoa(bin)
}
const line = (s: string) => s.replace(/[\r\n]+/g, ' ').trim() // перенос в заголовке добавил бы в письмо чужой заголовок
/** Тема кириллицей (RFC 2047): кусками, потому что одно слово не длиннее 75 знаков, и не разрезая букву */
function encoded(s: string) {
  const parts: string[] = []
  let part = ''
  for (const ch of line(s)) {
    if (new TextEncoder().encode(part + ch).length > 45) { parts.push(part); part = '' }
    part += ch
  }
  return [...parts, part].map(p => `=?UTF-8?B?${base64(p)}?=`).join('\r\n ')
}

/** Письмо в виде, который принимает Gmail API: RFC 2822 в base64url. Отправителя Gmail ставит сам */
export function rawMessage(l: Letter, replyTo: string) {
  const text = base64(l.body.replace(/\r?\n/g, '\r\n')).replace(/.{76}/g, '$&\r\n')
  const mime = [`To: ${line(l.to)}`, `Reply-To: ${line(replyTo)}`, `Subject: ${encoded(l.subject)}`, 'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', text].join('\r\n')
  return base64(mime).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

/** Ссылка, которая открывает письмо в почтовой программе. Длинную Windows не откроет: тогда без текста */
export function mailto(l: Letter) {
  const short = `mailto:${encodeURIComponent(l.to)}?subject=${encodeURIComponent(l.subject)}`
  const full = `${short}&body=${encodeURIComponent(l.body.replace(/\r?\n/g, '\r\n'))}`
  return full.length > 1900 ? short : full
}
