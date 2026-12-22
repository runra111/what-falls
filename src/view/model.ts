/** The scale model: meshes for one room, posed from the start position or from a recorded shake. */
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { buildBodies, type Body } from '../core/bodies.ts'
import { openingFrame, type Item, type Room, type Side } from '../core/room.ts'
import { CELL, gridOf, startPose, TOPPLE, type RunResult, type Trajectory } from '../core/simulate.ts'
import { rng } from '../core/stats.ts'

export const RED = '#ff4a1c'
const CARD = '#f4f3ee', BIRCH = '#dfc9a4', PALE = '#e9e4d8', INK = '#12302a', LINEN = '#c9d6d2'
const BOOKS = ['#efece2', '#c6d2cb', '#8fa89d', '#4d6f63', '#d9c493', '#27473e', '#b9b29f']
const WALL = 0.07, STUB = 0.1

type Part = { g: THREE.BufferGeometry; c: string }
const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: string, r = 0.008): Part => {
  const g = r && Math.min(w, h, d) > r * 2.5 ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d).toNonIndexed()
  g.translate(x, y, z); return { g, c }
}
function merge(parts: Part[]) {
  const col = new THREE.Color(), gs = parts.map(({ g, c }) => {
    const q = g.index ? g.toNonIndexed() : g; q.deleteAttribute('uv'); col.set(c)
    const n = q.getAttribute('position').count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b], i * 3)
    q.setAttribute('color', new THREE.BufferAttribute(a, 3)); return q
  })
  return mergeGeometries(gs)
}
/** what each piece looks like, drawn around the centre of its simulated box */
function furniture(b: Body, i: Item): Part[] {
  const [hx, hy, hz] = b.half, w = i.w, h = i.h, d = i.d, z1 = hz, p: Part[] = [], add = (...a: Parameters<typeof box>) => p.push(box(...a))
  const knob = (x: number, y: number) => add(0.012, 0.1, 0.014, x, y, z1 + 0.006, INK, 0)
  if (i.kind === 'bed') {
    add(w, h * 0.5, d, 0, -hy + h * 0.25 + 0.02, 0, BIRCH); add(w - 0.04, h * 0.46, d - 0.04, 0, hy - h * 0.23, 0, CARD, 0.05); add(w, 0.34, 0.04, 0, hy + 0.1, -hz + 0.02, BIRCH)
    const n = w > 1.25 ? 2 : 1, pw = Math.min(0.62, (w - 0.14) / n); for (let k = 0; k < n; k++) add(pw - 0.04, 0.11, 0.38, (k - (n - 1) / 2) * pw, hy + 0.045, -hz + 0.3, '#ffffff', 0.05)
    add(w + 0.02, 0.07, d * 0.66, 0, hy + 0.012, hz - d * 0.33 + 0.005, LINEN, 0.03); add(w + 0.025, 0.03, 0.2, 0, hy + 0.05, hz - d * 0.6, '#ffffff', 0.012)
  } else if (i.kind === 'sofa') {
    add(w, h * 0.75, d, 0, -h * 0.1, 0, LINEN, 0.03); add(w, 0.42, 0.2, 0, hy + 0.14, -hz + 0.1, LINEN, 0.06)
    for (const s of [-1, 1]) { add(0.16, 0.22, d, s * (hx - 0.08), hy + 0.06, 0, LINEN, 0.05); add((w - 0.36) / 2, 0.13, d - 0.24, s * (w - 0.36) / 4, hy - 0.02, 0.1, '#dbe5e1', 0.04) }
  } else if (i.kind === 'wardrobe' || i.kind === 'fridge') {
    const f = i.kind === 'fridge', c = f ? '#e8ecea' : PALE; add(w, h, d - 0.02, 0, 0, -0.01, c, f ? 0.02 : 0.008)
    if (f) { add(w - 0.01, h * 0.64, 0.03, 0, h * 0.17, z1 - 0.008, '#f3f6f4', 0.012); add(w - 0.01, h * 0.33, 0.03, 0, -h * 0.325, z1 - 0.008, '#f3f6f4', 0.012); knob(-hx + 0.05, -h * 0.07); knob(-hx + 0.05, -h * 0.23) }
    else { const n = Math.max(2, Math.round(w / 0.5)), q = w / n; for (let k = 0; k < n; k++) { add(q - 0.008, h - 0.09, 0.02, -hx + q * (k + 0.5), 0.03, z1 - 0.008, CARD, 0.004); knob(-hx + q * (k + (k % 2 ? 0.08 : 0.92)), 0) } }
  } else if (i.kind === 'chest' || i.kind === 'tvunit' || i.kind === 'nightstand') {
    add(w, h, d - 0.02, 0, 0, -0.01, BIRCH); const cols = i.kind === 'tvunit' ? Math.max(2, Math.round(w / 0.5)) : 1, rows = i.kind === 'tvunit' ? 1 : Math.max(1, Math.round(h / 0.24)), q = w / cols, v = (h - 0.05) / rows
    for (let a = 0; a < cols; a++) for (let k = 0; k < rows; k++) { add(q - 0.012, v - 0.012, 0.02, -hx + q * (a + 0.5), -hy + 0.04 + v * (k + 0.5), z1 - 0.008, PALE, 0.004); add(0.1, 0.012, 0.014, -hx + q * (a + 0.5), -hy + 0.04 + v * (k + 0.5), z1 + 0.006, INK, 0) }
  } else for (const s of b.shapes) add(2 * s.hx, 2 * s.hy, 2 * s.hz, s.x, s.y, s.z, i.kind === 'bookcase' ? BIRCH : i.kind === 'desk' ? BIRCH : PALE, 0.003)
  return p
}
function thing(b: Body): Part[] {
  const [hx, hy, hz] = b.half
  if (b.look === 'books') { // one simulated block is drawn as the row of books it stands for
    const r = rng(Math.floor(b.tint * 1e9)), out: Part[] = []; let x = -hx
    while (x < hx - 0.004) { const w = Math.min(hx - x, 0.018 + 0.03 * r()), h = 2 * hy * (0.8 + 0.2 * r()), d = 2 * hz * (0.78 + 0.22 * r()); out.push(box(Math.max(0.004, w - 0.002), h, d, x + w / 2, -hy + h / 2, -hz + d / 2, BOOKS[Math.floor(r() * BOOKS.length)], 0)); x += w }
    return out
  }
  if (b.look === 'box') return [box(2 * hx, 2 * hy, 2 * hz, 0, 0, 0, '#d8bd8f', 0.006), box(0.05, 2 * hy + 0.003, 2 * hz + 0.003, 0, 0, 0, '#efe6d2', 0)]
  if (b.look === 'tv') return b.shapes.map((s, k) => box(2 * s.hx, 2 * s.hy, 2 * s.hz, s.x, s.y, s.z, k ? '#40534d' : '#1b2d28', k ? 0 : 0.006))
  if (b.look === 'lamp') { const c = new THREE.CylinderGeometry(0.075, 0.105, 0.18, 24, 1).toNonIndexed(); c.translate(0, 0.12, 0); return [{ g: c, c: '#ffffff' }, ...b.shapes.slice(0, 2).map(s => box(2 * s.hx, 2 * s.hy, 2 * s.hz, s.x, s.y, s.z, '#4d6f63', 0))] }
  const v = new THREE.LatheGeometry([[0.001, 0], [0.045, 0], [0.066, 0.1], [0.05, 0.2], [0.028, 0.26], [0.04, 0.32], [0.034, 0.32], [0.022, 0.26]].map(([r, y]) => new THREE.Vector2(r, y - 0.16)), 28).toNonIndexed()
  return [{ g: v, c: '#8fa89d' }]
}

