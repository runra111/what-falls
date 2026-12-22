/** Turns the described room into rigid bodies. The simulation and the 3D view both use exactly this list. */
import { KINDS, type Item, type Room } from './room.ts'
import { rng } from './stats.ts'

export interface Box { hx: number; hy: number; hz: number; x: number; y: number; z: number }
export type Look = 'books' | 'box' | 'tv' | 'lamp' | 'vase' | 'furniture'
export interface Body {
  index: number
  item: string
  look: Look
  /** false for the loose things standing in or on furniture */
  furniture: boolean
  fixed: boolean
  /** overall half extents, for hit tests and footprints */
  half: [number, number, number]
  shapes: Box[]
  p: [number, number, number]
  /** rotation about the vertical axis, radians */
  yaw: number
  mass: number
  /** height of the centre of mass above the body centre */
  comY: number
  inertia: [number, number, number]
  tint: number
}
const BOARD = 0.018, RHO_BOARD = 650, RHO_BOOKS = 600
/** assumed density of what is inside, kg per cubic metre of furniture when full */
const STUFF: Partial<Record<Item['kind'], number>> = { wardrobe: 80, chest: 200, fridge: 60, tvunit: 120, nightstand: 150 }
/** the part of the height the contents occupy */
const SPAN = { low: [0.04, 0.45], even: [0.04, 0.92], high: [0.5, 0.97] } as const

const boxI = (m: number, a: number, b: number) => m * (a * a + b * b) / 3 // from half extents
/** mass, centre of mass and inertia of a shell box with contents between two heights */
function loaded(i: Item, shell: number, stuff: number) {
  const [a, b] = SPAN[i.stow], hc = (b - a) * i.h / 2, yc = ((a + b) / 2 - 0.5) * i.h, m = shell + stuff, com = stuff * yc / m
  const x = i.w / 2, y = i.h / 2, z = i.d / 2, s1 = shell * com * com, s2 = stuff * (yc - com) ** 2
  return { mass: m, comY: com, inertia: [boxI(shell, y, z) + s1 + boxI(stuff, hc, z) + s2, boxI(shell, x, z) + boxI(stuff, x, z), boxI(shell, x, y) + s1 + boxI(stuff, x, hc) + s2] as [number, number, number] }
}
function compound(shapes: Box[], mass: number) {
  const V = shapes.reduce((s, b) => s + b.hx * b.hy * b.hz, 0); let com = 0
  for (const b of shapes) com += b.y * b.hx * b.hy * b.hz / V
  const I: [number, number, number] = [0, 0, 0]
  for (const b of shapes) {
    const m = mass * b.hx * b.hy * b.hz / V, y = b.y - com
    I[0] += boxI(m, b.hy, b.hz) + m * (y * y + b.z * b.z); I[1] += boxI(m, b.hx, b.hz) + m * (b.x * b.x + b.z * b.z); I[2] += boxI(m, b.hx, b.hy) + m * (y * y + b.x * b.x)
  }
  return { mass, comY: com, inertia: I }
}
const hash = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0 }

export function shelfLevels(i: Item) { const n = Math.max(2, Math.round((i.h - 0.1) / 0.36)); return { n, pitch: (i.h - 0.06 - BOARD) / n } }

