/** Box overlap, footprints and the way-out search. */
import { openingFrame, type Room } from './room.ts'

export interface Pose { x: number; y: number; z: number; qx: number; qy: number; qz: number; qw: number }
export type Axes = [number, number, number, number, number, number, number, number, number]
/** columns of the rotation matrix */
export function axes(p: Pose): Axes {
  const { qx: x, qy: y, qz: z, qw: w } = p
  return [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)]
}
/** separating-axis test for two oriented boxes: centre, half extents, axes */
export function obbHit(ca: number[], ha: readonly number[], A: Axes, cb: number[], hb: readonly number[], B: Axes): boolean {
  const d = [cb[0] - ca[0], cb[1] - ca[1], cb[2] - ca[2]]
  const apart = (x: number, y: number, z: number) => {
    if (x * x + y * y + z * z < 1e-12) return false
    let r = 0
    for (let k = 0; k < 3; k++) r += ha[k] * Math.abs(A[3 * k] * x + A[3 * k + 1] * y + A[3 * k + 2] * z) + hb[k] * Math.abs(B[3 * k] * x + B[3 * k + 1] * y + B[3 * k + 2] * z)
    return Math.abs(d[0] * x + d[1] * y + d[2] * z) > r
  }
  for (let k = 0; k < 3; k++) if (apart(A[3 * k], A[3 * k + 1], A[3 * k + 2]) || apart(B[3 * k], B[3 * k + 1], B[3 * k + 2])) return false
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const a0 = A[3 * i], a1 = A[3 * i + 1], a2 = A[3 * i + 2], b0 = B[3 * j], b1 = B[3 * j + 1], b2 = B[3 * j + 2]
    if (apart(a1 * b2 - a2 * b1, a2 * b0 - a0 * b2, a0 * b1 - a1 * b0)) return false
  }
  return true
}
export type Pt = [number, number]
export interface Footprint { poly: Pt[]; y0: number; y1: number }
export function footprint(p: Pose, half: readonly number[]): Footprint {
  const R = axes(p), pts: Pt[] = []; let y0 = Infinity, y1 = -Infinity
  for (let k = 0; k < 8; k++) {
    const a = (k & 1 ? 1 : -1) * half[0], b = (k & 2 ? 1 : -1) * half[1], c = (k & 4 ? 1 : -1) * half[2]
    const y = p.y + R[1] * a + R[4] * b + R[7] * c; y0 = Math.min(y0, y); y1 = Math.max(y1, y)
    pts.push([p.x + R[0] * a + R[3] * b + R[6] * c, p.z + R[2] * a + R[5] * b + R[8] * c])
  }
  return { poly: hull(pts), y0, y1 }
}
/** convex hull, counter-clockwise */
export function hull(pts: Pt[]): Pt[] {
  const s = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]), x = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (l: Pt[]) => { const h: Pt[] = []; for (const p of l) { while (h.length > 1 && x(h[h.length - 2], h[h.length - 1], p) <= 1e-9) h.pop(); h.push(p) } h.pop(); return h }
  return [...half(s), ...half(s.reverse())]
}
/** distance from a point to a convex counter-clockwise polygon, 0 inside */
export function distPoly(x: number, z: number, P: Pt[]): number {
  let inside = true, best = Infinity
  for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length], ex = b[0] - a[0], ez = b[1] - a[1], px = x - a[0], pz = z - a[1]
    if (ex * pz - ez * px < 0) inside = false
    const t = Math.max(0, Math.min(1, (px * ex + pz * ez) / (ex * ex + ez * ez || 1)))
    best = Math.min(best, Math.hypot(px - t * ex, pz - t * ez))
  }
  return inside ? 0 : best
}

export const PASS = { radius: 0.225, step: 0.25, head: 1.7, cell: 0.05, leaf: 55 }
export interface Obstacle { item: string; body: number; fp: Footprint }
/**
 * Can a person get from the bed to the door? Flood fill on a 5 cm grid for a path 45 cm wide. Anything whose top is
 * higher than 25 cm counts as an obstacle (assumed too high to step over in the dark); an inward door also needs room
 * for its leaf to open 55 degrees. Returns the path when there is one.
 */
