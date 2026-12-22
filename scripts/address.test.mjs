import test from 'node:test'
import assert from 'node:assert/strict'
import { addressIndex, contactsOf, isUk, short } from './address.mjs'

// Квадратный дом ~55×55 м с центром в точке
const box = (lon, lat, tags) => {
  const x = 0.0005, y = 0.00025
  return { type: 'way', tags, geometry: [[-x, -y], [x, -y], [x, y], [-x, y], [-x, -y]].map(([a, b]) => ({ lon: lon + a, lat: lat + b })) }
}
const A = { 'addr:street': 'Яхтенная улица', 'addr:housenumber': '24 к1' }
const B = { 'addr:street': 'улица Савушкина', 'addr:housenumber': '141' }

test('точка внутри дома получает его адрес', () => {
  assert.equal(addressIndex([box(30.2, 60, A), box(30.202, 60, B)])(30.2001, 60), 'Яхтенная ул., 24 к1')
})
test('точка снаружи получает ближайший дом с пометкой', () => {
  assert.equal(addressIndex([box(30.2, 60, A), box(30.202, 60, B)])(30.2007, 60), 'рядом с Яхтенная ул., 24 к1')
})
test('дальше 80 м адреса нет', () => {
  assert.equal(addressIndex([box(30.2, 60, A)])(30.21, 60), '')
})
test('расстояние считается до стены, а не до угла', () => {
  // середина длинной стены: до углов больше 80 м, до стены около 11 м
  const long = { type: 'way', tags: A, geometry: [[30.19, 60], [30.21, 60], [30.21, 60.0002], [30.19, 60.0002], [30.19, 60]].map(([lon, lat]) => ({ lon, lat })) }
  assert.equal(addressIndex([long])(30.2, 60.0003), 'рядом с Яхтенная ул., 24 к1')
})
test('внутри дома без адреса подходит адрес рядом, здания без адреса не мешают', () => {
  assert.equal(addressIndex([box(30.2, 60, { building: 'yes' }), { type: 'node', lon: 30.2002, lat: 60, tags: B }])(30.2, 60), 'рядом с ул. Савушкина, 141')
})
test('здание-отношение с внутренним двором', () => {
  const rel = { type: 'relation', tags: A, members: [{ role: 'outer', geometry: box(30.2, 60).geometry }, { role: 'inner', geometry: box(30.2, 60).geometry }] }
  assert.equal(addressIndex([rel])(30.2001, 60), 'Яхтенная ул., 24 к1')
})
test('сокращение названий', () => assert.equal(short('Богатырский проспект'), 'Богатырский пр.'))
test('УК узнаётся по целому слову', () => {
  for (const n of ['УК Мир, участок 1', 'ТСж Дом с каминами', 'ЖилКомСервис 2', 'Центральная Управляющая Компания', 'Домоуправление ООО "ЖКС №3"']) assert.ok(isUk(n), n)
  for (const n of ['Северное проектно-конструкторское бюро', 'ООО "Наука"', 'Деньги в руки', 'ГУП ВУКП', 'Управление заказчика']) assert.ok(!isUk(n), n)
})
test('телефон, сайт и почта', () => {
  assert.deepEqual(contactsOf({ 'contact:email': 'нет; uk@mail.ru, b@c.ru' }), { email: 'uk@mail.ru' })
  assert.deepEqual(contactsOf({ phone: '+7 812 1;+7 812 2', website: 'uk.ru/a' }), { tel: '+7 812 1; +7 812 2', web: 'https://uk.ru/a' })
  assert.deepEqual(contactsOf({ 'contact:website': 'http://uk.ru' }), { web: 'http://uk.ru' })
  assert.deepEqual(contactsOf({ website: 'javascript:alert(1)' }), {})
})
