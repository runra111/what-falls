/** Many shakes of one room, and the ranking of fixes by simulating again. Runs on any pool of workers (or none). */
import type { Shake } from './motion.ts'
import { backSide, blocksDoor, canAnchor, clashes, foot, KINDS, rectOf, settle, type Item, type Room } from './room.ts'
import { CELL, gridOf, type RunResult } from './simulate.ts'
import { mean, pairedInterval, quantile, wilson } from './stats.ts'

export type RunMany = (room: Room, shakes: Shake[], onEach?: (r: RunResult, k: number) => void) => Promise<RunResult[]>
export interface Rate { k: number; n: number; p: number; lo: number; hi: number }
export const rate = (k: number, n: number): Rate => { const [lo, hi] = wilson(k, n); return { k, n, p: n ? k / n : 0, lo, hi } }
const bad = (r: RunResult) => r.hits.length > 0 || r.blocked

export interface Summary {
  n: number
  harm: Rate; bed: Rate; exit: Rate
  /** for each floor square, in how many shakes something dangerous passed over it */
  heat: Uint16Array
  /** average share of the open floor that gets hit */
  floor: number
  /** share of shakes in which each piece of furniture tips over, or drops things */
  topple: Record<string, Rate>; spill: Record<string, Rate>
  /** how many shakes each item hit the bed or shut the way out */
  blame: Record<string, number>
  /** middle value of the largest bed impact among shakes with one, joules */
  bedJ: number
  /** pull on one bracket: middle value and 9th decile, newtons */
  pull: Record<string, { mid: number; high: number; broke: number }>
}
/** squares of floor not covered by furniture before the shaking */
export function openFloor(room: Room): Uint8Array {
  const { nx, nz } = gridOf(room), g = new Uint8Array(nx * nz).fill(1), R = room.items.filter(i => i.kind !== 'wallshelf').map(rectOf)
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL; if (R.some(q => x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1)) g[j * nx + i] = 0 }
  return g
}
export const floorHit = (r: Pick<RunResult, 'swept'>, free: Uint8Array) => { let a = 0, b = 0; free.forEach((f, k) => { if (f) { b++; a += r.swept[k] } }); return b ? a / b : 0 }
export function summarise(room: Room, rs: RunResult[], bodyItem: string[]): Summary {
  const n = rs.length, heat = new Uint16Array(rs[0]?.swept.length ?? 0); for (const r of rs) r.swept.forEach((v, k) => { heat[k] += v })
  const free = openFloor(room), count = (f: (r: RunResult) => boolean) => rate(rs.filter(f).length, n), S: Summary = {
    n, harm: count(bad), bed: count(r => r.hits.length > 0), exit: count(r => r.blocked), heat, floor: mean(rs.map(r => floorHit(r, free))), topple: {}, spill: {}, blame: {}, pull: {},
    bedJ: quantile(rs.filter(r => r.hits.length).map(r => Math.max(...r.hits.map(h => h.J))), 0.5),
  }
  for (const i of room.items) {
    S.topple[i.id] = count(r => r.toppled.includes(i.id)); S.spill[i.id] = count(r => r.fell.some(b => bodyItem[b] === i.id))
    S.blame[i.id] = rs.filter(r => r.hits.some(h => h.item === i.id) || (r.blocked && r.blockers.includes(i.id))).length
    const p = rs.filter(r => i.id in r.pull).map(r => r.pull[i.id]); if (p.length) S.pull[i.id] = { mid: quantile(p, 0.5), high: quantile(p, 0.9), broke: rs.filter(r => r.broke.includes(i.id)).length }
  }
  return S
}

export type FixKind = 'anchor' | 'low' | 'top' | 'move' | 'moveBed' | 'empty'
export interface Fix { id: string; kind: FixKind; item: string; next: Item }
export const applyFix = (room: Room, f: Fix): Room => ({ ...room, items: room.items.map(i => (i.id === f.item ? { ...f.next } : i)) })
/** apply several fixes: each changes only its own fields, so two fixes to one item add up */
export function applyAll(room: Room, fixes: Fix[]): Room {
  let r = room
  for (const f of fixes) r = { ...r, items: r.items.map(i => {
    if (i.id !== f.item) return i
    if (f.kind === 'anchor') return { ...i, anchored: true }
    if (f.kind === 'low') return { ...i, stow: 'low' as const }
    if (f.kind === 'top') return { ...i, top: 'none' as const }
    if (f.kind === 'empty') return { ...i, load: 0 }
    return { ...i, x: f.next.x, z: f.next.z, r: f.next.r, anchored: i.anchored && canAnchor(r, f.next) }
  }) }
  return r
}