export function wayOut(room: Room, obstacles: Obstacle[], starts: Footprint[]): { open: boolean; doorStuck: boolean; path: Pt[]; blockers: string[] } {
  const f = openingFrame(room, room.door), c = PASS.cell, nx = Math.ceil(room.w / c), nz = Math.ceil(room.d / c)
  const solid = obstacles.filter(o => o.fp.y1 > PASS.step && o.fp.y0 < PASS.head), stuckBy = new Set<string>()
  const along = (x: number, z: number) => Math.abs((x - f.x) * f.tx + (z - f.z) * f.tz), into = (x: number, z: number) => Math.abs((x - f.x) * f.nx + (z - f.z) * f.nz)
  if (room.door.swing === 'in') {
    const hx = f.x - f.tx * room.door.w / 2, hz = f.z - f.tz * room.door.w / 2
    for (const o of obstacles) if (o.fp.y1 > 0.04 && o.fp.y0 < 2) sweep: for (let a = 8; a <= PASS.leaf; a += 6) for (let r = 0.12; r <= room.door.w - 0.03; r += 0.06) {
      const ca = Math.cos(a * Math.PI / 180) * r, sa = Math.sin(a * Math.PI / 180) * r
      if (distPoly(hx + f.tx * ca + f.nx * sa, hz + f.tz * ca + f.nz * sa, o.fp.poly) === 0) { stuckBy.add(o.item); break sweep }
    }
  }
  const search = (skip?: string): Pt[] => {
    const g = new Uint8Array(nx * nz).fill(1), R = PASS.radius
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = (i + 0.5) * c, z = (j + 0.5) * c
      if ((x < R || z < R || x > room.w - R || z > room.d - R) && !(along(x, z) < 0.08 && into(x, z) < 0.3)) g[j * nx + i] = 0
    }
    for (const o of solid) {
      if (o.item === skip) continue
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
      for (const p of o.fp.poly) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]) }
      for (let j = Math.max(0, Math.floor((z0 - R) / c)); j < Math.min(nz, (z1 + R) / c); j++) for (let i = Math.max(0, Math.floor((x0 - R) / c)); i < Math.min(nx, (x1 + R) / c); i++)
        if (g[j * nx + i] && distPoly((i + 0.5) * c, (j + 0.5) * c, o.fp.poly) < R) g[j * nx + i] = 0
    }
    const prev = new Int32Array(nx * nz).fill(-2), q: number[] = []
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (g[j * nx + i]) {
      const x = (i + 0.5) * c, z = (j + 0.5) * c
      if (starts.length ? starts.some(s => distPoly(x, z, s.poly) < R + 0.15) : Math.hypot(x - room.w / 2, z - room.d / 2) < 0.5) { prev[j * nx + i] = -1; q.push(j * nx + i) }
    }
    for (let h = 0; h < q.length; h++) {
      const k = q[h], i = k % nx, j = (k - i) / nx, x = (i + 0.5) * c, z = (j + 0.5) * c
      if (along(x, z) < 0.12 && into(x, z) < 0.3) { const path: Pt[] = []; for (let n = k; n >= 0; n = prev[n]) path.push([(n % nx + 0.5) * c, (Math.floor(n / nx) + 0.5) * c]); return path.reverse() }
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const u = i + a, v = j + b, m = v * nx + u; if (u >= 0 && v >= 0 && u < nx && v < nz && g[m] && prev[m] === -2) { prev[m] = k; q.push(m) } }
    }
    return []
  }
  const path = search(), blockers = new Set(stuckBy)
  if (!path.length) for (const n of new Set(solid.map(o => o.item))) if (search(n).length) blockers.add(n)
  return { open: path.length > 0 && !stuckBy.size, doorStuck: stuckBy.size > 0, path, blockers: [...blockers] }
}
