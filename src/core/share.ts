/** A room as a short piece of text for the address bar, and back. Everything read back is checked and clamped. */
import { fitRoom, KIND_LIST, KINDS, type Item, type Room, type Side, type Stow, type Top } from './room.ts'

const SIDES: Side[] = ['n', 'e', 's', 'w'], STOWS: Stow[] = ['low', 'even', 'high'], TOPS: Top[] = ['none', 'boxes', 'tv', 'lamp', 'vase']
const cm = (v: number) => Math.round(v * 100)
export function encodeRoom(r: Room): string {
  const a = [1, cm(r.w), cm(r.d), cm(r.h), SIDES.indexOf(r.door.side), cm(r.door.at), cm(r.door.w), r.door.swing === 'in' ? 1 : 0, SIDES.indexOf(r.window.side), cm(r.window.at), cm(r.window.w)]
  const items = r.items.map(i => [KIND_LIST.indexOf(i.kind), cm(i.x), cm(i.z), i.r, cm(i.w), cm(i.d), cm(i.h), Math.round(i.load * 20), STOWS.indexOf(i.stow), TOPS.indexOf(i.top), i.anchored ? 1 : 0].join('.'))
  return [a.join('.'), ...items].join('_')
}
export function decodeRoom(s: string): Room | null {
  if (!/^[\d._-]{10,4000}$/.test(s)) return null
  const [head, ...rest] = s.split('_').map(p => p.split('.').map(Number))
  if (head[0] !== 1 || head.length !== 11 || rest.length > 24 || [head, ...rest].flat().some(v => !Number.isFinite(v))) return null
  const m = (v: number) => v / 100, side = (v: number) => SIDES[v] ?? 's', n: Record<string, number> = {}, items: Item[] = []
  for (const p of rest) {
    const kind = KIND_LIST[p[0]]; if (!kind || p.length !== 11) return null
    const k = KINDS[kind]; n[kind] = (n[kind] ?? 0) + 1; const top = TOPS[p[9]] ?? 'none'
    items.push({ id: kind + n[kind], kind, x: m(p[1]), z: m(p[2]), r: (((p[3] % 4) + 4) % 4) as Item['r'], w: m(p[4]), d: m(p[5]), h: m(p[6]), load: k.loadable ? Math.min(1, Math.max(0, p[7] / 20)) : 0, stow: k.stowable ? STOWS[p[8]] ?? 'even' : 'even', top: k.tops.includes(top) ? top : 'none', anchored: k.anchorable && p[10] === 1 })
  }
  return fitRoom({ w: m(head[1]), d: m(head[2]), h: m(head[3]), door: { side: side(head[4]), at: m(head[5]), w: m(head[6]), swing: head[7] ? 'in' : 'out' }, window: { side: side(head[8]), at: m(head[9]), w: m(head[10]) }, items })
}
