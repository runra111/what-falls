/**
 * The stage: a cutting mat under one or two scale models, lit by a window and a bright sky.
 * While something moves, each frame is drawn once. When everything is still, frames with slightly moved lights and
 * camera are averaged, so shadows and edges settle into soft, clean ones.
 */
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { Item, Room } from '../core/room.ts'
import { length, type Units } from '../units.ts'
import { RoomModel } from './model.ts'

export const MAT = '#1c6350'
const LINE = '#7fc0a6', SAMPLES = 72, GAP = 1.1
export interface Insets { left: number; right: number; top: number; bottom: number }

export class Stage {
  readonly el: HTMLCanvasElement
  readonly models: RoomModel[] = []
  onFrame: (() => void) | null = null
  onPick: ((id: string | null) => void) | null = null
  onDrag: ((id: string, x: number, z: number, done: boolean) => void) | null = null
  editable = true
  private gl: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private cam = new THREE.PerspectiveCamera(26, 1, 0.5, 60)
  private ctl: OrbitControls
  private key: THREE.DirectionalLight
  private fills: THREE.DirectionalLight[] = []
  private rt: THREE.WebGLRenderTarget
  private acc: THREE.WebGLRenderTarget
  private quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private n = 0
  private busy = 0
  private queued = false
  private mat: THREE.Mesh
  private print = new THREE.Group()
  private mark: THREE.Group | null = null
  private inset: Insets = { left: 0, right: 0, top: 0, bottom: 0 }
  private size = { w: 1, h: 1 }
  private centre = new THREE.Vector3()
  private units: Units = 'metric'
  private touched = false

  static supported() { try { const c = document.createElement('canvas'); return !!c.getContext('webgl2') } catch { return false } }

