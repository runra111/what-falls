/** Small statistics kit: seeded random numbers, Wilson interval, paired bootstrap. */
export function rng(seed: number) { // mulberry32
  let a = seed >>> 0
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
export function wilson(k: number, n: number, z = 1.96): [number, number] {
  if (!n) return [0, 1]
  const p = k / n, z2 = z * z, m = 1 + z2 / n, c = p + z2 / (2 * n), s = z * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n))
  return [Math.max(0, (c - s) / m), Math.min(1, (c + s) / m)]
}
/**
 * 95 % interval for the mean of paired differences. The shakes are not independent (several share one recording),
 * so whole groups are resampled, not single shakes.
 */
export function pairedInterval(diff: number[], group: string[], reps = 1000, seed = 7): [number, number] {
  const by = new Map<string, number[]>(); diff.forEach((d, i) => { const g = by.get(group[i]); g ? g.push(d) : by.set(group[i], [d]) })
  const gs = [...by.values()], r = rng(seed), out: number[] = []
  for (let k = 0; k < reps; k++) { let s = 0, n = 0; for (let j = 0; j < gs.length; j++) { const g = gs[Math.floor(r() * gs.length)]; for (const v of g) { s += v; n++ } } out.push(s / n) }
  out.sort((a, b) => a - b)
  return [out[Math.floor(reps * 0.025)], out[Math.min(reps - 1, Math.floor(reps * 0.975))]]
}
export const mean = (a: number[]) => a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0
export function quantile(a: number[], q: number) { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y), i = (s.length - 1) * q, f = Math.floor(i); return s[f] + (s[Math.min(s.length - 1, f + 1)] - s[f]) * (i - f) }
