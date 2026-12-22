import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { clipRing, inPoly, polygons, simplify, stitch } from './geom.mjs'

const g = l => l.map(([lon, lat]) => ({ lon, lat }))
const way = (role, l) => ({ type: 'way', role, geometry: g(l) })

test('кольцо собирается из отрезков в любом порядке и направлении', () => {
  const r = stitch([[[0, 0], [4, 0]], [[0, 4], [0, 0]], [[0, 4], [4, 4], [4, 0]]])
  assert.equal(r.length, 1)
  assert.equal(r[0].length, 5)
})
test('незамкнутое отбрасывается', () => assert.deepEqual(stitch([[[0, 0], [4, 0]], [[4, 0], [4, 4]]]), []))
test('остров становится дыркой', () => {
  const [p, ...rest] = polygons({ type: 'relation', members: [
    way('outer', [[0, 0], [9, 0], [9, 9]]), way('outer', [[9, 9], [0, 9], [0, 0]]), way('inner', [[3, 3], [6, 3], [6, 6], [3, 3]])] })
  assert.equal(rest.length, 0)
  assert.equal(p.length, 2)
  assert.ok(inPoly(1, 2, p)); assert.ok(!inPoly(5, 4, p))
})
test('обрезка по рамке', () => {
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]
  const c = clipRing(sq, [5, 5, 20, 20])
  assert.ok(c.every(([x, y]) => x >= 5 && y >= 5)); assert.deepEqual(c[0], c.at(-1))
  assert.equal(clipRing(sq, [20, 20, 30, 30]), null)
})
test('упрощение не двигает концы', () => assert.deepEqual(simplify([[0, 0], [1, 1e-7], [2, 0], [2, 2]], 1e-4), [[0, 0], [2, 0], [2, 2]]))

test('у каждого района есть границы, а округа не повторяются', () => {
  const read = f => JSON.parse(readFileSync(new URL('../src/data/' + f, import.meta.url)))
  const names = read('districts.json').flatMap(d => {
    const a = read(`areas/${d.id}.json`)
    assert.ok(a.p.length && a.mo.length, d.n)
    return a.mo.map(m => m.n)
  })
  assert.equal(names.length, 111); assert.equal(new Set(names).size, 111)
})
