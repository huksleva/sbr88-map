import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { addEmails } from './emails.mjs'

const emails = JSON.parse(readFileSync(new URL('emails.json', import.meta.url)))

test('почта дописывается по id, остальные объекты не меняются', () => {
  const places = [{ id: 'w1', name: 'А' }, { id: 'w2', name: 'Б', email: 'old@osm.ru' }, { id: 'w3', name: 'В', email: 'osm@osm.ru' }]
  assert.deepEqual(addEmails(places, { w1: ['a@b.ru', 'ООО «УК»'], w2: ['new@b.ru', ''] }), [
    { id: 'w1', name: 'А', email: 'a@b.ru', by: 'ООО «УК»' }, { id: 'w2', name: 'Б', email: 'new@b.ru' }, { id: 'w3', name: 'В', email: 'osm@osm.ru' }])
})

test('в списке почт нет опечаток в формате', () => {
  for (const [id, [email, by]] of Object.entries(emails)) {
    assert.match(id, /^[nwr]\d+$/)
    assert.match(email, /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/, `${id}: ${email}`)
    assert.equal(typeof by, 'string', id)
  }
})
