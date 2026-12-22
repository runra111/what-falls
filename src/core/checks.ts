/**
 * Checks of the physics against results that can be worked out without the engine:
 * a slender block that tips, rocks (Housner 1963) and slides, and a floor that really moves.
 * The same functions run in tests, in scripts/validate.ts and live on the "Checks" page.
 */
import RAPIER from '@dimforge/rapier3d-simd-compat'
import { sampler, type MotionLib } from './motion.ts'
import { G, STEP } from './simulate.ts'

type Acc = (t: number) => { x: number; y: number }
interface BlockOpt { b: number; h: number; mu?: number; step?: number; moving?: boolean }
/** a single block, width b along x, height h, on a floor */
function block({ b, h, mu = 1.2, step = STEP }: BlockOpt, moving = false) {
  const w = new RAPIER.World({ x: 0, y: -G, z: 0 }); w.timestep = step
  const floor = w.createRigidBody(moving ? RAPIER.RigidBodyDesc.kinematicVelocityBased() : RAPIER.RigidBodyDesc.fixed())
  w.createCollider(RAPIER.ColliderDesc.cuboid(6, 0.5, 3).setTranslation(0, -0.5, 0).setFriction(mu).setRestitution(0), floor)
  const rb = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, h / 2, 0).setCanSleep(false))
  w.createCollider(RAPIER.ColliderDesc.cuboid(b / 2, h / 2, 0.4).setDensity(200).setFriction(mu).setRestitution(0), rb)
  return { w, rb, floor }
}
const tiltOf = (rb: RAPIER.RigidBody) => { const q = rb.rotation(); return 2 * Math.atan2(q.z, q.w) }

/** smallest steady push, in g, that lifts the block's edge; theory: b/h */
export function tippingThreshold(b: number, h: number, step = STEP) {
  let lo = 0, hi = 2 * b / h
  for (let k = 0; k < 12; k++) {
    const m = (lo + hi) / 2, { w, rb } = block({ b, h, step }); let up = false
    for (let i = 0; i < 0.2 / step; i++) w.step()
    w.gravity = { x: m * G, y: -G, z: 0 }
    for (let i = 0; i < 3 / step && !up; i++) { w.step(); up = Math.abs(tiltOf(rb)) > 0.05 }
    w.free(); if (up) hi = m; else lo = m
  }
  return { engine: (lo + hi) / 2, theory: b / h }
}

/** let a tilted block go: time to the first impact and the size of the next swing */
export function freeRocking(b: number, h: number, start = 0.5, step = STEP) {
  const al = Math.atan(b / h), R = Math.hypot(b, h) / 2, p = Math.sqrt(3 * G / (4 * R)), th = al * start, { w, rb } = block({ b, h, step })
  const c = Math.cos(-th), s = Math.sin(-th)
  rb.setRotation({ x: 0, y: 0, z: Math.sin(-th / 2), w: Math.cos(th / 2) }, true)
  rb.setTranslation({ x: b / 2 - b / 2 * c - h / 2 * s, y: -b / 2 * s + h / 2 * c, z: 0 }, true)
  const trace: number[] = [], impacts: number[] = [], peaks: number[] = []; let prev = -th, big = 0
  for (let i = 1; i < 6 / step; i++) {
    w.step(); const a = tiltOf(rb); trace.push(a / al)
    if (a * prev < 0 && impacts.length < 6) { impacts.push(i * step); peaks.push(big); big = 0 }
    big = Math.max(big, Math.abs(a) / al); prev = a
  }
  w.free()
  const e = 1 - 1.5 * Math.sin(al) ** 2, swing = [start]; while (swing.length < 6) swing.push(1 - Math.sqrt(1 - e * e * (1 - (1 - swing[swing.length - 1]) ** 2)))
  return { firstImpact: impacts[0], firstImpactTheory: Math.acosh(1 / (1 - start)) / p, swings: peaks, swingsTheory: swing, trace, step }
}

/** a pushed block on ice: distance slid from speed v; theory v^2 / (2 mu g) */
export function sliding(mu: number, v: number, step = STEP) {
  const { w, rb } = block({ b: 0.6, h: 0.2, mu, step }); for (let i = 0; i < 20; i++) w.step()
  const x0 = rb.translation().x; rb.setLinvel({ x: v, y: 0, z: 0 }, true)
  for (let i = 0; i < 4 / step; i++) w.step()
  const d = rb.translation().x - x0; w.free(); return { engine: d, theory: v * v / (2 * mu * G) }
}

