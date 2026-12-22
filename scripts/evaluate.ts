/** The whole tool on one example room: node scripts/evaluate.ts bedroom mmi8 -> docs/evaluation/bedroom-mmi8.json */
import { mkdirSync, writeFileSync } from 'node:fs'
import { buildBodies } from '../src/core/bodies.ts'
import { buildPlan, candidates, rankFixes, summarise, type RunMany } from '../src/core/ensemble.ts'
import { floorFactor, levelOf, makeShakes } from '../src/core/motion.ts'
import { exampleRoom, type RoomName } from '../src/core/room.ts'
import { decodeRoom, encodeRoom } from '../src/core/share.ts'
import { harmful, initPhysics, runShake } from '../src/core/simulate.ts'
import { fixTitle } from '../src/names.ts'
import { loadLib } from './node-lib.ts'
await initPhysics(); const lib = loadLib(), name = process.argv[2] as RoomName, L = process.argv[3] ?? 'mmi8', room = decodeRoom(encodeRoom(exampleRoom(name)))!, f = floorFactor(3, 5), t0 = Date.now()
const run: RunMany = async (r, sh) => sh.map(s => runShake(r, lib, s)), bad = (rs: { [k: string]: unknown }[]) => rs.filter(r => harmful(r as never)).length
const base = await run(room, makeShakes(lib, levelOf(L), f, 48)), S = summarise(room, base, buildBodies(room).map(b => b.item)), F = await rankFixes(room, base, candidates(room, S), run, () => {}), P = await buildPlan(room, base, F.ranked, run, () => {})
const news = makeShakes(lib, levelOf(L), f, 48, 48), fresh = P.steps.length ? [bad(await run(room, news) as never), bad(await run(P.room, news) as never)] : null, r2 = (v: number) => Math.round(v * 1000) / 1000
const out = { room: name, level: L, shakes: 48, endBadly: S.harm.k, range: [r2(S.harm.lo), r2(S.harm.hi)], bedHit: S.bed.k, exitBlocked: S.exit.k, floorHit: r2(S.floor), alone: F.ranked.map(x => ({ fix: fixTitle(room, x.fix.kind, x.fix.item), endBadly: x.harm.k, gain: r2(x.gain), range: [r2(x.lo), r2(x.hi)] })), together: P.steps.map(s => ({ fix: fixTitle(room, s.fix.kind, s.fix.item), endBadly: s.harm.k, floorHit: r2(s.floor) })), newShakes: fresh, seconds: Math.round((Date.now() - t0) / 1000) }
mkdirSync('docs/evaluation', { recursive: true }); writeFileSync(`docs/evaluation/${name}-${L}.json`, JSON.stringify(out, null, 1)); console.log(JSON.stringify(out))
