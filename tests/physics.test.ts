import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { buildBodies } from '../src/core/bodies.ts'
import { freeRocking, heapEnergy, sliding, tippingThreshold } from '../src/core/checks.ts'
import { candidates, rankFixes, summarise, type RunMany } from '../src/core/ensemble.ts'
import { levelOf, makeShakes } from '../src/core/motion.ts'
import { exampleRoom, type Room } from '../src/core/room.ts'
import { decodeRoom, encodeRoom } from '../src/core/share.ts'
import { harmful, initPhysics, runShake, startPose, wayOutNow } from '../src/core/simulate.ts'
import { loadLib } from '../scripts/node-lib.ts'
const lib = loadLib(), room = decodeRoom(encodeRoom(exampleRoom('bedroom')))!, near = (a: number, b: number, e: number) => assert.ok(Math.abs(a / b - 1) <= e, `${a} vs ${b}`)
before(() => initPhysics())

test('a block tips at b/h, within 1 %', () => { for (const [b, h] of [[0.3, 0.6], [0.6, 2.1], [0.28, 2]]) { const t = tippingThreshold(b, h); near(t.engine, t.theory, 0.01) } })
test('a box slides v\u00b2/2\u03bcg, within 1 %', () => { const s = sliding(0.4, 1.5); near(s.engine, s.theory, 0.01) })
test('free rocking: first impact within 3 % of theory, every swing smaller than the last', () => { const f = freeRocking(0.6, 2.1); near(f.firstImpact, f.firstImpactTheory, 0.03); f.swings.slice(1).forEach((s, k) => assert.ok(s < f.swings[k])) })
test('a heap of boxes never gains energy beyond 0.1 % and comes to rest', () => { const e = heapEnergy(); assert.ok(e.rise < 1e-3, String(e.rise)); assert.ok(e.moving < 1e-4, String(e.moving)) })
test('in a faint shake (0.07 g) nothing falls and nothing creeps', () => {
  const q0 = makeShakes(lib, levelOf('mmi8'), 1, 1)[0], s = { ...q0, scale: q0.scale * 0.07 / q0.pga, pga: 0.07 }; for (const n of ['bedroom', 'kids', 'studio'] as const) {
    const r = exampleRoom(n), q = runShake(r, lib, s, { record: 60 }); assert.equal(q.landed.length + q.hits.length + q.toppled.length, 0); assert.equal(q.blocked, !wayOutNow(r).open)
    buildBodies(r).forEach((b, k) => { const p = startPose(b), o = ((q.traj!.frames - 1) * q.traj!.bodies + k) * 7; assert.ok(Math.hypot(q.traj!.data[o] - p.x, q.traj!.data[o + 1] - p.y, q.traj!.data[o + 2] - p.z) < 0.02, `${n} ${b.item} ${b.furniture}`) })
  }
})
test('the same shake gives the same result, with or without recording the motion', () => {
  const s = makeShakes(lib, levelOf('mmi9'), 1, 3)[2], a = runShake(room, lib, s), b = runShake(room, lib, s, { record: 6 }); assert.deepEqual([a.toppled, a.fell, a.hits, a.blocked, [...a.swept]], [b.toppled, b.fell, b.hits, b.blocked, [...b.swept]])
})
test('nothing leaves the room or sinks through the floor in a violent shake', () => {
  for (const s of makeShakes(lib, levelOf('mmi9'), 1.8, 3)) { const t = runShake(room, lib, s, { record: 6 }).traj!; for (let i = 0; i < t.data.length; i += 7) { const [x, y, z] = t.data.slice(i, i + 3); assert.ok(x > -0.1 && x < room.w + 0.1 && z > -0.1 && z < room.d + 0.1 && y > -0.03, `${x} ${y} ${z}`) } }
})
test('a bracketed bookcase stands where a loose one tips', () => {
  const tied: Room = { ...room, items: room.items.map(i => (i.kind === 'bookcase' ? { ...i, anchored: true } : i)) }, id = room.items.find(i => i.kind === 'bookcase')!.id, list = makeShakes(lib, levelOf('mmi8'), 1.8, 12), n = (r: Room) => list.filter(s => runShake(r, lib, s).toppled.includes(id)).length
  const loose = n(room), held = n(tied); assert.ok(loose >= 3, `loose ${loose}`); assert.ok(held < loose / 2, `held ${held}`)
})
test('ranking reports only full tests and sorts them by shakes saved', async () => {
  const small: Room = { ...room, items: room.items.filter(i => ['bed', 'bookcase'].includes(i.kind)) }, run: RunMany = async (r, sh) => sh.map(s => runShake(r, lib, s)), base = await run(small, makeShakes(lib, levelOf('mmi8'), 1.8, 16))
  const S = summarise(small, base, buildBodies(small).map(b => b.item)), list = candidates(small, S), F = await rankFixes(small, base, list, run, () => {})
  assert.equal(S.harm.k, base.filter(harmful).length); assert.equal(F.ranked.length + F.idle.length + F.minor.length, list.length)
  for (const r of F.ranked) { assert.equal(r.harm.n, 16); assert.equal(Math.round(r.gain * 16), S.harm.k - r.harm.k) } F.ranked.slice(1).forEach((r, k) => assert.ok(F.ranked[k].gain >= r.gain))
})
