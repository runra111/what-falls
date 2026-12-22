/** The room model: what the resident describes. Metres, kilograms. x runs along the width, z along the depth, y is up. */

export type Side = 'n' | 'e' | 's' | 'w'
export type Kind = 'bed' | 'sofa' | 'wardrobe' | 'bookcase' | 'chest' | 'tvunit' | 'fridge' | 'desk' | 'nightstand' | 'wallshelf'
export type Stow = 'low' | 'even' | 'high'
export type Top = 'none' | 'boxes' | 'tv' | 'lamp' | 'vase'

export interface Item {
  id: string
  kind: Kind
  /** centre on the floor plan */
  x: number; z: number
  /** quarter turns; 0 = the back faces the north wall (z = 0) and the front looks south */
  r: 0 | 1 | 2 | 3
  w: number; d: number; h: number
  /** 0..1, how full it is */
  load: number
  /** where the heavy things are */
  stow: Stow
  /** what stands on top */
  top: Top
  /** two brackets to the wall behind */
  anchored: boolean
}
export interface Opening { side: Side; at: number; w: number }
export interface Room {
  w: number; d: number; h: number
  door: Opening & { swing: 'in' | 'out' }
  window: Opening
  items: Item[]
}

export interface KindSpec {
  size: [number, number, number]
  min: [number, number, number]; max: [number, number, number]
  load: number; top: Top; tops: Top[]
  stowable: boolean; anchorable: boolean; loadable: boolean
}
const T: Top[] = ['none', 'boxes', 'tv', 'lamp', 'vase']
export const KINDS: Record<Kind, KindSpec> = {
  bed: { size: [1.6, 2.0, 0.5], min: [0.7, 1.4, 0.25], max: [2.0, 2.2, 0.8], load: 0, top: 'none', tops: ['none'], stowable: false, anchorable: false, loadable: false },
  sofa: { size: [2.0, 0.9, 0.42], min: [1.2, 0.7, 0.3], max: [2.8, 1.2, 0.6], load: 0, top: 'none', tops: ['none'], stowable: false, anchorable: false, loadable: false },
  wardrobe: { size: [1.2, 0.58, 2.2], min: [0.4, 0.3, 1.2], max: [3.0, 0.8, 2.6], load: 0.6, top: 'boxes', tops: ['none', 'boxes'], stowable: true, anchorable: true, loadable: true },
  bookcase: { size: [0.8, 0.28, 2.0], min: [0.4, 0.2, 0.8], max: [2.0, 0.5, 2.6], load: 0.8, top: 'none', tops: ['none', 'boxes', 'vase'], stowable: true, anchorable: true, loadable: true },
  chest: { size: [0.9, 0.45, 0.9], min: [0.4, 0.3, 0.5], max: [1.8, 0.7, 1.5], load: 0.6, top: 'tv', tops: T, stowable: true, anchorable: true, loadable: true },
  tvunit: { size: [1.5, 0.4, 0.5], min: [0.8, 0.3, 0.3], max: [2.4, 0.6, 0.8], load: 0.4, top: 'tv', tops: T, stowable: false, anchorable: false, loadable: true },
  fridge: { size: [0.6, 0.65, 1.85], min: [0.45, 0.45, 0.8], max: [0.95, 0.8, 2.1], load: 0.5, top: 'none', tops: ['none', 'boxes', 'vase'], stowable: true, anchorable: true, loadable: true },
  desk: { size: [1.2, 0.6, 0.75], min: [0.6, 0.4, 0.6], max: [2.0, 1.0, 1.1], load: 0, top: 'tv', tops: T, stowable: false, anchorable: false, loadable: false },
  nightstand: { size: [0.45, 0.4, 0.5], min: [0.3, 0.3, 0.3], max: [0.7, 0.6, 0.8], load: 0.4, top: 'lamp', tops: ['none', 'lamp', 'vase'], stowable: false, anchorable: false, loadable: true },
  wallshelf: { size: [0.9, 0.24, 1.55], min: [0.4, 0.15, 1.0], max: [2.0, 0.4, 2.3], load: 0.7, top: 'none', tops: ['none'], stowable: false, anchorable: false, loadable: true },
}
export const KIND_LIST = Object.keys(KINDS) as Kind[]

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
/** footprint after rotation */
export const foot = (i: Pick<Item, 'w' | 'd' | 'r'>): [number, number] => (i.r % 2 ? [i.d, i.w] : [i.w, i.d])
/** unit vector from the back of an item to its front */
export const front = (r: number): [number, number] => ([[0, 1], [-1, 0], [0, -1], [1, 0]] as [number, number][])[r]
export const backSide = (r: number): Side => (['n', 'e', 's', 'w'] as Side[])[r]

