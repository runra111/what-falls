import '@fontsource-variable/geologica/wght.css'
import './style.css'
import './how.css'
import type { MotionIndex } from './core/motion.ts'
import { $, h } from './view/dom.ts'

const INK = '#12302a', SOFT = '#4c665e', svg = (tag: string, a: Record<string, unknown>, ...kids: (Node | string)[]) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in a) e.setAttribute(k, String(a[k])); e.append(...kids); return e }
interface Over { pga: number; n: number; engine: number; theory: number; agree: number }
const text = (x: number, y: number, s: string, a = {}) => svg('text', { x, y, 'font-size': 14, fill: SOFT, ...a }, s)

/** one row per strength: how many of the blocks fall in the engine, and by Housner's equation */
function overChart(rows: Over[]) {
  const W = 560, L = 62, R = 14, x = (v: number) => L + v * (W - L - R), g = svg('svg', { viewBox: `0 0 ${W} ${rows.length * 34 + 40}`, role: 'img', 'aria-label': rows.map(r => `At ${r.pga} g, ${r.engine} of ${r.n} fall in the engine and ${r.theory} by Housner's equation.`).join(' ') })
  for (const v of [0, 0.5, 1]) g.append(svg('line', { x1: x(v), x2: x(v), y1: 6, y2: rows.length * 34 + 8, stroke: '#cfd6cf' }), text(x(v), rows.length * 34 + 28, `${v * 100}%`, { 'text-anchor': v === 1 ? 'end' : v ? 'middle' : 'start' }))
  rows.forEach((r, i) => { const y = i * 34 + 24, a = x(r.engine / r.n), b = x(r.theory / r.n); g.append(text(0, y + 5, `${r.pga.toFixed(1)} g`, { fill: INK, 'font-size': 16 }), svg('line', { x1: a, x2: b, y1: y, y2: y, stroke: INK, 'stroke-width': 2 }), svg('circle', { cx: b, cy: y, r: 7, fill: '#f7f6f2', stroke: INK, 'stroke-width': 2 }), svg('circle', { cx: a, cy: y, r: 5, fill: INK })) }); return g
}
/** the tilt of a block that was let go, with the swing heights Housner's equation expects */
function rockChart(m: { trace: number[]; step: number; swingsTheory: number[]; swings: number[] }) {
  const W = 560, H = 190, T = 3.6, x = (t: number) => t / T * W, y = (v: number) => H / 2 - v * 150, n = Math.min(m.trace.length, Math.round(T / m.step)); let d = '', k = 1, prev = m.trace[0], best = 0, at = 0
  const g = svg('svg', { viewBox: `0 0 ${W} ${H + 24}`, role: 'img', 'aria-label': `Swing heights in the engine, as a share of the tipping angle: ${m.swings.slice(1).map(s => s.toFixed(2)).join(', ')}. By Housner's equation: ${m.swingsTheory.slice(1).map(s => s.toFixed(2)).join(', ')}.` }); g.append(svg('line', { x1: 0, x2: W, y1: H / 2, y2: H / 2, stroke: '#cfd6cf' }))
  const marks: Node[] = []; let first = true
  for (let i = 0; i < n; i++) { const v = m.trace[i]; d += (i ? 'L' : 'M') + x(i * m.step).toFixed(1) + ' ' + y(v).toFixed(1); if (v * prev < 0) { if (!first && k < m.swingsTheory.length) { const s = y(Math.sign(prev) * m.swingsTheory[k++]); marks.push(svg('line', { x1: x(at) - 20, x2: x(at) + 20, y1: s, y2: s, stroke: INK, 'stroke-width': 2, 'stroke-dasharray': '4 3' })) } first = false; best = 0 } if (Math.abs(v) > best) { best = Math.abs(v); at = i * m.step } prev = v }
  g.append(...marks, svg('path', { d, fill: 'none', stroke: INK, 'stroke-width': 2 }), text(0, H + 18, 'let go'), text(W, H + 18, `${T} seconds`, { 'text-anchor': 'end' })); return g
}
const row = (what: string, engine: string, theory: string) => h('tr', null, h('th', { scope: 'row' }, what), h('td', null, engine), h('td', null, theory))
async function main() {
  const get = (f: string) => fetch(new URL('./data/' + f, document.baseURI)).then(r => { if (!r.ok) throw new Error(f); return r })
  const index = await get('motions.json').then(r => r.json() as Promise<MotionIndex>)
  const evs = Object.entries(index.events); $('#records').replaceChildren(...evs.map(([id, e]) => { const rs = index.records.filter(r => r.event === id); return h('tr', null, h('th', { scope: 'row' }, `${e.name}, ${e.country}`), h('td', null, e.date.slice(0, 4)), h('td', null, `M${e.mw}`), h('td', null, rs.map(r => `${r.station} (${r.pga.toFixed(2)} g)`).join(', ')), h('td', null, e.source)) }))
  const b = $<HTMLButtonElement>('#run'), state = $('#state'); b.disabled = false
  b.onclick = async () => {
    b.disabled = true; state.textContent = 'Running in your browser.'; $('#rows').replaceChildren(); $('#over').replaceChildren(); $('#rock').replaceChildren(); const bin = await get('motions.bin').then(r => r.arrayBuffer()), over: Over[] = [], t0 = performance.now()
    const w = new Worker(new URL('./checks-worker.ts', import.meta.url), { type: 'module' }), end = (s: string) => { state.textContent = s; b.disabled = false; b.textContent = 'Run the checks again'; w.terminate() }
    w.onerror = () => end('The checks could not start in this browser.')
    w.onmessage = ({ data: m }) => {
      if (m.kind === 'tip') $('#rows').append(row(`Push that starts to tip a block ${m.h} m tall and ${Math.round(m.b * 100)} cm deep`, `${m.engine.toFixed(3)} g`, `${m.theory.toFixed(3)} g`))
      if (m.kind === 'slide') $('#rows').append(row('Distance a box slides from 1.5 m/s, friction 0.4', `${(m.engine * 100).toFixed(1)} cm`, `${(m.theory * 100).toFixed(1)} cm`))
      if (m.kind === 'heap') $('#rows').append(row('Energy that 14 dropped boxes gain from nowhere', `${(m.rise * 100).toFixed(2)}%`, '0%'))
      if (m.kind === 'rock') $('#rock').replaceChildren(rockChart(m))
      if (m.kind === 'over') { over.push(m); $('#over').replaceChildren(overChart(over)) }
      if (m.kind === 'failed') { console.warn(m.why); end('The checks could not run in this browser.') }
      if (m.kind === 'done') { const s = (k: 'n' | 'engine' | 'theory' | 'agree') => over.reduce((a, r) => a + r[k], 0); end(`Done in ${((performance.now() - t0) / 1000).toFixed(0)} s. Of ${s('n')} shaken blocks, ${s('engine')} fall in the engine and ${s('theory')} by the equation. The verdict is the same for ${s('agree')}.`) }
    }
    w.postMessage({ index, bin })
  }
}
main().catch(e => { console.warn(e); $('#state').textContent = 'The recordings did not load. Check the connection and reload the page.' })
