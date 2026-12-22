/** Runs every physics check and writes docs/validation.json, which the README and the Checks page quote. */
import { writeFileSync } from 'node:fs'
import { heapEnergy, freeRocking, housner, overturning, shakenBlock, sliding, tippingThreshold } from "../src/core/checks.ts"
import { sampler } from '../src/core/motion.ts'
import { initPhysics } from '../src/core/simulate.ts'
import { loadLib } from './node-lib.ts'
await initPhysics(); const lib = loadLib(), out: Record<string, unknown> = {}
const r = (v: number, d = 4) => Number(v.toFixed(d))
for (const step of [1 / 120, 1 / 240]) {
  const k = 'step' + Math.round(1 / step), S: [number, number][] = [[0.3, 0.6], [0.3, 1.2], [0.6, 2.1], [0.4, 2], [0.28, 2]]
  const thr = S.map(([b, h]) => { const t = tippingThreshold(b, h, step); return { b, h, engine: r(t.engine), theory: r(t.theory) } })
  const rock = [[0.4, 2], [0.6, 2.1], [0.28, 2]].map(([b, h]) => { const f = freeRocking(b, h, 0.5, step); return { b, h, firstImpact: r(f.firstImpact), theory: r(f.firstImpactTheory), swings: f.swings.slice(0, 5).map(v => r(v, 3)), swingsTheory: f.swingsTheory.slice(0, 5).map(v => r(v, 3)) } })
  const sl = [[0.2, 1], [0.4, 1.5]].map(([m, v]) => { const s = sliding(m, v, step); return { mu: m, v, engine: r(s.engine), theory: r(s.theory) } })
  const frames = [...lib.records.values()].filter((_, i) => i % 3 === 0).map(q => {
    const s = sampler(lib, { record: q.id, yaw: 0, scale: 0.35 / q.pga }), acc = (t: number) => { const a = s.acc(t); return { x: a.x, y: a.y } }
    const A = shakenBlock({ b: 0.6, h: 2.1, step }, acc, s.duration), B = shakenBlock({ b: 0.6, h: 2.1, step, moving: true }, acc, s.duration), H = housner(0.6, 2.1, acc, s.duration)
    const pk = (t: number[]) => r(Math.max(...t.map(Math.abs)) * 57.3, 2)
    return { record: q.id, pushedFrame: pk(A.trace), movingFloor: pk(B.trace), housner: r(H.peak * 57.3, 2) }
  })
  const heap = heapEnergy(14, step)
  out[k] = { thr, rock, sl, frames, heap: { risePercent: r(heap.rise * 100, 3), stillMovingPercent: r(heap.moving * 100, 4) } }
}
const t0 = Date.now(), sizes: [number, number][] = [[0.28, 1.8], [0.4, 1.8], [0.58, 2.2]]
for (const step of [1 / 120, 1 / 240]) out['overturning' + Math.round(1 / step)] = overturning(lib, sizes, [0.2, 0.3, 0.4, 0.6, 0.8, 1.0], step)
writeFileSync(new URL('../docs/validation.json', import.meta.url), JSON.stringify(out, null, 1)); console.log(JSON.stringify(out).replaceAll('],"', '],\n"').replaceAll('},{', '},\n{')); console.log((Date.now() - t0) / 1000, 's')