export function rectOf(i: Item) { const [a, b] = foot(i); return { x0: i.x - a / 2, x1: i.x + a / 2, z0: i.z - b / 2, z1: i.z + b / 2 } }
/** distance from the item's back to the wall behind it */
export function backGap(room: Room, i: Item): number {
  const q = rectOf(i)
  return { n: q.z0, e: room.w - q.x1, s: room.d - q.z1, w: q.x0 }[backSide(i.r)]
}
export const canAnchor = (room: Room, i: Item) => KINDS[i.kind].anchorable && backGap(room, i) < 0.12

export const WALL_GAP = 0.02
/** keep an item inside the room, and snap it to a wall it nearly touches */
export function settle(room: Room, i: Item, snap = 0.12): Item {
  const [a, b] = foot(i)
  let x = clamp(i.x, a / 2 + WALL_GAP, Math.max(a / 2 + WALL_GAP, room.w - a / 2 - WALL_GAP))
  let z = clamp(i.z, b / 2 + WALL_GAP, Math.max(b / 2 + WALL_GAP, room.d - b / 2 - WALL_GAP))
  if (x - a / 2 < snap) x = a / 2 + WALL_GAP
  if (room.w - x - a / 2 < snap) x = room.w - a / 2 - WALL_GAP
  if (z - b / 2 < snap) z = b / 2 + WALL_GAP
  if (room.d - z - b / 2 < snap) z = room.d - b / 2 - WALL_GAP
  const out = { ...i, x: r3(x), z: r3(z) }
  if (i.kind === 'wallshelf') { // a wall shelf always hangs on the wall behind it
    const s = backSide(i.r)
    if (s === 'n') out.z = b / 2; if (s === 's') out.z = r3(room.d - b / 2)
    if (s === 'w') out.x = a / 2; if (s === 'e') out.x = r3(room.w - a / 2)
  }
  if (out.anchored && !canAnchor(room, out)) out.anchored = false
  return out
}
const r3 = (v: number) => Math.round(v * 1000) / 1000

export function overlaps(a: Item, b: Item, tol = 0.01): boolean {
  if (a.kind === 'wallshelf' || b.kind === 'wallshelf') {
    const [s, o] = a.kind === 'wallshelf' ? [a, b] : [b, a]
    if (o.kind !== 'wallshelf' && o.h < s.h - 0.02) return false
    if (o.kind === 'wallshelf' && Math.abs(o.h - s.h) > 0.35) return false
  }
  const p = rectOf(a), q = rectOf(b)
  return p.x0 < q.x1 - tol && q.x0 < p.x1 - tol && p.z0 < q.z1 - tol && q.z0 < p.z1 - tol
}
export const clashes = (room: Room, i: Item) => room.items.filter(o => o.id !== i.id && overlaps(i, o))

export function newItem(room: Room, kind: Kind): Item {
  const s = KINDS[kind]; let n = 1
  while (room.items.some(i => i.id === kind + n)) n++
  const base: Item = { id: kind + n, kind, x: room.w / 2, z: room.d / 2, r: 0, w: s.size[0], d: s.size[1], h: s.size[2], load: s.load, stow: 'even', top: s.top, anchored: false }
  // first free place along the walls, otherwise the middle of the room
  for (const r of [0, 1, 3, 2] as const) {
    const [a, b] = foot({ ...base, r }); const along = r % 2 ? room.d - b : room.w - a
    for (let t = 0; t <= along; t += 0.1) {
      const c = settle(room, { ...base, r, x: r === 1 ? room.w : r === 3 ? 0 : a / 2 + t, z: r === 0 ? 0 : r === 2 ? room.d : b / 2 + t })
      if (!clashes(room, c).length && !blocksDoor(room, c)) return c
    }
  }
  return settle(room, base)
}