/** overlap area of two rectangles */
const lap = (a: ReturnType<typeof rectOf>, b: ReturnType<typeof rectOf>) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0))
/** where a tall item can land: its footprint stretched forward by its height and a little sideways */
function reach(i: Item) {
  const q = rectOf(i), h = i.kind === 'wallshelf' ? 0.7 : i.h, s = 0.25, side = backSide(i.r)
  return { x0: q.x0 - (side === 'e' ? h : s), x1: q.x1 + (side === 'w' ? h : s), z0: q.z0 - (side === 's' ? h : s), z1: q.z1 + (side === 'n' ? h : s) }
}
/** the best free place against a wall by simple geometry: out of reach of the bed first, then clear of the door. The simulation judges it afterwards. */
export function betterPlace(room: Room, it: Item): Item | null {
  const lie = room.items.filter(i => i.kind === (room.items.some(j => j.kind === 'bed') ? 'bed' : 'sofa')), isBed = lie.some(i => i.id === it.id)
  const tall = room.items.filter(i => i.id !== it.id && (i.h > 1.2 || i.kind === 'wallshelf') && !i.anchored)
  const others = { ...room, items: room.items.filter(i => i.id !== it.id) }
  const doorZone = (() => { const d = room.door, a = d.at - d.w / 2, b = d.at + d.w / 2, L = 1.1; return d.side === 'n' ? { x0: a, x1: b, z0: 0, z1: L } : d.side === 's' ? { x0: a, x1: b, z0: room.d - L, z1: room.d } : d.side === 'w' ? { x0: 0, x1: L, z0: a, z1: b } : { x0: room.w - L, x1: room.w, z0: a, z1: b } })()
  const cost = (c: Item) => (isBed ? tall.reduce((s, t) => s + lap(reach(t), rectOf(c)), 0) : lie.reduce((s, b) => s + lap(reach(c), rectOf(b)), 0) * 1.5 + lap(reach(c), doorZone)) + 0.02 * Math.hypot(c.x - it.x, c.z - it.z)
  let best: Item | null = null, bestCost = cost(it) - 0.12
  for (const r of [0, 1, 2, 3] as const) {
    const [a, b] = foot({ ...it, r }), along = r % 2 ? room.d - b : room.w - a
    if (along < 0.04) continue
    for (let t = 0; t <= along; t += 0.1) {
      const c = settle(room, { ...it, r, x: r === 1 ? room.w : r === 3 ? 0 : a / 2 + t, z: r === 0 ? 0 : r === 2 ? room.d : b / 2 + t }, 0.05)
      if (clashes(others, c).length || blocksDoor(room, c)) continue
      // a tall thing must not stand across the window
      if (it.h > 1.2 && backSide(r) === room.window.side) { const p = r % 2 ? c.z : c.x, half = (r % 2 ? b : a) / 2; if (Math.abs(p - room.window.at) < half + room.window.w / 2 - 0.05) continue }
      const k = cost(c); if (k < bestCost) { bestCost = k; best = c }
    }
  }
  return best
}

/** things a person could do this weekend, for the items that caused trouble */
export function candidates(room: Room, S: Summary): Fix[] {
  const out: Fix[] = [], add = (kind: FixKind, i: Item, next: Item) => out.push({ id: `${kind}:${i.id}`, kind, item: i.id, next })
  const trouble = room.items.filter(i => S.blame[i.id] > 0 || S.topple[i.id].k > 0 || S.spill[i.id].k > 0).sort((a, b) => S.blame[b.id] - S.blame[a.id] || S.topple[b.id].k - S.topple[a.id].k)
  for (const i of trouble) {
    if (i.kind === 'bed' || i.kind === 'sofa') continue
    if (!i.anchored && canAnchor(room, i)) add('anchor', i, { ...i, anchored: true })
    if (KINDS[i.kind].stowable && i.stow !== 'low' && i.load > 0) add('low', i, { ...i, stow: 'low' })
    if (i.top !== 'none' && S.spill[i.id].k) add('top', i, { ...i, top: 'none' })
    if (i.kind === 'wallshelf' && i.load > 0 && S.blame[i.id]) add('empty', i, { ...i, load: 0 })
    if (S.blame[i.id]) { const c = betterPlace(room, i); if (c) add('move', i, c) }
  }
  const lie = room.items.find(i => i.kind === 'bed') ?? room.items.find(i => i.kind === 'sofa')
  if (lie && S.bed.k) { const c = betterPlace(room, lie); if (c) add('moveBed', lie, c) }
  return out.slice(0, 10)
}

export interface Ranked { fix: Fix; harm: Rate; /** drop in the share of bad shakes, with a paired 95 % interval */ gain: number; lo: number; hi: number; /** drop in the share of open floor that gets hit */ floorGain: number; floor: number; next: Room; runs: RunResult[] }
/** what the search has found so far: full tests, fixes that did nothing on the screening shakes, and fixes that helped less there and got no full test */
export interface Search { ranked: Ranked[]; idle: Fix[]; minor: Fix[]; stage: 'screen' | 'full'; done: number; of: number }
export interface Plan { steps: { fix: Fix; harm: Rate; floor: number }[]; room: Room; runs: RunResult[] }