export function buildBodies(room: Room): Body[] {
  const out: Body[] = []
  const add = (b: Omit<Body, 'index'>) => { out.push({ ...b, index: out.length }) }
  for (const i of room.items) {
    const yaw = -i.r * Math.PI / 2, c = Math.cos(yaw), s = Math.sin(yaw), hx = i.w / 2, hy = i.h / 2, hz = i.d / 2, rnd = rng(hash(i.id))
    const world = (x: number, y: number, z: number): [number, number, number] => [i.x + x * c + z * s, y, i.z - x * s + z * c]
    const thing = (look: Look, w: number, h: number, d: number, m: number, x: number, floor: number, z: number, shapes?: Box[]) => {
      const sh = shapes ?? [{ hx: w / 2, hy: h / 2, hz: d / 2, x: 0, y: 0, z: 0 }]
      add({ item: i.id, look, furniture: false, fixed: false, half: [w / 2, h / 2, d / 2], shapes: sh, p: world(x, floor + h / 2 + 0.001, z), yaw, tint: rnd(), ...compound(sh, m) })
    }
    const base = { item: i.id, look: 'furniture' as Look, furniture: true, fixed: false, half: [hx, hy, hz] as [number, number, number], p: [i.x, hy + 0.001, i.z] as [number, number, number], yaw, tint: rnd() }
    /** a row of book blocks, about 25 cm wide each, standing on a board at height `floor` */
    const books = (W: number, fill: number, floor: number, dep: number, hmax: number) => {
      let left = W * fill, x = -W / 2
      if (left < 0.08) return
      const n = Math.max(1, Math.round(left / 0.26))
      for (let b = 0; b < n; b++) {
        const w = left / (n - b) * (b === n - 1 ? 1 : 0.85 + 0.3 * rnd()), h = Math.min(hmax, 0.19 + 0.08 * rnd())
        thing('books', w - 0.004, h, dep, (w - 0.004) * h * dep * RHO_BOOKS, x + w / 2, floor, -hz + 0.012 + dep / 2)
        x += w; left -= w
      }
    }
    if (i.kind === 'bookcase') {
      const { n, pitch } = shelfLevels(i), t = BOARD / 2, sh: Box[] = [
        { hx: t, hy, hz, x: -hx + t, y: 0, z: 0 }, { hx: t, hy, hz, x: hx - t, y: 0, z: 0 }, { hx: hx - BOARD, hy, hz: 0.005, x: 0, y: 0, z: -hz + 0.005 },
        ...Array.from({ length: n + 1 }, (_, k) => ({ hx: hx - BOARD, hy: t, hz: hz - 0.005, x: 0, y: -hy + 0.06 + k * pitch, z: 0.005 })),
        { hx: hx - BOARD, hy: 0.025, hz: t, x: 0, y: -hy + 0.025, z: hz - 0.03 }]
      add({ ...base, shapes: sh, ...compound(sh, sh.reduce((a, b) => a + 8 * b.hx * b.hy * b.hz, 0) * RHO_BOARD) })
      for (let k = 0; k < n; k++) {
        const rank = i.stow === 'high' ? n - 1 - k : k, fill = i.stow === 'even' ? i.load : Math.min(1, Math.max(0, i.load * n - rank))
        books(i.w - 2 * BOARD - 0.01, fill, 0.06 + k * pitch + t, Math.min(0.24, i.d - 0.05), pitch - 0.05)
      }
    } else if (i.kind === 'wallshelf') {
      const t = 0.0125
      add({ ...base, fixed: true, half: [hx, t, hz], shapes: [{ hx, hy: t, hz, x: 0, y: 0, z: 0 }], p: [i.x, i.h - t, i.z], mass: 1, comY: 0, inertia: [1, 1, 1] })
      books(i.w - 0.04, i.load, i.h, Math.min(0.2, i.d - 0.03), 0.27)
      continue
    } else if (i.kind === 'desk') {
      const l = 0.025, sh: Box[] = [{ hx, hy: 0.0125, hz, x: 0, y: hy - 0.0125, z: 0 }, ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => ({ hx: l, hy: hy - 0.0125, hz: l, x: a * (hx - l), y: -0.0125, z: b * (hz - l) }))]
      add({ ...base, shapes: sh, ...compound(sh, 18 * i.w * i.d + 6) })
    } else {
      const boards = 1.4 * i.w * i.h + 2 * i.d * i.h + 3 * i.w * i.d, V = i.w * i.d * i.h
      const shell = i.kind === 'bed' ? 25 * i.w * i.d : i.kind === 'sofa' ? 35 * i.w * i.d : i.kind === 'fridge' ? 95 * V : boards * BOARD * RHO_BOARD
      add({ ...base, shapes: [{ hx, hy, hz, x: 0, y: 0, z: 0 }], ...loaded(i, shell, (STUFF[i.kind] ?? 0) * V * (KINDS[i.kind].loadable ? i.load : 0)) })
    }
    if (i.top === 'boxes') {
      const d = Math.min(0.42, i.d - 0.04), w = Math.min(0.5, i.w * 0.42)
      thing('box', w, 0.3, d, w * 0.3 * d * 110, -i.w * 0.24, i.h, 0); thing('box', w * 0.86, 0.24, d * 0.9, w * 0.24 * d * 90, i.w * 0.24, i.h, 0.01)
    } else if (i.top === 'tv') {
      const big = i.kind !== 'desk', w = Math.min(big ? 0.97 : 0.56, Math.max(0.5, i.w * 0.95)), h = w * 0.6, bd = Math.min(0.22, i.d - 0.06)
      thing('tv', w, h, bd, big ? 11 : 4, 0, i.h, -hz + bd / 2 + 0.04, [{ hx: w / 2, hy: h / 2 - 0.03, hz: 0.02, x: 0, y: 0.03, z: 0 }, { hx: 0.03, hy: 0.03, hz: 0.02, x: 0, y: -h / 2 + 0.045, z: 0 }, { hx: w * 0.22, hy: 0.0075, hz: bd / 2, x: 0, y: -h / 2 + 0.0075, z: 0 }])
    } else if (i.top === 'lamp') thing('lamp', 0.22, 0.42, 0.22, 1.4, i.w * 0.12, i.h, 0, [{ hx: 0.07, hy: 0.02, hz: 0.07, x: 0, y: -0.19, z: 0 }, { hx: 0.012, hy: 0.09, hz: 0.012, x: 0, y: -0.08, z: 0 }, { hx: 0.09, hy: 0.09, hz: 0.09, x: 0, y: 0.12, z: 0 }])
    else if (i.top === 'vase') thing('vase', 0.14, 0.32, 0.14, 2.2, -i.w * 0.15, i.h, 0)
  }
  return out
}