/** point on the wall line of an opening, and the inward normal */
export function openingFrame(room: Room, o: Opening) {
  const c = o.at
  if (o.side === 'n') return { x: c, z: 0, nx: 0, nz: 1, tx: 1, tz: 0 }
  if (o.side === 's') return { x: c, z: room.d, nx: 0, nz: -1, tx: 1, tz: 0 }
  if (o.side === 'w') return { x: 0, z: c, nx: 1, nz: 0, tx: 0, tz: 1 }
  return { x: room.w, z: c, nx: -1, nz: 0, tx: 0, tz: 1 }
}
export function blocksDoor(room: Room, i: Item): boolean {
  if (i.kind === 'wallshelf' && i.h > 2.05) return false
  const f = openingFrame(room, room.door), q = rectOf(i), hw = room.door.w / 2
  const x0 = Math.min(f.x - f.tx * hw, f.x + f.tx * hw + f.nx * 0.7), x1 = Math.max(f.x + f.tx * hw, f.x - f.tx * hw + f.nx * 0.7)
  const z0 = Math.min(f.z - f.tz * hw, f.z + f.tz * hw + f.nz * 0.7), z1 = Math.max(f.z + f.tz * hw, f.z - f.tz * hw + f.nz * 0.7)
  return q.x0 < x1 && q.x1 > x0 && q.z0 < z1 && q.z1 > z0
}
export function fitRoom(room: Room): Room {
  const w = clamp(room.w, 1.8, 8), d = clamp(room.d, 1.8, 8), h = clamp(room.h, 2.2, 3.5)
  const fit = <O extends Opening>(o: O): O => { const L = o.side === 'n' || o.side === 's' ? w : d; const ow = clamp(o.w, 0.6, L - 0.2); return { ...o, w: ow, at: clamp(o.at, ow / 2 + 0.05, L - ow / 2 - 0.05) } }
  const next: Room = { ...room, w, d, h, door: fit(room.door), window: fit(room.window) }
  next.items = room.items.map(i => { const s = KINDS[i.kind]; return settle(next, { ...i, w: clamp(i.w, s.min[0], s.max[0]), d: clamp(i.d, s.min[1], s.max[1]), h: clamp(i.h, s.min[2], Math.min(s.max[2], h - 0.05)) }) })
  return next
}

const it = (id: string, kind: Kind, x: number, z: number, r: 0 | 1 | 2 | 3, o: Partial<Item> = {}): Item => {
  const s = KINDS[kind]
  return { id, kind, x, z, r, w: s.size[0], d: s.size[1], h: s.size[2], load: s.load, stow: 'even', top: s.top, anchored: false, ...o }
}
export type RoomName = 'bedroom' | 'kids' | 'studio' | 'empty'
/** Example rooms. Dimensions are typical, not a measured home. */
export function exampleRoom(name: RoomName = 'bedroom'): Room {
  if (name === 'empty') return { w: 3.4, d: 4.6, h: 2.6, door: { side: 's', at: 0.7, w: 0.8, swing: 'in' }, window: { side: 'n', at: 1.7, w: 1.4 }, items: [] }
  if (name === 'kids') return fitRoom({
    w: 3.6, d: 3.9, h: 2.5, door: { side: 'e', at: 3.3, w: 0.8, swing: 'in' }, window: { side: 'n', at: 1.8, w: 1.5 },
    items: [
      it('bed1', 'bed', 0.5, 1.1, 0, { w: 0.9, d: 1.9, h: 0.45 }), it('bed2', 'bed', 3.1, 1.1, 0, { w: 0.9, d: 1.9, h: 0.45 }), it('chest1', 'chest', 1.8, 0.25, 0, { top: 'lamp', h: 0.8, w: 1.0 }),
      it('bookcase1', 'bookcase', 0.2, 2.65, 3, { stow: 'high', w: 1.0 }), it('wardrobe1', 'wardrobe', 1.55, 3.6, 2, { w: 1.0, d: 0.5, h: 2.0 }), it('wallshelf1', 'wallshelf', 3.48, 1.1, 1, { w: 1.0 }),
    ],
  })
  if (name === 'studio') return fitRoom({
    w: 5.2, d: 4.4, h: 2.7, door: { side: 's', at: 0.75, w: 0.85, swing: 'in' }, window: { side: 'e', at: 1.6, w: 1.8 },
    items: [
      it('sofa1', 'sofa', 2.9, 0.5, 0), it('wallshelf1', 'wallshelf', 2.9, 0.12, 0, { w: 1.2 }), it('bookcase1', 'bookcase', 1.35, 0.2, 0, { stow: 'high' }),
      it('wardrobe1', 'wardrobe', 0.3, 1.6, 3), it('fridge1', 'fridge', 1.7, 4.0, 2), it('desk1', 'desk', 4.85, 3.4, 1), it('tvunit1', 'tvunit', 3.2, 4.15, 2),
    ],
  })
  return fitRoom({
    w: 3.4, d: 4.6, h: 2.6, door: { side: 's', at: 2.8, w: 0.8, swing: 'in' }, window: { side: 'n', at: 2.1, w: 1.4 },
    items: [
      it('bed1', 'bed', 2.55, 1.3, 1, { w: 1.4 }), it('wardrobe1', 'wardrobe', 0.32, 1.45, 3, { w: 1.6 }), it('bookcase1', 'bookcase', 0.2, 2.95, 3, { stow: 'high', top: 'boxes' }),
      it('wallshelf1', 'wallshelf', 3.28, 1.3, 1), it('chest1', 'chest', 1.0, 4.35, 2), it('nightstand1', 'nightstand', 3.18, 2.3, 1),
    ],
  })
}