/** the block on a shaken floor, in the engine. moving = really move the floor; otherwise push the block instead */
export function shakenBlock(o: BlockOpt, acc: Acc, T: number) {
  const step = o.step ?? STEP, { w, rb, floor } = block(o, o.moving), trace: number[] = []; let fell = false, vx = 0, vy = 0
  for (let i = 0; i < T / step; i++) {
    const a = acc(i * step)
    if (o.moving) { vx += a.x * G * step; vy += a.y * G * step; floor.setLinvel({ x: vx, y: vy, z: 0 }, true) } else w.gravity = { x: -a.x * G, y: -(1 + a.y) * G, z: 0 }
    w.step(); const th = tiltOf(rb); trace.push(th); if (Math.abs(th) > 1) { fell = true; break }
  }
  w.free(); return { fell, trace }
}
/** the same block by integrating Housner's rocking equation, without the engine */
export function housner(b: number, h: number, acc: Acc, T: number, dt = 0.0005) {
  const al = Math.atan(b / h), R = Math.hypot(b, h) / 2, p2 = 3 * G / (4 * R), e = 1 - 1.5 * Math.sin(al) ** 2
  let th = 0, om = 0, peak = 0
  const f = (x: number, s: number, a: { x: number; y: number }) => -p2 * ((1 + a.y) * Math.sin(s * al - x) + a.x * Math.cos(s * al - x))
  let side = 0
  for (let i = 0; i < T / dt; i++) {
    const a = acc(i * dt)
    if (!side) { if (Math.abs(a.x) > (1 + a.y) * b / h) side = -Math.sign(a.x); else continue }
    const k1 = f(th, side, a), v = om + k1 * dt / 2, k2 = f(th + om * dt / 2, side, a)
    const nt = th + v * dt; om += k2 * dt
    if (nt * side < 0) { om *= e; th = 0; if (Math.abs(om) < 2e-3) { om = 0; side = 0 } else side = Math.sign(om) || side } else th = nt
    peak = Math.max(peak, Math.abs(th)); if (Math.abs(th) > 1) return { fell: true, peak }
  }
  return { fell: false, peak }
}

/** many blocks, many recordings, many sizes of shaking: does the engine say "falls" as often as Housner's equation? */
export function overturning(lib: MotionLib, sizes: [number, number][], pgas: number[], step = STEP) {
  const rows = pgas.map(pga => ({ pga, n: 0, engine: 0, theory: 0, agree: 0 }))
  for (const [b, h] of sizes) for (const r of lib.records.values()) for (const ch of [0, Math.PI / 2]) for (const row of rows) {
    const s = sampler(lib, { record: r.id, yaw: ch, scale: row.pga / r.pga }), acc: Acc = t => { const a = s.acc(t); return { x: a.x, y: a.y } }
    const A = shakenBlock({ b, h, step }, acc, s.duration + 1.5).fell, B = housner(b, h, acc, s.duration + 1.5).fell
    row.n++; if (A) row.engine++; if (B) row.theory++; if (A === B) row.agree++
  }
  return rows
}

/** Boxes dropped in a heap: with nothing pushing them, their total energy may only go down. Returns the largest rise and how much is left moving, as shares of the energy at the start. */
export function heapEnergy(n = 14, step = STEP, T = 8) {
  const w = new RAPIER.World({ x: 0, y: -G, z: 0 }); w.timestep = step; w.integrationParameters.numSolverIterations = 4
  w.createCollider(RAPIER.ColliderDesc.cuboid(6, 0.5, 6).setTranslation(0, -0.5, 0).setFriction(0.5).setRestitution(0.05))
  const bs = Array.from({ length: n }, (_, k) => {
    const [hx, hy, hz] = [0.1 + 0.05 * (k % 3), 0.1 + 0.04 * (k % 4), 0.12], rb = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0.13 * Math.sin(k * 2.4), 0.4 + 0.42 * k, 0.13 * Math.cos(k * 2.4)).setRotation({ x: 0, y: Math.sin(k), z: 0, w: Math.cos(k) }).setCanSleep(false))
    w.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setDensity(250).setFriction(0.5).setRestitution(0.05), rb); return { rb, h: [hx, hy, hz], m: 8 * hx * hy * hz * 250 }
  })
  const energy = () => bs.reduce((s, { rb, h, m }) => {
    const v = rb.linvel(), o = rb.angvel(), q = rb.rotation(), I = [h[1] ** 2 + h[2] ** 2, h[0] ** 2 + h[2] ** 2, h[0] ** 2 + h[1] ** 2].map(x => m * x / 3)
    const ax = [[1 - 2 * (q.y ** 2 + q.z ** 2), 2 * (q.x * q.y + q.z * q.w), 2 * (q.x * q.z - q.y * q.w)], [2 * (q.x * q.y - q.z * q.w), 1 - 2 * (q.x ** 2 + q.z ** 2), 2 * (q.y * q.z + q.x * q.w)], [2 * (q.x * q.z + q.y * q.w), 2 * (q.y * q.z - q.x * q.w), 1 - 2 * (q.x ** 2 + q.y ** 2)]]
    const k = 0.5 * m * (v.x ** 2 + v.y ** 2 + v.z ** 2) + ax.reduce((t, a, i) => t + 0.5 * I[i] * (a[0] * o.x + a[1] * o.y + a[2] * o.z) ** 2, 0); kin += k; return s + k + m * G * rb.translation().y
  }, 0)
  let kin = 0; const E0 = energy(); let low = E0, rise = 0
  for (let i = 0; i < T / step; i++) { w.step(); kin = 0; const E = energy(); rise = Math.max(rise, E - low); low = Math.min(low, E) }
  w.free(); return { rise: rise / E0, moving: kin / E0 }
}
