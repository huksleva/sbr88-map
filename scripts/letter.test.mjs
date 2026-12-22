import test from 'node:test'
import assert from 'node:assert/strict'
import { emailIn, letterFor, mailto, rawMessage, withEmail, writtenBefore } from '../src/letter.ts'

const P = { id: 'w1', name: 'Юнтолово', kind: 'ЖК', lat: 60, lon: 30, addr: 'Яхтенная ул., 24', area: '' }
const parse = raw => {
  const [head, body] = Buffer.from(raw, 'base64url').toString().split('\r\n\r\n')
  const headers = Object.fromEntries(head.replace(/\r\n /g, ' ').split('\r\n').map(h => h.split(/: (.*)/s)))
  return { head, headers, body, text: Buffer.from(body, 'base64').toString() }
}

test('почта находится среди телефона и имени', () => {
  assert.equal(emailIn('Иван, +7 812 1, uk-1@mail.uk.ru; b@c.ru'), 'uk-1@mail.uk.ru')
  assert.equal(emailIn('Иван, @chat_uk'), '')
  assert.equal(emailIn(undefined), '')
})
test('адрес добавляется в контакт один раз и ничего не стирает', () => {
  assert.equal(withEmail('Иван', 'a@b.ru'), 'Иван, a@b.ru')
  assert.equal(withEmail('Иван, A@b.ru', 'a@b.ru'), 'Иван, A@b.ru')
  assert.equal(withEmail(undefined, 'a@b.ru'), 'a@b.ru')
})
test('письмо называет место, почта из контакта важнее почты из OSM', () => {
  const l = letterFor({ ...P, email: 'osm@b.ru' }, 'Иван a@b.ru', 'Леонид')
  assert.equal(l.to, 'a@b.ru')
  assert.match(l.body, /в парадных: ЖК «Юнтолово», Яхтенная ул\., 24\./)
  assert.match(l.body, /С уважением, Леонид\n/)
  assert.equal(letterFor({ ...P, email: 'osm@b.ru' }, '', '').to, 'osm@b.ru')
  assert.match(letterFor({ ...P, name: 'ЖК «Мир»', addr: 'рядом с Яхтенная ул., 24' }, '', '').body, /в парадных: ЖК «Мир»\./)
  assert.match(letterFor({ ...P, kind: 'УК' }, '', '').body, /которыми вы управляете\./)
})
test('посёлок не называют ЖК и не пишут про парадные', () => {
  for (const name of ['СНТ «Энергия»', 'Коттеджный посёлок «Терра»', 'КП "Гамболово"', 'садоводство «Цветмет»', 'Колпинская ферма']) {
    const { body } = letterFor({ ...P, name, addr: '' }, '', '')
    assert.ok(body.includes(`информационных стендах: ${name}.`), body)
    assert.ok(!/ЖК|парадн/.test(body), body)
  }
  assert.match(letterFor({ ...P, name: 'Клубный дом «Тепло»', addr: '' }, '', '').body, /в парадных: Клубный дом «Тепло»\./)
})
test('у администрации не просят про дома, которыми она не управляет', () => {
  const p = { ...P, name: 'Скороход', email: 'ma@b.ru', by: 'Местная администрация, Петергоф' }
  assert.match(letterFor(p, '', '').body, /в вашем округе, ближайших к месту: Скороход\.[^]*к кому обратиться/)
  assert.match(letterFor({ ...p, kind: 'УК' }, '', '').body, /в вашем округе\./)
  assert.match(letterFor(p, 'своя@нет, uk@b.ru', '').body, /в парадных: ЖК «Скороход»/) // нашли почту самой УК
})
test('повторное письмо: та же почта у другого объекта со статусом', () => {
  const at = (id, x = {}) => ({ ...P, id, ...x })
  const places = [at('a', { email: 'UK@b.ru' }), at('b', { email: 'uk@b.ru' }), at('c', { email: 'uk@b.ru' }), at('d', { email: 'uk@b.ru' }), at('e')]
  const marks = { a: { s: 1, at: 5 }, b: { s: 0, at: 9 }, c: { s: 2, at: 7 }, d: { s: 1, at: 8, contact: 'other@b.ru' }, e: { s: 1, at: 9, contact: 'Иван uk@b.ru' } }
  assert.deepEqual(writtenBefore(' uk@b.ru', 'x', places, marks).map(x => x.place.id), ['e', 'c', 'a'])
  assert.deepEqual(writtenBefore('uk@b.ru', 'a', places, marks).map(x => x.place.id), ['e', 'c'])
  assert.deepEqual(writtenBefore('', 'x', places, marks), [])
})
test('кириллица, перенос строк и адрес ответа доходят целыми', () => {
  const subject = 'Размещение плаката детской секции плавания 🏊 в парадных вашего дома', body = 'Здравствуйте!\n\nЁлка '.repeat(20)
  const raw = rawMessage({ to: 'a@b.ru', subject, body }, 'me@gmail.com')
  assert.match(raw, /^[\w-]+$/)
  const m = parse(raw)
  assert.equal(m.headers.To, 'a@b.ru'); assert.equal(m.headers['Reply-To'], 'me@gmail.com')
  assert.equal(m.text, body.replaceAll('\n', '\r\n'))
  assert.equal(m.headers.Subject.split(' ').map(w => Buffer.from(w.match(/^=\?UTF-8\?B\?(.*)\?=$/)[1], 'base64').toString()).join(''), subject)
  for (const s of m.head.split('\r\n')) assert.ok(s.length <= 85, s)
  for (const s of m.body.split('\r\n')) assert.ok(s.length <= 76)
})
test('перенос строки в поле не добавляет заголовок', () => {
  const m = parse(rawMessage({ to: 'a@b.ru\r\nBcc: x@y.ru', subject: 'a\nBcc: x@y.ru', body: 'x' }, 'me@gmail.com'))
  assert.ok(!('Bcc' in m.headers))
})
test('ссылка для почтовой программы не длиннее, чем открывает Windows', () => {
  assert.match(mailto({ to: 'a@b.ru', subject: 'x', body: 'y' }), /^mailto:a%40b\.ru\?subject=x&body=y$/)
  assert.ok(mailto(letterFor(P, 'a@b.ru', 'Леонид')).length <= 1900)
})
