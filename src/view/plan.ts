/** Flat drawings: the floor plan (also the fallback without WebGL) and the wall of all shakes at once. */
import type { Body } from '../core/bodies.ts'
import { footprint, type Pose } from '../core/geometry.ts'
import { openingFrame, type Room } from '../core/room.ts'
import { startPose, TOPPLE, type RunResult, type Trajectory } from '../core/simulate.ts'

export const RED = '#ff4a1c', INK = '#12302a'
export const poseAt = (tr: Trajectory, k: number, t: number): Pose => { // nearest frame is enough for a plan
  const f = Math.min(tr.frames - 1, Math.max(0, Math.round(t * tr.fps))), o = (f * tr.bodies + k) * 7, D = tr.data
  return { x: D[o], y: D[o + 1], z: D[o + 2], qx: D[o + 3], qy: D[o + 4], qz: D[o + 5], qw: D[o + 6] }
}
export function hasFallen(b: Body, p: Pose) { return b.fixed ? false : b.furniture ? Math.acos(Math.min(1, Math.max(-1, 1 - 2 * (p.qx * p.qx + p.qz * p.qz)))) > TOPPLE : b.p[1] - p.y > 0.3 }

export function drawPlan(g: CanvasRenderingContext2D, room: Room, bodies: Body[], x: number, y: number, s: number, opt: { traj?: Trajectory; t?: number; sel?: string | null; big?: boolean; bad?: boolean } = {}) {
  g.save(); g.translate(x, y); const W = room.w * s, D = room.d * s, wall = Math.max(1.5, 0.07 * s)
  g.fillStyle = '#f4f3ee'; g.fillRect(-wall, -wall, W + 2 * wall, D + 2 * wall); g.fillStyle = '#e8e1d2'; g.fillRect(0, 0, W, D)
  for (const [o, c] of [[room.window, '#ffffff'], [room.door, '#1c6350']] as const) { const f = openingFrame(room, o), h = o.w / 2 * s; g.strokeStyle = c; g.lineWidth = wall; g.beginPath(); g.moveTo(f.x * s - f.tx * h - f.nx * wall / 2, f.z * s - f.tz * h - f.nz * wall / 2); g.lineTo(f.x * s + f.tx * h - f.nx * wall / 2, f.z * s + f.tz * h - f.nz * wall / 2); g.stroke() }
  if (opt.big && room.door.swing === 'in') { const f = openingFrame(room, room.door), r = room.door.w * s, hx = (f.x - f.tx * room.door.w / 2) * s, hz = (f.z - f.tz * room.door.w / 2) * s, a = Math.atan2(f.tz, f.tx), b = Math.atan2(f.nz, f.nx); g.strokeStyle = 'rgba(18,48,42,.35)'; g.lineWidth = 1; g.beginPath(); g.arc(hx, hz, r, a, b, Math.sin(b - a) < 0); g.lineTo(hx, hz); g.stroke() }
  const kinds = new Map(room.items.map(i => [i.id, i.kind])), order = bodies.map(b => ({ b, p: opt.traj ? poseAt(opt.traj, b.index, opt.t ?? 0) : startPose(b) })).sort((a, b) => a.p.y + a.b.half[1] - b.p.y - b.b.half[1])
  for (const { b, p } of order) {
    const poly = footprint(p, b.half).poly, red = hasFallen(b, p), k = kinds.get(b.item)
    g.beginPath(); poly.forEach((q, i) => i ? g.lineTo(q[0] * s, q[1] * s) : g.moveTo(q[0] * s, q[1] * s)); g.closePath()
    g.fillStyle = red ? RED : !b.furniture ? '#9db5aa' : k === 'bed' || k === 'sofa' ? '#ffffff' : k === 'wallshelf' ? 'rgba(255,255,255,.65)' : '#cdb88f'; g.globalAlpha = red ? 0.88 : 1; g.fill(); g.globalAlpha = 1
    if (opt.big) { g.strokeStyle = opt.sel === b.item && b.furniture ? INK : 'rgba(18,48,42,.45)'; g.lineWidth = opt.sel === b.item && b.furniture ? 3 : 1; g.stroke() }
  }
  g.restore()
}
/** size and places of n small plans inside a rectangle */
export function wallLayout(room: Room, n: number, w: number, h: number) {
  let best = { cols: 1, rows: n, s: 0, cw: 0, ch: 0 }; const rw = room.w + 0.7, rd = room.d + 0.7
  for (let cols = 1; cols <= n; cols++) { const rows = Math.ceil(n / cols), s = Math.min(w / cols / rw, h / rows / rd); if (s > best.s) best = { cols, rows, s, cw: rw * s, ch: rd * s } }
  const x0 = (w - best.cols * best.cw) / 2, y0 = (h - best.rows * best.ch) / 2
  return { ...best, at: (k: number) => ({ x: x0 + (k % best.cols + 0.5) * best.cw - room.w * best.s / 2, y: y0 + (Math.floor(k / best.cols) + 0.5) * best.ch - room.d * best.s / 2 }) }
}
export function drawWall(g: CanvasRenderingContext2D, room: Room, bodies: Body[], runs: (RunResult | null)[], w: number, h: number, t: number, current: number) {
  const L = wallLayout(room, runs.length, w, h)
  runs.forEach((r, k) => {
    const { x, y } = L.at(k), W = room.w * L.s, D = room.d * L.s
    if (!r) { g.strokeStyle = 'rgba(234,246,240,.45)'; g.lineWidth = 1; g.strokeRect(x, y, W, D); return }
    drawPlan(g, room, bodies, x, y, L.s, { traj: r.traj, t })
    const bad = (r.hits.some(q => q.t <= t)) || (r.blocked && (!r.traj || t >= r.traj.frames / r.traj.fps - 1.5))
    if (bad || k === current) { const o = 0.07 * L.s + 3; g.strokeStyle = bad ? RED : '#eaf6f0'; g.lineWidth = 3; g.strokeRect(x - o, y - o, W + 2 * o, D + 2 * o) }
  })
}