  constructor(el: HTMLCanvasElement) {
    this.el = el
    this.gl = new THREE.WebGLRenderer({ canvas: el, antialias: false, powerPreference: 'high-performance' })
    this.gl.shadowMap.enabled = true; this.gl.shadowMap.type = THREE.PCFShadowMap; this.gl.autoClear = true
    this.scene.background = new THREE.Color(MAT)
    this.key = this.light(1.95, 2048, 3); this.fills = [0, 1, 2].map(() => this.light(0.56, 1024, 6))
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#cfe0d6', 0.85), this.print)
    this.mat = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshLambertMaterial({ color: new THREE.Color().setScalar(0.884) })); // so the lit mat matches the page's green
    this.mat.rotation.x = -Math.PI / 2; this.mat.position.y = -0.05; this.mat.receiveShadow = true; this.scene.add(this.mat)
    const opt = { type: THREE.HalfFloatType, depthBuffer: true } as const
    this.rt = new THREE.WebGLRenderTarget(4, 4, { ...opt, samples: 4 }); this.acc = new THREE.WebGLRenderTarget(4, 4, { type: THREE.FloatType, depthBuffer: false })
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: { tx: { value: null }, a: { value: 1 }, out_: { value: 0 } }, transparent: true, depthTest: false, depthWrite: false, vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: `varying vec2 v;uniform sampler2D tx;uniform float a;uniform float out_;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
void main(){vec3 c=texture2D(tx,v).rgb;if(out_>.5){c=mix(c,1.-exp(-(c-.72)/.28)*.28,step(.72,c));vec3 lo=c*12.92,hi=1.055*pow(max(c,vec3(0.)),vec3(1./2.4))-.055;c=mix(hi,lo,step(c,vec3(.0031308)));c+=(h(gl_FragCoord.xy)-.5)/255.;}gl_FragColor=vec4(c,a);}` })); this.quad.frustumCulled = false
    this.ctl = new OrbitControls(this.cam, el); this.ctl.enableDamping = false; this.ctl.minPolarAngle = 0.02; this.ctl.maxPolarAngle = 1.32; this.ctl.minDistance = 4; this.ctl.maxDistance = 34; this.ctl.zoomSpeed = 0.6
    this.ctl.addEventListener('change', () => this.wake()); this.ctl.addEventListener('start', () => { this.touched = true })
    this.pointer(); new ResizeObserver(() => this.resize()).observe(el.parentElement!); this.resize()
  }
  private light(i: number, map: number, soft: number) {
    const l = new THREE.DirectionalLight('#ffffff', i); l.castShadow = true; l.shadow.mapSize.set(map, map); l.shadow.bias = -0.0006; l.shadow.normalBias = 0.012; l.shadow.radius = soft
    this.scene.add(l, l.target); return l
  }
  /** redraw; k frames of motion quality before settling */
  wake(k = 1) { this.n = 0; this.busy = Math.max(this.busy, k); if (!this.queued) { this.queued = true; requestAnimationFrame(this.tick) } }
  private tick = () => {
    this.queued = false; this.onFrame?.()
    if (this.busy > 0) { this.busy--; this.n = 0 }
    this.draw(); if (!this.queued && (this.n < SAMPLES || this.busy > 0)) { this.queued = true; requestAnimationFrame(this.tick) }
  }
  get settled() { return this.n >= SAMPLES }
  private draw() {
    const dir = this.cam.position.clone().sub(this.ctl.target).normalize(); for (const m of this.models) if (m.cut(dir)) this.n = 0
    const k = this.n, u = (b: number) => { let f = 1, r = 0, i = k + 1; while (i) { f /= b; r += f * (i % b); i = Math.floor(i / b) } return r }, still = k > 0
    const c = this.centre, R = this.reach, place = (l: THREE.DirectionalLight, az: number, alt: number) => { l.target.position.copy(c); l.position.set(c.x + Math.cos(az) * Math.cos(alt) * 20, 20 * Math.sin(alt), c.z + Math.sin(az) * Math.cos(alt) * 20); const s = l.shadow.camera; s.left = s.bottom = -R; s.right = s.top = R; s.near = 5; s.far = 36; s.updateProjectionMatrix(); l.target.updateMatrixWorld() }
    place(this.key, 0.95 + (still ? (u(2) - 0.5) * 0.13 : 0), 0.88 + (still ? (u(3) - 0.5) * 0.11 : 0))
    this.fills.forEach((l, i) => still ? place(l, 2 * Math.PI * ((u(5) + i / 3) % 1), Math.asin(Math.sqrt(0.1 + 0.9 * ((u(7) + i / 3) % 1)))) : place(l, [0.5, 2.6, 4.7][i], [0.9, 0.75, 1.1][i]))
    const { width: w, height: h } = this.rt, L = this.inset, dpr = w / this.size.w, ox = (L.right - L.left) / 2, oy = (L.bottom - L.top) / 2
    this.cam.setViewOffset(this.size.w, this.size.h, ox + (still ? (u(2) - 0.5) / dpr : 0), oy + (still ? (u(3) - 0.5) / dpr : 0), this.size.w, this.size.h)
    void h; this.gl.setRenderTarget(this.rt); this.gl.render(this.scene, this.cam)
    const q = this.quad.material; q.uniforms.tx.value = this.rt.texture; q.uniforms.a.value = 1 / (k + 1); q.uniforms.out_.value = 0
    this.gl.autoClear = false; this.gl.setRenderTarget(this.acc); this.gl.render(this.quad, this.flat)
    q.uniforms.tx.value = this.acc.texture; q.uniforms.a.value = 1; q.uniforms.out_.value = 1; this.gl.setRenderTarget(null); this.gl.render(this.quad, this.flat); this.gl.autoClear = true; this.n = k + 1
  }
  private get reach() { const m = this.models[0]; if (!m) return 5; return 0.62 * Math.hypot(m.room.w * this.models.length + (this.models.length > 1 ? GAP : 0), m.room.d, m.room.h) + 0.6 }
  resize() {
    const p = this.el.parentElement!, w = Math.max(1, p.clientWidth), h = Math.max(1, p.clientHeight), dpr = Math.min(window.devicePixelRatio || 1, w < 700 ? 2 : 1.75)
    this.size = { w, h }; this.gl.setPixelRatio(dpr); this.gl.setSize(w, h, false); this.rt.setSize(Math.round(w * dpr), Math.round(h * dpr)); this.acc.setSize(Math.round(w * dpr), Math.round(h * dpr)); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); if (!this.touched) this.frame(); this.wake(2)
  }
  setInset(i: Insets) { if (JSON.stringify(i) === JSON.stringify(this.inset)) return; this.inset = i; if (!this.touched) this.frame(); this.wake(2) }
  /** the free part of the stage, in pixels */
  get free() { return { w: this.size.w - this.inset.left - this.inset.right, h: this.size.h - this.inset.top - this.inset.bottom } }
  get stacked() { const f = this.free; return f.w < f.h * 1.15 }
  offsetOf(k: number) { const m = this.models[0].room; return k === 0 ? new THREE.Vector3() : this.stacked ? new THREE.Vector3(0, 0, m.d + GAP) : new THREE.Vector3(m.w + GAP, 0, 0) }

  /** show one room, or two side by side */
  show(rooms: Room[], units: Units, keepView = true) {
    const before = this.models.length; for (const m of this.models) { this.scene.remove(m.group); m.dispose() } this.models.length = 0
    rooms.forEach(r => { const m = new RoomModel(r); this.models.push(m); this.scene.add(m.group) })
    this.models.forEach((m, k) => { m.group.position.copy(this.offsetOf(k)) }); this.units = units; this.printMat()
    if (!keepView || before !== rooms.length) { this.touched = false; this.frame() }
    this.select(null); this.wake(2)
  }
  setUnits(u: Units) { this.units = u; this.printMat(); this.wake() }
  /** fit the models into the free part of the stage */
  frame() {
    if (!this.models.length) return
    const a = this.models[0].room, last = this.offsetOf(this.models.length - 1), W = last.x + a.w, D = last.z + a.d, H = a.h, c = this.centre.set(W / 2, 0, D / 2), f = this.free
    const narrow = f.w < 560, az = this.models.length > 1 ? 0.0 : narrow ? 0.42 : 0.5, pol = narrow ? 0.72 : this.models.length > 1 ? 0.78 : 0.86
    const dir = new THREE.Vector3(Math.sin(pol) * Math.sin(az), Math.cos(pol), Math.sin(pol) * Math.cos(az)), target = new THREE.Vector3(c.x, H * 0.3, c.z), v = new THREE.Vector3()
    let lo = 3, hi = 60; const tx = Math.tan(this.cam.fov / 2 * Math.PI / 180)
    for (let k = 0; k < 24; k++) {
      const dist = (lo + hi) / 2; this.cam.position.copy(target).addScaledVector(dir, dist); this.cam.lookAt(target); this.cam.updateMatrixWorld(); let ok = true
      for (let i = 0; i < 8; i++) { v.set(i & 1 ? W + 0.25 : -0.25, i & 2 ? H : -0.05, i & 4 ? D + 0.35 : -0.25).applyMatrix4(this.cam.matrixWorldInverse); if (v.z > -1) { ok = false; continue } const px = Math.abs(v.x / -v.z) / tx * this.size.h / 2, py = Math.abs(v.y / -v.z) / tx * this.size.h / 2; if (px > f.w / 2 - 14 || py > f.h / 2 - 10) ok = false }
      if (ok) hi = dist; else lo = dist
    }
    this.cam.position.copy(target).addScaledVector(dir, hi); this.ctl.target.copy(target); this.ctl.update(); this.wake(2)
  }
  /** the mat's printing: a real grid, and the room's size along two edges */
  private printMat() {
    const met = this.units === 'metric', tile = met ? 1 : 0.3048, sub = met ? 10 : 12, S = 640, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d')!
    g.fillStyle = MAT; g.fillRect(0, 0, S, S); g.strokeStyle = LINE
    for (let k = 0; k <= sub; k++) { const p = k * S / sub; g.globalAlpha = k % sub === 0 ? 0.62 : k % (sub / 2) === 0 ? 0.24 : 0.1; g.lineWidth = k % sub === 0 ? (met ? 7 : 12) : met ? 3 : 7; g.beginPath(); g.moveTo(p, 0); g.lineTo(p, S); g.moveTo(0, p); g.lineTo(S, p); g.stroke() }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(80 / tile, 80 / tile); t.offset.set(-40 / tile % 1, -40 / tile % 1); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16
    const m = this.mat.material as THREE.MeshLambertMaterial; m.map?.dispose(); m.map = t; m.needsUpdate = true
    for (const o of [...this.print.children]) { this.print.remove(o); const q = o as THREE.Mesh; q.geometry.dispose(); (q.material as THREE.MeshBasicMaterial).map?.dispose() }
    this.models.forEach((q, k) => { const o = this.offsetOf(k), r = q.room; this.label(length(r.w, this.units), r.w, o.x + r.w / 2, o.z + r.d + 0.3, 0); if (k === this.models.length - 1) this.label(length(r.d, this.units), r.d, o.x + r.w + 0.3, o.z + r.d / 2, Math.PI / 2) })
  }
  private label(text: string, L: number, x: number, z: number, rot: number) {
    const px = 200, c = document.createElement('canvas'), H = 0.26; c.width = Math.round(L * px); c.height = Math.round(H * px); const g = c.getContext('2d')!
    g.strokeStyle = g.fillStyle = '#eaf6f0'; g.font = `400 ${H * px * 0.72}px "Geologica Variable", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; const w = g.measureText(text).width / 2 + 16, y = c.height / 2, m = c.width / 2
    g.fillText(text, m, y + 2); g.lineWidth = 3; g.beginPath(); for (const [a, b] of [[2, m - w], [m + w, c.width - 2]]) { g.moveTo(a, y); g.lineTo(b, y) } g.moveTo(2, y - 14); g.lineTo(2, y + 14); g.moveTo(c.width - 2, y - 14); g.lineTo(c.width - 2, y + 14); g.stroke()
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; const p = new THREE.Mesh(new THREE.PlaneGeometry(L, H), new THREE.MeshBasicMaterial({ map: t, transparent: true })); p.rotation.set(-Math.PI / 2, 0, rot); p.position.set(x, -0.047, z); this.print.add(p)
  }
  /** the chosen piece gets a frame of solid bars, so it shows at any size and from any side */
  select(i: Item | null, bad = false) {
    if (this.mark) { this.scene.remove(this.mark); (this.mark.children[0] as THREE.Mesh).geometry.dispose(); this.mark = null }
    const p = i && this.models[0].pieces.find(q => q.body.item === i.id && q.body.furniture)
    if (p) {
      const h = p.body.half.map(v => v + 0.02), T = 0.022, g = new THREE.BoxGeometry(1, 1, 1), m = new THREE.MeshBasicMaterial({ color: bad ? '#ff4a1c' : '#0c2a22' }), box = new THREE.Group()
      for (let ax = 0; ax < 3; ax++) for (const a of [-1, 1]) for (const b of [-1, 1]) { const e = new THREE.Mesh(g, m), s = [T, T, T], c = [0, 0, 0], [u, v] = [0, 1, 2].filter(k => k !== ax); s[ax] = 2 * h[ax] + T; c[u] = a * h[u]; c[v] = b * h[v]; e.scale.fromArray(s); e.position.fromArray(c); box.add(e) }
      box.position.copy(p.mesh.position); box.quaternion.copy(p.mesh.quaternion); this.scene.add(box); this.mark = box
    }
    this.wake()
  }
  /** screen position of a point above a model, for HTML labels */
  project(k: number, x: number, y: number, z: number) { const o = this.models[k]?.group.position ?? this.offsetOf(k), v = new THREE.Vector3(o.x + x, o.y + y, o.z + z).project(this.cam); return { x: (v.x + 1) / 2 * this.size.w, y: (1 - v.y) / 2 * this.size.h } }
  /** the room slides on the mat by the recorded ground displacement, at true scale */
  slide(d: { x: number; y: number; z: number } | null) { this.models.forEach((m, k) => { m.group.position.copy(this.offsetOf(k)); if (d) m.group.position.add(new THREE.Vector3(d.x, Math.max(-0.04, d.y), d.z)) }) }

  private pointer() {
    const ray = new THREE.Raycaster(), at = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3()
    let drag: { id: string; dx: number; dz: number; moved: boolean } | null = null, down = { x: 0, y: 0 }
    const aim = (e: PointerEvent) => { const r = this.el.getBoundingClientRect(); at.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); ray.setFromCamera(at, this.cam) }
    const find = () => { const h = ray.intersectObjects(this.models[0]?.pieces.map(p => p.mesh) ?? [], true)[0]; return h ? { id: h.object.userData.item as string, p: h.point } : null }
    this.el.addEventListener('pointerdown', e => {
      down = { x: e.clientX, y: e.clientY }; if (!this.editable || e.button) return
      aim(e); const h = find(); if (!h) return
      const it = this.models[0].room.items.find(i => i.id === h.id)!; plane.constant = -h.p.y; drag = { id: h.id, dx: it.x - h.p.x, dz: it.z - h.p.z, moved: false }; this.ctl.enabled = false; this.el.setPointerCapture(e.pointerId); this.onPick?.(h.id)
    }, { capture: true })
    this.el.addEventListener('pointermove', e => {
      if (!drag) { if (this.editable && e.buttons === 0) { aim(e); this.el.style.cursor = find() ? 'grab' : '' } return }
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 3) drag.moved = true
      if (drag.moved) { this.el.style.cursor = 'grabbing'; aim(e); if (ray.ray.intersectPlane(plane, hit)) this.onDrag?.(drag.id, hit.x + drag.dx, hit.z + drag.dz, false) }
    })
    const up = (e: PointerEvent) => { if (drag) { const d = drag; drag = null; this.ctl.enabled = true; this.el.style.cursor = ''; if (d.moved) this.onDrag?.(d.id, NaN, NaN, true) } else if (this.editable && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4) this.onPick?.(null) }
    this.el.addEventListener('pointerup', up); this.el.addEventListener('pointercancel', up)
  }
  /** move one item while it is dragged, without rebuilding the model */
  nudge(i: Item, was: Item, bad: boolean) {
    const m = this.models[0]; for (const p of m.pieces) if (p.body.item === i.id) { p.mesh.position.x = p.body.p[0] + i.x - was.x; p.mesh.position.z = p.body.p[2] + i.z - was.z }
    this.select(i, bad)
  }
}
