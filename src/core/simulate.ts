/**
 * One shake of one room. The simulation runs in the room's own frame: instead of moving the floor, every body feels
 * gravity minus the floor acceleration (d'Alembert). That is exact for a rigid room and is checked against a floor
 * that really moves in scripts/validate.ts.
 */
import RAPIER from '@dimforge/rapier3d-simd-compat'
import { buildBodies, type Body } from './bodies.ts'
import { axes, distPoly, footprint, obbHit, wayOut, type Footprint, type Obstacle, type Pose, type Pt } from './geometry.ts'
import { sampler, type MotionLib, type Shake } from './motion.ts'
import { front, type Room } from './room.ts'

export const G = 9.80665, STEP = 1 / 120, EVERY = 2
/** floor acceleration, g, too weak to start any movement (lowest friction 0.2, slimmest furniture b/h about 0.14) */
const QUIET = 0.05
/** energy above which a hit counts, joules: NATO AOP-39 ed. 3 and MIL-STD-2105D use 20 J for a hazardous fragment */
export const HIT_J = 20
export const CELL = 0.1
export const gridOf = (room: Pick<Room, 'w' | 'd'>) => ({ nx: Math.ceil(room.w / CELL - 1e-6), nz: Math.ceil(room.d / CELL - 1e-6) })
export const TOPPLE = 30 * Math.PI / 180
/** assumed strength of one wall bracket, newtons; varied by +-30 % between shakes */
export const BRACKET_N = 1000

export interface Hit { body: number; item: string; J: number; t: number }
export interface RunResult {
  shake: Shake
  /** largest tilt of each piece of furniture, radians */
  tilt: Record<string, number>
  toppled: string[]
  /** indices of loose things that dropped */
  fell: number[]
  hits: Hit[]
  blocked: boolean; blockers: string[]; path: Pt[]
  /** largest pull on one bracket, newtons */
  pull: Record<string, number>; broke: string[]
  /** where fallen things ended: body index and outline on the floor */
  landed: { body: number; item: string; poly: Pt[] }[]
  /** floor squares of CELL metres that something with at least HIT_J of energy passed over below head height: 1 = hit */
  swept: Uint8Array
  traj?: Trajectory
}
/** poses of every body, frame by frame: x y z qx qy qz qw */
export interface Trajectory { fps: number; frames: number; bodies: number; data: Float32Array; broke: Record<string, number> }

let ready: Promise<void> | null = null
export const initPhysics = () => (ready ??= RAPIER.init() as Promise<void>)

export const startPose = (b: Body): Pose => ({ x: b.p[0], y: b.p[1], z: b.p[2], qx: 0, qy: Math.sin(b.yaw / 2), qz: 0, qw: Math.cos(b.yaw / 2) })
/** where people lie: the beds, or the sofas when there is no bed */
export const restKind = (room: Room) => (room.items.some(i => i.kind === 'bed') ? 'bed' : 'sofa')
const restIds = (room: Room) => { const k = restKind(room); return new Set(room.items.filter(i => i.kind === k).map(i => i.id)) }
/** the way out as the room stands, before any shaking */
export function wayOutNow(room: Room) {
  const rest = restIds(room), obs: Obstacle[] = [], starts: Footprint[] = []
  for (const b of buildBodies(room)) if (b.furniture) { const fp = footprint(startPose(b), b.half); obs.push({ item: b.item, body: b.index, fp }); if (rest.has(b.item)) starts.push(fp) }
  return wayOut(room, obs, starts)
}
type V3 = { x: number; y: number; z: number }
const rotate = (q: RAPIER.Rotation, v: V3): V3 => {
  const tx = 2 * (q.y * v.z - q.z * v.y), ty = 2 * (q.z * v.x - q.x * v.z), tz = 2 * (q.x * v.y - q.y * v.x)
  return { x: v.x + q.w * tx + q.y * tz - q.z * ty, y: v.y + q.w * ty + q.z * tx - q.x * tz, z: v.z + q.w * tz + q.x * ty - q.y * tx }
}

