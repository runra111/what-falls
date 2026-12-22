import assert from 'node:assert/strict'
import { test } from 'node:test'
import { distPoly, footprint, obbHit, axes, wayOut, type Pose } from '../src/core/geometry.ts'
import { floorFactor, levelOf, makeShakes, mmiToPga, pgaToMmi, sampler } from '../src/core/motion.ts'
import { canAnchor, clashes, exampleRoom, fitRoom, KIND_LIST, newItem, rectOf, settle, type RoomName } from '../src/core/room.ts'
import { decodeRoom, encodeRoom } from '../src/core/share.ts'
import { pairedInterval, wilson } from '../src/core/stats.ts'
import { bookDrop, fromField, length, toField } from '../src/units.ts'
import { loadLib } from '../scripts/node-lib.ts'
const lib = loadLib(), near = (a: number, b: number, e: number, m = '') => assert.ok(Math.abs(a - b) <= e, `${m} ${a} vs ${b}`)
const names: RoomName[] = ['bedroom', 'kids', 'studio', 'empty']

test('Wilson interval matches a published example', () => { const [lo, hi] = wilson(81, 263); near(lo, 0.2553, 1e-3); near(hi, 0.3662, 1e-3); assert.deepEqual(wilson(0, 0), [0, 1]) })
test('paired interval is exact when every pair agrees and covers zero when they cancel', () => {
  assert.deepEqual(pairedInterval([1, 1, 1], ['a', 'b', 'c']), [1, 1]); const [lo, hi] = pairedInterval([1, -1, 1, -1], ['a', 'b', 'c', 'd']); assert.ok(lo < 0 && hi > 0)
})
test('intensity and acceleration convert both ways', () => { for (const m of [6, 7, 8, 9]) near(pgaToMmi(mmiToPga(m)), m, 0.01); near(mmiToPga(8), 0.401, 0.002); near(floorFactor(1, 5), 1, 1e-9); near(floorFactor(3, 5), 1.8, 1e-9) })
test('shakes: same number, same shake; peaks stay in the chosen band; all recordings are used', () => {
  const a = makeShakes(lib, levelOf('mmi8'), 1, 48), b = makeShakes(lib, levelOf('mmi8'), 1, 20); assert.deepEqual(a.slice(0, 20), b); assert.equal(new Set(a.map(s => s.record)).size, 12)
  for (const s of a) assert.ok(s.pga >= mmiToPga(7.5) * 0.999 && s.pga <= mmiToPga(8.5) * 1.001, String(s.pga))
  assert.deepEqual(makeShakes(lib, levelOf('mmi8'), 1, 1, 48)[0].i, 48)
})
test('a named earthquake is used at its recorded strength', () => { for (const s of makeShakes(lib, levelOf('christchurch'), 1, 12)) { assert.equal(lib.records.get(s.record)!.event, 'christchurch'); near(s.scale, 1, 1e-9) } })
test('recordings: the sampled peak (geometric mean of both horizontal directions) equals the listed one', () => {
  for (const r of lib.records.values()) { const s = sampler(lib, { record: r.id, yaw: 0, scale: 1 }); let x = 0, z = 0; for (let k = 0; k < r.n; k++) { const a = s.acc(k / lib.fs); x = Math.max(x, Math.abs(a.x)); z = Math.max(z, Math.abs(a.z)) } near(Math.sqrt(x * z) / r.pga, 1, 0.01, r.id) }
})
test('example rooms are valid: nothing overlaps or pokes through a wall', () => {
  for (const n of names) { const r = exampleRoom(n); for (const i of r.items) { assert.deepEqual(clashes(r, i).map(o => o.id), [], n + ' ' + i.id); const q = rectOf(i); assert.ok(q.x0 > -1e-6 && q.z0 > -1e-6 && q.x1 < r.w + 1e-6 && q.z1 < r.d + 1e-6, n + ' ' + i.id) } }
})
test('furniture stays inside when the room shrinks or a piece is dragged out', () => {
  const r = fitRoom({ ...exampleRoom('bedroom'), w: 2.4, d: 3 }); for (const i of r.items) { const q = rectOf(i); assert.ok(q.x0 > -1e-6 && q.x1 < 2.4 + 1e-6 && q.z1 < 3 + 1e-6) }
  const s = settle(r, { ...r.items[0], x: 50, z: -9 }), q = rectOf(s); assert.ok(q.x1 <= 2.4 + 1e-6 && q.z0 >= -1e-6)
})
test('every kind can be added to an empty room, and a bookcase against a wall can be bracketed', () => { for (const k of KIND_LIST) { const r = exampleRoom('empty'), n = newItem(r, k); assert.deepEqual(clashes({ ...r, items: [n] }, n), []); if (k === 'bookcase') assert.ok(canAnchor(r, n)) } })
test('a room survives the trip through a link, and junk is refused', () => {
  for (const n of names) { const code = encodeRoom(exampleRoom(n)), back = decodeRoom(code)!; assert.equal(encodeRoom(back), code); assert.equal(back.items.length, exampleRoom(n).items.length); assert.match(code, /^[\w.~-]*$/) }
  for (const bad of ['', 'x', '1.2.3', '<script>', '9'.repeat(4000), encodeRoom(exampleRoom()).slice(0, 9)]) { const r = decodeRoom(bad); if (r) for (const i of r.items) assert.ok(Number.isFinite(i.x + i.z + i.h)) }
})
test('geometry: footprints, distances and overlapping boxes', () => {
  const p: Pose = { x: 1, y: 0.5, z: 1, qx: 0, qy: 0, qz: 0, qw: 1 }, f = footprint(p, [0.5, 0.5, 0.25]); near(f.y0, 0, 1e-9); near(distPoly(2, 1, f.poly), 0.5, 1e-9); assert.equal(distPoly(1.1, 1.1, f.poly), 0)
  const A = axes(p); assert.ok(obbHit([0, 0, 0], [1, 1, 1], A, [1.9, 0, 0], [1, 1, 1], A)); assert.ok(!obbHit([0, 0, 0], [1, 1, 1], A, [2.1, 0, 0], [1, 1, 1], A))
})
test('way out: open in an empty room, shut when something lies across the whole room', () => {
  const r = exampleRoom('empty'), s = { poly: [[0.5, 0.5], [1, 0.5], [1, 1], [0.5, 1]] as [number, number][], y0: 0, y1: 0.4 }; assert.ok(wayOut(r, [], [s]).open)
  const z = r.d / 2, bar = { item: 'x', body: 0, fp: { poly: [[0, z - 0.2], [r.w, z - 0.2], [r.w, z + 0.2], [0, z + 0.2]] as [number, number][], y0: 0, y1: 0.4 } }, o = wayOut(r, [bar], [s]); assert.ok(!o.open); assert.deepEqual(o.blockers, ['x'])
})
test('units', () => { assert.equal(length(2.032, 'imperial'), '6\u2032 8\u2033'); assert.equal(length(3.4, 'metric'), '3.4 m'); near(fromField(toField(0.8, 'imperial'), 'imperial'), 0.8, 0.007); assert.equal(bookDrop(20, 'metric'), '1.0 m') })