export const SCREEN = 12, FULL = 6
/**
 * Test fixes against the same shakes. Every fix first meets the 12 worst shakes of the room as it is;
 * the six that do best there are then tested on all of them. Choosing hard shakes only decides who goes on:
 * every number shown comes from the full, unselected set.
 */
export async function rankFixes(room: Room, base: RunResult[], fixes: Fix[], run: RunMany, onRank: (s: Search) => void): Promise<Search> {
  const free0 = openFloor(room), hit0 = base.map(r => floorHit(r, free0)), all = base.map((_, k) => k), S: Search = { ranked: [], idle: [], minor: [], stage: 'screen', done: 0, of: fixes.length }
  const worst = [...all].sort((a, b) => Number(bad(base[b])) - Number(bad(base[a])) || hit0[b] - hit0[a] || a - b).slice(0, SCREEN)
  const gains = (ks: number[], rs: RunResult[], free: boolean[] | Uint8Array) => [mean(rs.map((r, i) => Number(bad(base[ks[i]])) - Number(bad(r)))), mean(rs.map((r, i) => hit0[ks[i]] - floorHit(r, free as never)))]
  const tell = () => onRank({ ...S, ranked: [...S.ranked], idle: [...S.idle], minor: [...S.minor] }), pass: { fix: Fix; next: Room; rs: RunResult[]; g: number; f: number }[] = []
  for (const fix of fixes) {
    const next = applyFix(room, fix), rs = await run(next, worst.map(k => base[k].shake)), [g, f] = gains(worst, rs, openFloor(next))
    if (g < 0 || (g === 0 && f <= 0.003)) S.idle.push(fix); else pass.push({ fix, next, rs, g, f }); S.done++; tell()
  }
  pass.sort((a, b) => b.g - a.g || b.f - a.f); S.minor = pass.slice(FULL).map(p => p.fix); S.stage = 'full'; S.done = 0; S.of = Math.min(FULL, pass.length); tell()
  for (const { fix, next, rs: known } of pass.slice(0, FULL)) {
    const free = openFloor(next), left = all.filter(k => !worst.includes(k)), more = await run(next, left.map(k => base[k].shake)), rs = all.map(k => (worst.includes(k) ? known[worst.indexOf(k)] : more[left.indexOf(k)]))
    const [lo, hi] = pairedInterval(base.map((b, k) => Number(bad(b)) - Number(bad(rs[k]))), base.map(r => r.shake.record)), [gain, floorGain] = gains(all, rs, free)
    if (gain > 0 || (gain === 0 && floorGain > 0.003)) S.ranked.push({ fix, harm: rate(rs.filter(bad).length, rs.length), gain, lo, hi, floor: mean(rs.map(r => floorHit(r, free))), floorGain, next, runs: rs }); else S.idle.push(fix)
    S.ranked.sort((a, b) => b.gain - a.gain || b.floorGain - a.floorGain); S.done++; tell()
  }
  return S
}
/** Add fixes one at a time in ranked order, keep a fix only if it helps on top of the earlier ones. */
export async function buildPlan(room: Room, base: RunResult[], ranked: Ranked[], run: RunMany, onStep: (p: Plan) => void, max = 4): Promise<Plan> {
  const shakes = base.map(r => r.shake); let plan: Plan = { steps: [], room, runs: base }
  const floorOf = (r: Room, rs: RunResult[]) => { const f = openFloor(r); return mean(rs.map(x => floorHit(x, f))) }
  const score = (r: Room, rs: RunResult[]) => rs.filter(bad).length + floorOf(r, rs)
  for (const { fix, gain, floorGain } of ranked) {
    if (plan.steps.length >= max || (gain <= 0 && floorGain <= 0.002)) break
    const same = plan.steps.find(s => s.fix.item === fix.item)
    if (same && ['move', 'moveBed', 'empty'].includes(same.fix.kind)) continue
    const next = applyAll(room, [...plan.steps.map(s => s.fix), fix])
    if (next.items.some(i => clashes(next, i).length > clashes(room, room.items.find(j => j.id === i.id)!).length)) continue
    const rs = plan.steps.length ? await run(next, shakes) : ranked[0].runs
    if (score(next, rs) < score(plan.room, plan.runs) - 0.002) { plan = { steps: [...plan.steps, { fix, harm: rate(rs.filter(bad).length, rs.length), floor: floorOf(next, rs) }], room: next, runs: rs }; onStep(plan) }
  }
  return plan
}