export function runShake(room: Room, lib: MotionLib, shake: Shake, opt: { /** keep every n-th frame of 60 per second; 0 keeps none */ record?: number } = {}): RunResult {
  const bodies = buildBodies(room), world = new RAPIER.World({ x: 0, y: -G, z: 0 }), items = new Map(room.items.map(i => [i.id, i]))
  world.timestep = STEP; world.integrationParameters.numSolverIterations = 4
  const mt = shake.muThings, Rule = RAPIER.CoefficientCombineRule, f = shake.massF
  const wall = (hx: number, hy: number, hz: number, x: number, y: number, z: number, mu: number, rule: RAPIER.CoefficientCombineRule) =>
    world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(mu).setFrictionCombineRule(rule).setRestitution(0.05))
  wall(room.w / 2 + 1, 0.5, room.d / 2 + 1, room.w / 2, -0.5, room.d / 2, shake.muFloor / mt, Rule.Multiply) // the product is muFloor
  for (const [hx, hz, x, z] of [[room.w / 2 + 1, 0.5, room.w / 2, -0.5], [room.w / 2 + 1, 0.5, room.w / 2, room.d + 0.5], [0.5, room.d / 2, -0.5, room.d / 2], [0.5, room.d / 2, room.w + 0.5, room.d / 2]]) wall(hx, 3, hz, x, 3, z, 0.35, Rule.Min)
  const rbs = bodies.map(b => {
    const q = startPose(b), rb = world.createRigidBody((b.fixed ? RAPIER.RigidBodyDesc.fixed() : RAPIER.RigidBodyDesc.dynamic()).setTranslation(q.x, q.y, q.z).setRotation({ x: 0, y: q.qy, z: 0, w: q.qw }).setCanSleep(false))
    for (const s of b.shapes) world.createCollider(RAPIER.ColliderDesc.cuboid(s.hx, s.hy, s.hz).setTranslation(s.x, s.y, s.z).setMass(0).setFriction(mt).setRestitution(0.05), rb)
    if (!b.fixed) rb.setAdditionalMassProperties(b.mass * f, { x: 0, y: b.comY, z: 0 }, { x: b.inertia[0] * f, y: b.inertia[1] * f, z: b.inertia[2] * f }, { x: 0, y: 0, z: 0, w: 1 }, true)
    return rb
  })

  // wall brackets: stiff damped springs at the top of the back, which let go above their strength
  const brackets = bodies.filter(b => b.furniture && items.get(b.item)!.anchored).map(b => {
    const [hx, hy, hz] = b.half, meff = b.mass * f / 6, k = Math.min(4e5, meff * (0.35 / STEP) ** 2)
    return { item: b.item, rb: rbs[b.index], n: front(items.get(b.item)!.r), alive: true, peak: 0, limit: BRACKET_N * shake.anchorF, k, c: 0.5 * Math.sqrt(k * meff), pts: [-0.76, 0.76].map(s => ({ l: { x: s * hx, y: hy - 0.03, z: -hz }, w: null as V3 | null })) }
  })

  const rest = restIds(room), beds = bodies.filter(b => b.furniture && rest.has(b.item)), m = sampler(lib, shake)
  const steps = Math.round((m.duration + 1.5) / STEP / EVERY) * EVERY, stride = opt.record || 1, frames = Math.floor(steps / EVERY / stride) + 1, nb = bodies.length
  const data = opt.record ? new Float32Array(frames * nb * 7) : null, tiltMax = new Float64Array(nb), hits = new Map<number, Hit>(), broke: Record<string, number> = {}
  const pose = (k: number): Pose => { const t = rbs[k].translation(), q = rbs[k].rotation(); return { x: t.x, y: t.y, z: t.z, qx: q.x, qy: q.y, qz: q.z, qw: q.w } }
  const save = (fr: number, P: Pose[]) => { if (data && fr % stride === 0) P.forEach((p, k) => data.set([p.x, p.y, p.z, p.qx, p.qy, p.qz, p.qw], (fr / stride * nb + k) * 7)) }
  let P = bodies.map((_, k) => pose(k)); save(0, P)
  const { nx, nz } = gridOf(room), swept = new Uint8Array(nx * nz), lie = beds.map(b => ({ top: 2 * b.half[1], fp: footprint(startPose(b), b.half).poly }))
  const sweep = (p: Pose, half: readonly number[]) => {
    const { poly, y0 } = footprint(p, half); if (y0 > 1.7) return
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
    for (const q of poly) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]) }
    for (let j = Math.max(0, Math.floor(z0 / CELL)); j < Math.min(nz, z1 / CELL); j++) for (let i = Math.max(0, Math.floor(x0 / CELL)); i < Math.min(nx, x1 / CELL); i++) {
      const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL
      if (swept[j * nx + i] || distPoly(x, z, poly) > 0) continue
      if (y0 > 0.25 && lie.some(l => y0 > l.top + 0.25 && distPoly(x, z, l.fp) === 0)) continue // still above someone lying down
      swept[j * nx + i] = 1
    }
  }

  // Nothing in a room at rest can tip or slide below QUIET, so the weak beginning and end need no physics.
  let first = steps, last = 0
  for (let s = 0; s < steps; s++) { const a = m.acc(s * STEP); if (Math.hypot(a.x, a.z) > QUIET) { first = Math.min(first, s); last = s } }
  let still = false
  for (let s = 0; s < steps; s++) {
    const t = s * STEP, a = m.acc(t)
    if (s < first - 12 || (still && s > last)) { if ((s + 1) % EVERY === 0) save((s + 1) / EVERY, P); if (!data && s > last) break; continue }
    world.gravity = { x: -a.x * G, y: -(1 + a.y) * G, z: -a.z * G }
    for (const b of brackets) if (b.alive) {
      b.rb.resetForces(false); b.rb.resetTorques(false)
      const c = b.rb.translation(), q = b.rb.rotation(), v = b.rb.linvel(), w = b.rb.angvel(), com = b.rb.worldCom(); let worst = 0
      const F = b.pts.map(p => {
        const r = rotate(q, p.l), at = { x: c.x + r.x, y: c.y + r.y, z: c.z + r.z }; p.w ??= at
        const rx = at.x - com.x, ry = at.y - com.y, rz = at.z - com.z
        const F = { x: -b.k * (at.x - p.w.x) - b.c * (v.x + w.y * rz - w.z * ry), y: -0.2 * (b.k * (at.y - p.w.y) + b.c * (v.y + w.z * rx - w.x * rz)), z: -b.k * (at.z - p.w.z) - b.c * (v.z + w.x * ry - w.y * rx) }
        worst = Math.max(worst, Math.hypot(F.x, F.y, F.z)); return { F, at }
      })
      b.peak = Math.max(b.peak, worst)
      if (worst > b.limit) { b.alive = false; broke[b.item] = t } else for (const { F: force, at } of F) b.rb.addForceAtPoint(force, at, true)
    }
    world.step()
    if ((s + 1) % EVERY) continue
    P = bodies.map((_, k) => pose(k)); save((s + 1) / EVERY, P)
    if (s > last) still = rbs.every((b, k) => { if (bodies[k].fixed) return true; const v = b.linvel(), w = b.angvel(); return Math.hypot(v.x, v.y, v.z) < 0.02 && Math.hypot(w.x, w.y, w.z) < 0.05 })
    // the space a lying person takes up: the bed top, 22 cm high
    const zones = beds.map(b => { const p = P[b.index], R = axes(p), up = b.half[1] + 0.11; return { c: [p.x + R[3] * up, p.y + R[4] * up, p.z + R[5] * up], h: [Math.max(0.2, b.half[0] - 0.08), 0.11, b.half[2] - 0.08], R } })
    for (const b of bodies) {
      const k = b.index; if (b.fixed) continue
      const R = axes(P[k]); tiltMax[k] = Math.max(tiltMax[k], Math.acos(Math.min(1, Math.max(-1, R[4]))))
      if (rest.has(b.item)) continue
      const v = rbs[k].linvel(), w = rbs[k].angvel(); let J = 0.5 * b.mass * (v.x ** 2 + v.y ** 2 + v.z ** 2)
      for (let j = 0; j < 3; j++) J += 0.5 * b.inertia[j] * (w.x * R[3 * j] + w.y * R[3 * j + 1] + w.z * R[3 * j + 2]) ** 2
      J *= f
      if (J >= HIT_J) sweep(P[k], b.half)
      const old = hits.get(k)
      if (J >= HIT_J && J > (old?.J ?? 0) && zones.some(z => obbHit([P[k].x, P[k].y, P[k].z], b.half, R, z.c, z.h, z.R))) hits.set(k, { body: k, item: b.item, J, t: old?.t ?? t })
    }
  }

  const tilt: Record<string, number> = {}, toppled: string[] = [], fell: number[] = [], obs: Obstacle[] = [], starts: Footprint[] = [], landed: RunResult['landed'] = []
  for (const b of bodies) {
    const k = b.index, fp = footprint(P[k], b.half)
    if (b.furniture) {
      tilt[b.item] = tiltMax[k]; if (rest.has(b.item)) starts.push(fp)
      if (tiltMax[k] > TOPPLE) { toppled.push(b.item); landed.push({ body: k, item: b.item, poly: fp.poly }) }
    } else if (b.p[1] - P[k].y > 0.3) { fell.push(k); landed.push({ body: k, item: b.item, poly: fp.poly }) }
    obs.push({ item: b.item, body: k, fp })
  }
  const out = wayOut(room, obs, starts), pull: Record<string, number> = {}
  for (const b of brackets) pull[b.item] = b.peak
  world.free()
  return { shake, tilt, toppled, fell, hits: [...hits.values()], blocked: !out.open, blockers: out.blockers, path: out.path, swept, pull, broke: Object.keys(broke), landed, traj: data ? { fps: 1 / (STEP * EVERY * stride), frames, bodies: nb, data, broke } : undefined }
}
/** the shake went badly: something heavy or fast reached the bed, or there was no way to the door */
export const harmful = (r: Pick<RunResult, 'hits' | 'blocked'>) => r.hits.length > 0 || r.blocked
