/** Ground motion: reading the packed recordings, and choosing the set of varied shakes for an ensemble. */
import { rng } from './stats.ts'

export interface MotionRecord { id: string; event: string; station: string; n: number; offset: number; accScale: number; dispScale: number; pga: number; pgaV: number; pgd: number }
export interface MotionIndex { fs: number; events: Record<string, { name: string; country: string; date: string; mw: number; source: string }>; records: MotionRecord[] }
export interface MotionLib { fs: number; events: MotionIndex['events']; records: Map<string, MotionRecord & { acc: Float32Array[]; disp: Float32Array[] }> }

export function readMotions(index: MotionIndex, bin: ArrayBuffer): MotionLib {
  const records: MotionLib['records'] = new Map()
  for (const r of index.records) {
    const raw = new Int16Array(bin.slice(r.offset, r.offset + r.n * 12)), take = (k: number, s: number) => Float32Array.from(raw.subarray(k * r.n, (k + 1) * r.n), v => v * s)
    records.set(r.id, { ...r, acc: [0, 1, 2].map(k => take(k, r.accScale)), disp: [3, 4, 5].map(k => take(k, r.dispScale)) })
  }
  return { fs: index.fs, events: index.events, records }
}

/**
 * Two kinds of shaking.
 * 1. An intensity on the Modified Mercalli scale used by USGS ShakeMap. PGA comes from Worden, Gerstenberger, Rhoades &
 *    Wald (2012), BSSA 102(1): MMI = -1.60 + 3.70 log10(PGA in cm/s2) for PGA above about 37 cm/s2. Each shake draws a
 *    PGA from the whole band of that intensity (half a unit either side), and all recordings are used.
 * 2. One recorded earthquake, played as recorded.
 */
export interface Level { id: string; mmi: number | null; events: string[] | null }
export const mmiToPga = (mmi: number) => 10 ** ((mmi + 1.6) / 3.7) / 980.665
export const pgaToMmi = (g: number) => { const l = Math.log10(Math.max(1e-6, g * 980.665)); return l <= 1.57 ? 1.78 + 1.55 * l : -1.6 + 3.7 * l }
export const INTENSITIES = [6, 7, 8, 9]
export function levelOf(id: string): Level {
  const m = /^mmi(\d)$/.exec(id)
  return m ? { id, mmi: Number(m[1]), events: null } : { id, mmi: null, events: [id] }
}

/** ASCE/SEI 7-16 eq. 13.3-1 takes floor acceleration as growing linearly with height: 1 + 2 z/h. */
export const floorFactor = (floor: number, storeys: number) => 1 + 2 * Math.min(1, Math.max(0, (floor - 1) / Math.max(1, storeys)))

/** One shake: a recording, its direction and size, and the uncertain properties of the room. */
export interface Shake { i: number; record: string; yaw: number; scale: number; pga: number; muFloor: number; muThings: number; massF: number; anchorF: number; seed: number }

const vdc = (i: number, b: number) => { let f = 1, r = 0, n = i; while (n > 0) { f /= b; r += f * (n % b); n = Math.floor(n / b) } return r }

/** The same index always gives the same shake, so two layouts can be compared shake by shake. */
export function makeShakes(lib: Pick<MotionLib, 'records'>, level: Level, factor: number, n: number, from = 0): Shake[] {
  const recs = [...lib.records.values()].filter(r => !level.events || level.events.includes(r.event))
  return Array.from({ length: n }, (_, j) => {
    const i = from + j, r = recs[i % recs.length], u = (b: number) => vdc(i + 1, b), rnd = rng(9001 + i)
    const target = level.mmi ? mmiToPga(level.mmi - 0.5 + u(2)) : r.pga
    return { i, record: r.id, yaw: 2 * Math.PI * u(3), pga: target * factor, scale: target * factor / r.pga, muFloor: 0.2 + 0.45 * u(5), muThings: 0.25 + 0.35 * u(7), massF: 0.8 + 0.4 * rnd(), anchorF: 0.7 + 0.6 * rnd(), seed: i }
  })
}

/** Floor acceleration in room axes, g, at time t (linear between samples). Vertical is y. */
export function sampler(lib: MotionLib, s: Pick<Shake, 'record' | 'yaw' | 'scale'>) {
  const r = lib.records.get(s.record)!; const c = Math.cos(s.yaw) * s.scale, q = Math.sin(s.yaw) * s.scale, n = r.n, fs = lib.fs
  const at = (ch: Float32Array[], t: number, out: { x: number; y: number; z: number }) => {
    const f = t * fs, i = Math.floor(f)
    if (i < 0 || i >= n - 1) { out.x = out.y = out.z = 0; return out }
    const k = f - i, e = ch[0][i] + (ch[0][i + 1] - ch[0][i]) * k, nn = ch[1][i] + (ch[1][i + 1] - ch[1][i]) * k
    out.x = e * c - nn * q; out.z = -(e * q + nn * c); out.y = (ch[2][i] + (ch[2][i + 1] - ch[2][i]) * k) * s.scale
    return out
  }
  const o = { x: 0, y: 0, z: 0 }
  return { duration: n / fs, acc: (t: number) => at(r.acc, t, o), disp: (t: number) => at(r.disp, t, { x: 0, y: 0, z: 0 }) }
}
