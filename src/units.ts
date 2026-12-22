/** Metric and imperial. The model is always metric; only what people see and type changes. */
export type Units = 'metric' | 'imperial'
const IN = 0.0254
export const step = (u: Units) => (u === 'metric' ? 1 : 0.5)
/** centimetres or inches, for number fields */
export const toField = (m: number, u: Units) => (u === 'metric' ? Math.round(m * 100) : Math.round(m / IN * 2) / 2)
export const fromField = (v: number, u: Units) => (u === 'metric' ? v / 100 : v * IN)
export const fieldUnit = (u: Units) => (u === 'metric' ? 'cm' : 'in')
export function length(m: number, u: Units) {
  if (u === 'metric') return m.toFixed(m < 10 ? 2 : 1).replace(/0$/, '') + ' m'
  const t = Math.round(m / IN), f = Math.floor(t / 12), i = t % 12; return f ? `${f}\u2032${i ? ` ${i}\u2033` : ''}` : `${i}\u2033`
}
export const force = (n: number, u: Units) => (u === 'metric' ? `${Math.round(n / 10) * 10} N` : `${Math.round(n / 4.448 / 5) * 5} lbf`)
export const energy = (j: number, u: Units) => (u === 'metric' ? `${Math.round(j)} J` : `${Math.round(j / 1.3558)} ft\u00b7lbf`)
/** the same energy as a 2 kg (4.4 lb) book falling this far */
export const bookDrop = (j: number, u: Units) => { const m = j / (2 * 9.80665); return u === 'metric' ? `${m.toFixed(1)} m` : `${Math.round(m / 0.3048)} ft` }