interface Piece { mesh: THREE.Mesh; fall: { value: number }; body: Body }
/** colour uniform: fallen things turn red */
function material(fall: { value: number }) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 })
  m.onBeforeCompile = s => { s.uniforms.uFall = fall; s.uniforms.uRed = { value: new THREE.Color(RED) }; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uFall; uniform vec3 uRed;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, uRed * (0.72 + 0.5 * dot(diffuseColor.rgb, vec3(0.333))), uFall);') }
  m.customProgramCacheKey = () => 'fall'; return m
}
const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t) }

export class RoomModel {
  readonly group = new THREE.Group()
  readonly room: Room
  readonly bodies: Body[]
  readonly pieces: Piece[] = []
  private walls: { side: Side; full: THREE.Object3D; stub: THREE.Object3D }[] = []
  private traces: { mesh: THREE.Mesh; frames: number[] }[] = []
  private extra = new THREE.Group()
  private heat: THREE.Mesh[] = []
  private brackets: THREE.Mesh[] = []

  constructor(room: Room) {
    this.room = room; this.bodies = buildBodies(room)
    const items = new Map(room.items.map(i => [i.id, i]))
    this.shell()
    for (const b of this.bodies) {
      const fall = { value: 0 }, mesh = new THREE.Mesh(merge(b.furniture ? furniture(b, items.get(b.item)!) : thing(b)), material(fall))
      mesh.castShadow = mesh.receiveShadow = true; mesh.userData.item = b.item; this.group.add(mesh); this.pieces.push({ mesh, fall, body: b })
      const it = items.get(b.item)!
      if (b.furniture && it.anchored) for (const s of [-0.76, 0.76]) { const k = new THREE.Mesh(merge([box(0.05, 0.012, 0.14, s * b.half[0], b.half[1] + 0.006, -b.half[2] + 0.05, INK, 0), box(0.05, 0.16, 0.012, s * b.half[0], b.half[1] + 0.08, -b.half[2] - 0.006, INK, 0)]), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 })); k.castShadow = true; k.userData.item = b.item; mesh.add(k); this.brackets.push(k) }
    }
    this.group.add(this.extra); this.reset()
  }
  private shell() {
    const { w, d, h } = this.room, slab = new THREE.Mesh(merge([box(w + 2 * WALL, 0.05, d + 2 * WALL, w / 2, -0.025, d / 2, CARD, 0.004)]), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }))
    slab.receiveShadow = slab.castShadow = true; this.group.add(slab)
    // floorboards: a slightly darker sheet with fine joints
    const boards: Part[] = [], n = Math.round(w / 0.16); for (let k = 0; k < n; k++) boards.push(box(w / n - 0.003, 0.004, d, w / n * (k + 0.5), 0, d / 2, k % 3 === 1 ? '#e4dccb' : '#e8e1d2', 0))
    const fl = new THREE.Mesh(merge(boards), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })); fl.receiveShadow = true; fl.position.y = -0.001; this.group.add(fl)
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 })
    for (const side of ['n', 'e', 's', 'w'] as Side[]) {
      const L = side === 'n' || side === 's' ? w : d, holes = [{ o: this.room.window, y0: Math.min(0.85, h * 0.35), y1: h - 0.35, win: true }, { o: this.room.door, y0: 0, y1: 2.05, win: false }].filter(q => q.o.side === side).sort((a, b) => a.o.at - b.o.at)
      const build = (H: number) => {
        const p: Part[] = [], put = (a: number, b: number, y0: number, y1: number, c = CARD, t = WALL) => { if (b - a < 0.002 || y1 - y0 < 0.002) return; const m = (a + b) / 2, q = b - a, y = (y0 + y1) / 2, v = y1 - y0
          if (side === 'n') p.push(box(q, v, t, m, y, -WALL / 2, c, 0)); if (side === 's') p.push(box(q, v, t, m, y, d + WALL / 2, c, 0)); if (side === 'w') p.push(box(t, v, q, -WALL / 2, y, m, c, 0)); if (side === 'e') p.push(box(t, v, q, w + WALL / 2, y, m, c, 0)) }
        let x = side === 'n' || side === 's' ? -WALL : 0; const end = side === 'n' || side === 's' ? L + WALL : L
        for (const q of holes) {
          const a = Math.max(x, q.o.at - q.o.w / 2), b = q.o.at + q.o.w / 2; put(x, a, 0, H); if (q.win) put(a, b, 0, Math.min(H, q.y0)); if (H > q.y1) put(a, b, q.y1, H)
          if (q.win && H > q.y1) { put(a, b, q.y0, q.y0 + 0.04, '#ffffff', 0.1); for (const s of [a, (a + b) / 2 - 0.02, b - 0.04]) put(s, s + 0.04, q.y0, q.y1, '#ffffff', 0.04); put(a, b, q.y1 - 0.04, q.y1, '#ffffff', 0.04) }
          x = b
        }
        put(x, end, 0, H); const m = new THREE.Mesh(merge(p), mat); m.castShadow = m.receiveShadow = true; return m
      }
      const full = build(h), stub = build(STUB); this.group.add(full, stub); this.walls.push({ side, full, stub })
    }
    // the door leaf, standing ajar the way it opens
    const f = openingFrame(this.room, this.room.door), W = this.room.door.w, sgn = this.room.door.swing === 'in' ? 1 : -1, a = 62 * Math.PI / 180, hx = f.x - f.tx * W / 2, hz = f.z - f.tz * W / 2
    const dx = f.tx * Math.cos(a) + sgn * f.nx * Math.sin(a), dz = f.tz * Math.cos(a) + sgn * f.nz * Math.sin(a), leaf = new THREE.Mesh(merge([box(W - 0.03, 2.0, 0.035, W / 2, 1.01, 0, '#ffffff', 0.004), box(0.1, 0.02, 0.08, W - 0.1, 1, 0, INK, 0)]), mat)
    leaf.position.set(hx, 0, hz); leaf.rotation.y = Math.atan2(-dz, dx); leaf.castShadow = leaf.receiveShadow = true; leaf.name = 'leaf'; this.group.add(leaf)
  }
  /** walls between the viewer and the room are cut down to a low kerb */
  cut(dir: THREE.Vector3): boolean {
    let changed = false
    for (const q of this.walls) {
      const n = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] }[q.side], near = n[0] * dir.x + n[1] * dir.z > (q.full.visible ? 0.12 : 0.02)
      if (q.full.visible === near) { q.full.visible = !near; q.stub.visible = near; changed = true }
      if (q.side === this.room.door.side) { const leaf = this.group.getObjectByName('leaf')!; leaf.scale.y = near ? 0.05 : 1 }
    }
    return changed
  }
  private put(k: number, x: number, y: number, z: number, qx: number, qy: number, qz: number, qw: number) {
    const { mesh, body, fall } = this.pieces[k]; mesh.position.set(x, y, z); mesh.quaternion.set(qx, qy, qz, qw).normalize()
    if (body.fixed) return
    const tilt = Math.acos(Math.min(1, Math.max(-1, 1 - 2 * (qx * qx + qz * qz))))
    fall.value = body.furniture ? smooth(TOPPLE * 0.45, TOPPLE * 1.2, tilt) : smooth(0.06, 0.34, body.p[1] - y)
  }
  reset() { this.bodies.forEach((b, k) => { const p = startPose(b); this.put(k, p.x, p.y, p.z, p.qx, p.qy, p.qz, p.qw) }); for (const b of this.brackets) b.visible = true; this.group.position.set(0, 0, 0); this.trace(0) }
  /** pose everything at time t of a recorded shake */
  pose(tr: Trajectory, t: number) {
    const f = Math.min(tr.frames - 1.001, Math.max(0, t * tr.fps)), i = Math.floor(f), u = f - i, n = tr.bodies, D = tr.data
    for (let k = 0; k < n; k++) {
      const a = (i * n + k) * 7, b = a + n * 7, s = D[a + 3] * D[b + 3] + D[a + 4] * D[b + 4] + D[a + 5] * D[b + 5] + D[a + 6] * D[b + 6] < 0 ? -1 : 1, m = (o: number, g = 1) => D[a + o] * (1 - u) + g * D[b + o] * u
      this.put(k, m(0), m(1), m(2), m(3, s), m(4, s), m(5, s), m(6, s))
    }
    for (const b of this.brackets) { const at = tr.broke[b.userData.item]; b.visible = at === undefined || t < at }
    this.trace(i)
  }
  private trace(frame: number) { for (const t of this.traces) { let k = 0; while (k < t.frames.length && t.frames[k] <= frame) k++; t.mesh.geometry.setDrawRange(0, Math.max(0, k - 1) * 30) ; t.mesh.visible = k > 1 } }
  /** red paths of everything that fell, and outlines of where it stood */
  setTraces(r: RunResult | null) {
    for (const c of [...this.extra.children]) { this.extra.remove(c); (c as THREE.Mesh).geometry?.dispose() } this.traces = []
    const tr = r?.traj; if (!r || !tr) return
    const mat = new THREE.MeshBasicMaterial({ color: RED }), line = new THREE.LineBasicMaterial({ color: RED, transparent: true, opacity: 0.75 })
    for (const l of r.landed) {
      const b = this.bodies[l.body], pts: THREE.Vector3[] = [], frames: number[] = [], top = b.furniture ? b.half[1] : 0, q = new THREE.Quaternion(), last = new THREE.Vector3(1e9, 0, 0)
      for (let f = 0; f < tr.frames; f++) {
        const o = (f * tr.bodies + l.body) * 7, D = tr.data; q.set(D[o + 3], D[o + 4], D[o + 5], D[o + 6]); const p = new THREE.Vector3(0, top, 0).applyQuaternion(q).add(new THREE.Vector3(D[o], D[o + 1], D[o + 2]))
        if (p.distanceTo(last) > 0.025) { pts.push(p); frames.push(f); last.copy(p) }
      }
      if (pts.length > 2) { const m = new THREE.Mesh(tube(pts, b.furniture ? 0.007 : 0.0045), mat); m.frustumCulled = false; this.extra.add(m); this.traces.push({ mesh: m, frames }) }
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(2 * b.half[0], 2 * b.half[1], 2 * b.half[2])), line); e.position.set(...b.p); e.rotation.y = b.yaw; if (b.furniture) this.extra.add(e)
    }
  }
  /** print how often each square is hit: the bigger the square, the more often */
  setHeat(heat: Uint16Array | null, n: number) {
    for (const h of this.heat) { this.group.remove(h); h.geometry.dispose(); const m = h.material as THREE.MeshBasicMaterial; m.map?.dispose(); m.dispose() } this.heat = []
    if (!heat || !n) return
    const { nx, nz } = gridOf(this.room), q = 20, c = document.createElement('canvas'); c.width = nx * q; c.height = nz * q
    const g = c.getContext('2d')!; g.fillStyle = RED
    heat.forEach((v, k) => { if (!v) return; const s = Math.max(3, q * 0.94 * Math.sqrt(v / n)), x = (k % nx + 0.5) * q, y = (Math.floor(k / nx) + 0.5) * q; g.fillRect(x - s / 2, y - s / 2, s, s) })
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8
    const W = nx * CELL, D = nz * CELL, sheet = (x0: number, z0: number, x1: number, z1: number, y: number) => {
      const geo = new THREE.PlaneGeometry(x1 - x0, z1 - z0); geo.rotateX(-Math.PI / 2); geo.translate((x0 + x1) / 2, y, (z0 + z1) / 2)
      const p = geo.getAttribute('position'), uv = geo.getAttribute('uv'); for (let k = 0; k < p.count; k++) uv.setXY(k, p.getX(k) / W, 1 - p.getZ(k) / D)
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 })); m.receiveShadow = true; this.group.add(m); this.heat.push(m)
    }
    sheet(0, 0, this.room.w, this.room.d, 0.004)
    for (const p of this.pieces) if (p.body.furniture && this.room.items.find(i => i.id === p.body.item)!.kind === 'bed') { const b = new THREE.Box3().setFromObject(p.mesh); sheet(b.min.x, b.min.z, b.max.x, b.max.z, 2 * p.body.half[1] + 0.052) }
  }
  dispose() { this.group.traverse(o => { const m = o as THREE.Mesh; m.geometry?.dispose(); const a = m.material as THREE.Material | undefined; a?.dispose() }) }
}
/** a five-sided tube without caps; 30 vertices for every step, so it can be revealed step by step */
function tube(p: THREE.Vector3[], r: number) {
  const out: number[] = [], ring = (i: number) => { const t = p[Math.min(p.length - 1, i + 1)].clone().sub(p[Math.max(0, i - 1)]).normalize(), a = new THREE.Vector3(0, 1, 0).cross(t); if (a.lengthSq() < 1e-4) a.set(1, 0, 0); a.normalize(); const b = t.clone().cross(a); return Array.from({ length: 5 }, (_, k) => p[i].clone().addScaledVector(a, r * Math.cos(k * 1.2566)).addScaledVector(b, r * Math.sin(k * 1.2566))) }
  let A = ring(0)
  for (let i = 1; i < p.length; i++) { const B = ring(i); for (let k = 0; k < 5; k++) { const j = (k + 1) % 5; for (const v of [A[k], B[k], A[j], A[j], B[k], B[j]]) out.push(v.x, v.y, v.z) } A = B }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); return g
}
