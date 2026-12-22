import '@fontsource-variable/geologica/wght.css'
import './style.css'
import { applyAll, applyFix, buildPlan, candidates, rankFixes, summarise, type Fix, type Plan, type Rate, type Search, type Summary } from './core/ensemble.ts'
import { buildBodies } from './core/bodies.ts'
import { floorFactor, INTENSITIES, levelOf, makeShakes, mmiToPga, readMotions, sampler, type MotionIndex, type MotionLib, type Shake } from './core/motion.ts'
import { blocksDoor, canAnchor, clashes, exampleRoom, fitRoom, foot, KIND_LIST, KINDS, newItem, settle, type Item, type Room, type RoomName, type Side, type Stow, type Top } from './core/room.ts'
import { decodeRoom, encodeRoom } from './core/share.ts'
import { harmful, restKind, wayOutNow, type RunResult } from './core/simulate.ts'
import { fixTitle, GUIDE, label, MMI, NAME, the, TOP } from './names.ts'
import { Cancelled, Pool, type Batch } from './pool.ts'
import { bookDrop, fieldUnit, force, fromField, length, step, toField, type Units } from './units.ts'
import { $, h, swap } from './view/dom.ts'
import { drawPlan, drawWall, wallLayout } from './view/plan.ts'
import { Stage } from './view/stage.ts'

const N = 48, q = new URLSearchParams(location.search), calm = matchMedia('(prefers-reduced-motion: reduce)').matches
const store = { get: (k: string) => { try { return localStorage.getItem('whatfalls.' + k) } catch { return null } }, set: (k: string, v: string) => { try { localStorage.setItem('whatfalls.' + k, v) } catch { /* private mode */ } } }

type Tab = 'room' | 'result' | 'fix'
interface Play { runs: RunResult[]; shake: Shake; t: number; end: number; on: boolean; k: number }
const S = {
  room: decodeRoom(location.hash.slice(3)) ?? decodeRoom(store.get('room') ?? '') ?? exampleRoom('bedroom'),
  preset: (location.hash.startsWith('#r=') || store.get('room') ? '' : 'bedroom') as RoomName | '', units: (store.get('units') ?? (/^en-(US|LR)|^my/.test(navigator.language) ? 'imperial' : 'metric')) as Units,
  level: 'mmi8', floor: 3, storeys: 5, sel: null as string | null, tab: 'room' as Tab, view: '3d' as '3d' | 'plan' | 'all',
  runs: [] as (RunResult | null)[], sum: null as Summary | null, found: null as Search | null, fresh: null as [number, number] | null, plan: null as Plan | null, fixing: false,
  play: null as Play | null, speed: 1, compare: null as Room | null, undo: null as Room | null, started: false,
}
let lib: MotionLib, pool: Pool, stage: Stage | null = null, batch: Batch = { cancelled: false }, planDrag: string | null = null, viewBox = { x: 0, y: 0, s: 1 }
const panel = $('#panel'), bar = $('#bar'), flat = $<HTMLCanvasElement>('#flat')
const say = (t: string) => { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(Number(e.dataset.t)); e.dataset.t = String(setTimeout(() => e.classList.remove('on'), 3200)) }
const tidy = (r: Room) => decodeRoom(encodeRoom(r))! // the exact room a shared link would give
const item = (id = S.sel) => S.room.items.find(i => i.id === id)
const done = () => S.runs.filter(Boolean) as RunResult[]
const complete = () => S.runs.length > 0 && S.runs.every(Boolean)

/* ---------- changing the room ---------- */
function setRoom(r: Room, keep = true) {
  S.room = r; S.preset = ''; dropResults(); store.set('room', encodeRoom(r)); if (!item()) S.sel = null
  showRoom(keep); drawPanel(); drawBar()
}
function dropResults() { batch.cancelled = true; batch = { cancelled: false }; S.runs = []; S.sum = null; S.found = null; S.fresh = null; S.plan = null; S.fixing = false; S.play = null; S.compare = null; if (S.view === 'all') S.view = '3d'; $('#now').textContent = '' }
function showRoom(keep = true) {
  stage?.show(S.compare ? [S.room, S.compare] : [S.room], S.units, keep); const i = item()
  if (stage) { stage.editable = S.tab === 'room'; if (i && S.tab === 'room') stage.select(i) }
  layout(); redraw()
}
function edit(patch: Partial<Item>) {
  const i = item(); if (!i) return
  const n = settle(S.room, { ...i, ...patch }, 0.06), max = KINDS[i.kind].max[2]; n.h = Math.min(n.h, max, S.room.h - 0.05)
  setRoom({ ...S.room, items: S.room.items.map(o => (o.id === i.id ? n : o)) })
}
function dragTo(id: string, x: number, z: number, end: boolean) {
  const was = S.room.items.find(i => i.id === id)!
  if (!end) { ghost = settle(S.room, wallSide({ ...was, x, z })); const bad = clashes(S.room, ghost).length > 0; if (ghost.r !== was.r) ghost = { ...ghost }; stage?.nudge(ghost, was, bad); redraw(); return }
  const g = ghost; ghost = null; if (!g) return
  if (clashes(S.room, g).length) { say(`There is no room for ${the(S.room, id)} there.`); showRoom(); return }
  setRoom({ ...S.room, items: S.room.items.map(i => (i.id === id ? g : i)) })
}
let ghost: Item | null = null
/** a wall shelf always follows the nearest wall */
function wallSide(i: Item): Item {
  if (i.kind !== 'wallshelf') return i
  const d = [i.z, S.room.w - i.x, S.room.d - i.z, i.x], r = d.indexOf(Math.min(...d)) as Item['r']; return { ...i, r: Math.abs(d[r] - d[i.r]) < 0.25 ? i.r : r }
}

/* ---------- shaking ---------- */
const shakes = () => makeShakes(lib, levelOf(S.level), floorFactor(S.floor, S.storeys), N)
async function shakeIt() {
  dropResults(); S.room = tidy(S.room); S.started = true; S.sel = null; S.tab = 'result'; S.runs = Array(N).fill(null); document.body.classList.add('started')
  showRoom(); drawPanel(); drawBar(); $('#now').textContent = 'Shaking the room.'
  const my = batch, room = S.room, list = shakes(), items = buildBodies(room).map(b => b.item)
  let next = 0
  void replay(0).catch(quiet)
  try {
    await pool.many(room, list, my, 6, (r, k) => {
      if (my.cancelled) return; S.runs[k] = r
      if (performance.now() > next || complete()) { next = performance.now() + 220; S.sum = summarise(room, done(), items); drawPanel(); redraw() }
    })
    if (!my.cancelled) { S.sum = summarise(room, done(), items); heat(); drawPanel(); drawBar(); $('#now').textContent = `${S.sum.harm.k} of ${N} shakes end badly.` }
  } catch (e) { quiet(e) }
}
const quiet = (e: unknown) => { if (!(e instanceof Cancelled)) { console.error(e); say('The simulation stopped. Try again.') } }
async function replay(k: number) {
  const my = batch, s = shakes()[k], rooms = S.compare ? [S.room, S.compare] : [S.room]
  if (S.view === 'all') S.view = '3d'
  const runs = await Promise.all(rooms.map(r => pool.one(r, s, my, 1, true))); if (my.cancelled) return
  start(runs, s, k)
}
function start(runs: RunResult[], s: Shake, k: number) {
  const m = sampler(lib, s); let a = 0; for (let t = 0; t < m.duration; t += 0.05) { const v = m.acc(t); if (Math.hypot(v.x, v.z) > Math.max(0.04, 0.12 * s.pga)) { a = t; break } }
  S.play = { runs, shake: s, t: Math.max(0, a - 0.7), end: (runs[0].traj!.frames - 1) / runs[0].traj!.fps, on: true, k }
  stage?.models.forEach((q, i) => { q.setHeat(null, 0); q.setTraces(runs[i] ?? null) }); last = performance.now(); drawBar(); layout(); redraw()
}
/** how often each square was hit, printed on the floor once a shake has finished playing */
function heat() {
  if (!stage || !S.sum || !complete() || S.play?.on || S.tab === 'room') return
  stage.models[0].setHeat(S.sum.heat, S.sum.n); if (S.compare && S.plan) stage.models[1]?.setHeat(summarise(S.plan.room, S.plan.runs, []).heat, S.plan.runs.length); stage.wake()
}
async function findFixes() {
  if (!complete() || !S.sum) return
  const my = batch, room = S.room, base = done(), run = (r: Room, s: Shake[]) => pool.many(r, s, my), list = candidates(room, S.sum)
  S.fixing = true; S.found = null; S.plan = null; S.tab = 'fix'; drawPanel()
  try {
    const { ranked } = await rankFixes(room, base, list, run, f => { if (!my.cancelled) { S.found = f; drawPanel() } })
    if (my.cancelled) return
    const p = await buildPlan(room, base, ranked, run, v => { if (!my.cancelled) { S.plan = v; drawPanel() } })
    if (my.cancelled) return; S.plan = p; S.fixing = false; drawPanel()
    if (!p.steps.length) return
    const news = makeShakes(lib, levelOf(S.level), floorFactor(S.floor, S.storeys), N, N), [a, b] = await Promise.all([run(room, news), run(p.room, news)])
    if (!my.cancelled) { S.fresh = [a.filter(harmful).length, b.filter(harmful).length]; drawPanel() }
  } catch (e) { S.fixing = false; quiet(e) }
}
async function compare(on: boolean) {
  S.compare = on && S.plan ? S.plan.room : null; if (S.sum) $('#now').textContent = S.compare ? `${S.sum.harm.k} of ${N} end badly now, ${S.plan!.steps.at(-1)!.harm.k} with the fixes.` : `${S.sum.harm.k} of ${N} shakes end badly.`; S.play = null; S.view = S.view === 'all' ? '3d' : S.view; showRoom(false); drawPanel(); drawBar()
  if (!S.compare) return heat()
  const base = done(), pr = S.plan!.runs; let k = base.findIndex((r, i) => harmful(r) && !harmful(pr[i]) && r.hits.length > 0); if (k < 0) k = base.findIndex((r, i) => harmful(r) && !harmful(pr[i])); if (k < 0) k = base.findIndex((r, i) => r.landed.length > pr[i].landed.length)
  await replay(Math.max(0, k)).catch(quiet)
}

/* ---------- the clock ---------- */
let last = 0
function tick() {
  const p = S.play, now = performance.now()
  if (p?.on) {
    p.t += Math.min(0.1, (now - last) / 1000) * S.speed; if (p.t >= p.end) { p.t = p.end; p.on = false; drawBar(); setTimeout(heat, 60) }
    stage?.wake(2)
  }
  last = now
  if (p && stage && S.view === '3d') { stage.models.forEach((m, i) => { const tr = p.runs[i]?.traj; if (tr) m.pose(tr, p.t) }); stage.slide(calm ? null : sampler(lib, p.shake).disp(p.t)) }
  if (p && S.view !== 'all') { drawWave(); const r = $<HTMLInputElement>('#seek'); if (r && document.activeElement !== r) r.value = String(p.t) }
  place()
}
let flatQueued = false
/** the flat canvas has its own loop, so it also works without WebGL */
function redraw() { if (stage && S.view === '3d') return stage.wake(); if (!flatQueued) { flatQueued = true; requestAnimationFrame(paint) } }
function paint() {
  flatQueued = false; const box = flat.parentElement!, w = box.clientWidth, H = box.clientHeight, dpr = Math.min(2, devicePixelRatio || 1); if (flat.width !== Math.round(w * dpr) || flat.height !== Math.round(H * dpr)) { flat.width = Math.round(w * dpr); flat.height = Math.round(H * dpr) }
  if (!stage || S.view !== '3d') tick()
  const g = flat.getContext('2d')!, p = S.play, I = insets(), fw = w - I.left - I.right, fh = H - I.top - I.bottom; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#1c6350'; g.fillRect(0, 0, w, H)
  g.strokeStyle = 'rgba(127,192,166,.22)'; g.lineWidth = 1; g.beginPath(); for (let x = 0; x < w; x += 36) { g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, H) } for (let y = 0; y < H; y += 36) { g.moveTo(0, y + 0.5); g.lineTo(w, y + 0.5) } g.stroke()
  g.save(); g.translate(I.left, I.top)
  if (S.view === 'all') { drawWall(g, S.room, buildBodies(S.room), S.runs, fw, fh, wallT, p?.k ?? -1); if (wallOn && complete()) { const now = performance.now(); wallT += Math.min(0.1, (now - wallLast) / 1000) * S.speed; wallLast = now; const s = $<HTMLInputElement>('#seek'); if (s && document.activeElement !== s) s.value = String(wallT); if (wallT > WALL) { wallOn = false; drawBar() } flatQueued = true; requestAnimationFrame(paint) } }
  else {
    const rooms = S.compare ? [S.room, S.compare] : [S.room], gap = 0.8, W = rooms.reduce((s, r) => s + r.w + gap, gap), D = S.room.d + 1.0, s = Math.min(fw / W, fh / D); let x = (fw - (W - 2 * gap) * s) / 2; const y = (fh - S.room.d * s) / 2
    viewBox = { x: I.left + x, y: I.top + y, s }
    rooms.forEach((r, i) => { const view = i || !ghost ? r : { ...r, items: r.items.map(o => (o.id === ghost!.id ? ghost! : o)) }; drawPlan(g, view, buildBodies(view), x, y, s, { traj: p?.runs[i]?.traj, t: p?.t, sel: S.sel, big: true }); x += (r.w + gap) * s })
    g.fillStyle = '#eaf6f0'; g.font = '400 15px "Geologica Variable",sans-serif'; g.textAlign = 'center'; g.fillText(length(S.room.w, S.units), (fw - (W - 2 * gap) * s) / 2 + S.room.w * s / 2, y + S.room.d * s + 26)
  }
  g.restore(); if (p?.on && !flatQueued) { flatQueued = true; requestAnimationFrame(paint) }
}
const WALL = 32
let wallT = WALL, wallOn = false, wallLast = 0
function setView(v: typeof S.view) {
  if (v === 'all' && S.compare) void compare(false)
  S.view = v; if (v === 'all') { wallT = 0; wallOn = !calm; wallLast = performance.now(); if (calm) wallT = WALL; if (S.play) S.play.on = false }
  layout(); drawBar(); redraw()
}

/* ---------- layout ---------- */
const wide = () => innerWidth >= 960
function insets() {
  const p = wide() ? panel.offsetWidth + 40 : 0, b = wide() ? bar.offsetHeight + 28 : 8, hero = S.started ? 0 : ($('#hero').offsetHeight || 0)
  return { left: hero && wide() ? Math.min(230, innerWidth * 0.14) : S.view === 'all' ? (wide() ? 28 : 14) : 0, right: p + (S.view === 'all' && !wide() ? 14 : 0), top: (wide() ? 74 : 8) + (hero ? hero - (wide() ? 66 : 0) : S.compare ? (wide() ? 40 : 84) : wide() ? 6 : S.started ? 44 : 10), bottom: b }
}
function layout() {
  const three = !!stage && S.view === '3d'; $('#gl').hidden = !three; flat.hidden = three; stage?.setInset(insets()); if (!three) redraw()
}
/** HTML labels above the models */
function place() {
  const t = $('#tags'); if (!S.compare) { if (t.childElementCount) t.replaceChildren(); return }
  if (t.childElementCount !== 2) t.replaceChildren(h('span', null, 'Now'), h('span', null, 'With the fixes'))
  const pos = [S.room, S.compare].map((r, i) => stage && S.view === '3d' ? stage.project(i, r.w / 2, r.h + 0.25, 0) : { x: viewBox.x + (i * (S.room.w + 0.8) + r.w / 2) * viewBox.s, y: viewBox.y - 22 }); [...t.children].forEach((c, i) => { (c as HTMLElement).style.transform = `translate(${pos[i].x}px,${pos[i].y}px) translate(-50%,-100%)` })
}

/* ---------- bottom bar ---------- */
function drawBar() {
  const ev = Object.entries(lib.events), quake = !S.level.startsWith('mmi'), p = S.play, f = floorFactor(S.floor, S.storeys)
  const change = (fn: () => void) => () => { fn(); if (S.runs.length) { dropResults(); S.tab = S.tab === 'fix' ? 'result' : S.tab; showRoom() } drawPanel(); drawBar() }
  const levels = h('fieldset', { class: 'levels' }, h('legend', null, 'How strong is the shaking?'), INTENSITIES.map(m => {
    const id = 'mmi' + m, lo = mmiToPga(m - 0.5) * f, hi = mmiToPga(m + 0.5) * f
    return h('label', { class: S.level === id ? 'on' : '', title: `${MMI[m][1]}, ${lo.toFixed(2)}\u2013${hi.toFixed(2)} g on your floor` }, h('input', { type: 'radio', name: 'level', checked: S.level === id, 'data-k': id, onchange: change(() => { S.level = id }) }), h('b', null, MMI[m][0]), h('span', null, MMI[m][1]), h('small', null, `${lo.toFixed(2)}\u2013${hi.toFixed(2)} g`))
  }))
  const pick = h('label', { class: 'pick' }, h('span', null, 'Or a real earthquake, as recorded'), h('select', { 'data-k': 'quake', onchange: (e: Event) => { const v = (e.target as HTMLSelectElement).value; change(() => { S.level = v || 'mmi8' })() } },
    h('option', { value: '', selected: !quake }, 'Choose a recording'), ev.map(([id, e]) => h('option', { value: id, selected: S.level === id }, `${e.name}, ${e.country}, ${e.date.slice(0, 4)}, M${e.mw}`))))
  const num = (k: 'floor' | 'storeys', t: string) => h('input', { type: 'number', min: 1, max: 60, value: S[k], 'aria-label': t, 'data-k': k, onchange: (e: Event) => { const v = Math.round(Number((e.target as HTMLInputElement).value)); change(() => { S[k] = Math.min(60, Math.max(1, v || 1)); if (k === 'floor') S.storeys = Math.max(S.storeys, S.floor); else S.floor = Math.min(S.floor, S.storeys) })() } })
  const go = h('button', { type: 'button', class: 'go', 'data-k': 'go', onclick: () => void shakeIt() }, S.runs.length ? 'Shake again' : 'Shake this room')
  const top = h('div', { class: 'set' }, levels, h('div', { class: 'more' }, pick, h('div', { class: 'floor' }, 'Your floor ', num('floor', 'Your floor'), ' of ', num('storeys', 'Number of storeys'))), go)
  const views = S.runs.length ? h('div', { class: 'views', role: 'group', 'aria-label': 'What to show' }, ([['3d', 'Model'], ['plan', 'Plan'], ['all', `All ${N} shakes`]] as const).filter(v => v[0] !== '3d' || stage).map(([v, t]) => h('button', { type: 'button', 'aria-pressed': S.view === v ? 'true' : 'false', 'data-k': 'v' + v, onclick: () => setView(v) }, t))) : null
  let low: HTMLElement | null = null
  if (S.view === 'all') {
    const set = (on: boolean, at = wallT) => { wallT = at; wallOn = on; wallLast = performance.now(); drawBar(); redraw() }
    low = h('div', { class: 'tape' }, h('button', { type: 'button', class: 'play', 'data-k': 'play', 'aria-label': wallOn ? 'Pause' : 'Play all shakes', onclick: () => set(!wallOn, !wallOn && wallT >= WALL ? 0 : wallT) }, h('i', { class: wallOn ? 'pause' : 'tri' })),
      h('div', { class: 'wave line' }, h('input', { id: 'seek', type: 'range', min: 0, max: WALL, step: 0.05, value: wallT, 'aria-label': 'Time in all shakes, seconds', 'data-k': 'seek', oninput: (x: Event) => { wallOn = false; wallT = Number((x.target as HTMLInputElement).value); redraw() }, onchange: () => drawBar() })), null,
      h('p', null, `A red frame marks a shake that ends badly. Choose any to watch it.`))
  } else if (p) {
    const r = lib.records.get(p.shake.record)!, e = lib.events[r.event]
    low = h('div', { class: 'tape' }, h('button', { type: 'button', class: 'play', 'data-k': 'play', 'aria-label': p.on ? 'Pause' : 'Play', onclick: () => { if (p.t >= p.end) p.t = 0; p.on = !p.on; last = performance.now(); if (p.on) stage?.models.forEach(m => m.setHeat(null, 0)); drawBar(); redraw() } }, p.on ? h('i', { class: 'pause' }) : h('i', { class: 'tri' })),
      h('div', { class: 'wave' }, h('canvas', { id: 'wave' }), h('input', { id: 'seek', type: 'range', min: 0, max: p.end, step: 0.02, value: p.t, 'aria-label': 'Time in the shake, seconds', 'data-k': 'seek', oninput: (x: Event) => { p.on = false; p.t = Number((x.target as HTMLInputElement).value); stage?.models.forEach(m => m.setHeat(null, 0)); redraw() }, onchange: () => drawBar() })),
      h('button', { type: 'button', class: 'slow', 'data-k': 'slow', 'aria-pressed': S.speed < 1 ? 'true' : 'false', onclick: () => { S.speed = S.speed < 1 ? 1 : 0.25; drawBar() } }, 'Slow motion'),
      h('p', null, `Shake ${p.k + 1} of ${N}: ${e.name} ${e.date.slice(0, 4)}, station ${r.station}${Math.abs(p.shake.scale - 1) > 0.02 ? `, \u00d7${p.shake.scale.toFixed(2)}` : ''}, peak ${p.shake.pga.toFixed(2)} g on your floor.`))
  }
  bar.className = S.runs.length ? 'ran' : ''; bar.replaceChildren(...[top, views || low ? h('div', { class: 'run' }, low, views) : null].filter(Boolean) as HTMLElement[]); drawWave(); requestAnimationFrame(() => stage?.setInset(insets()))
}
function drawWave() {
  const c = document.querySelector<HTMLCanvasElement>('#wave'), p = S.play; if (!c || !p) return
  const w = c.clientWidth, H = c.clientHeight, d = Math.min(2, devicePixelRatio || 1); if (!w) return; if (c.width !== Math.round(w * d)) { c.width = Math.round(w * d); c.height = Math.round(H * d) }
  const g = c.getContext('2d')!, m = sampler(lib, p.shake), x = (t: number) => t / p.end * w; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, H)
  const pk = p.shake.pga * 1.45
  for (const part of [0, 1]) { g.beginPath(); g.strokeStyle = part ? '#ffffff' : 'rgba(234,246,240,.42)'; g.lineWidth = 1.2; for (let i = 0; i <= w * 2; i++) { const t = i / (w * 2) * p.end; if (part && t > p.t) break; const v = H / 2 - Math.max(-1, Math.min(1, m.acc(t).x / pk)) * (H / 2 - 2); if (i) g.lineTo(i / 2, v); else g.moveTo(0, v) } g.stroke() }
  g.fillStyle = '#ff4a1c'; for (const q of p.runs[0].hits) g.fillRect(x(q.t) - 1.5, 0, 3, H)
  g.fillStyle = '#ffffff'; g.fillRect(x(p.t) - 1, 0, 2, H)
}

/* ---------- panel ---------- */
const pc = (v: number) => `${Math.round(v * 100)}%`
const range = (r: Rate) => `${pc(r.lo)} to ${pc(r.hi)}`
const bedWord = () => (restKind(S.room) === 'bed' ? 'bed' : 'sofa')
function drawPanel() {
  const tabs = ([['room', 'Room'], ['result', 'What falls'], ['fix', 'What helps']] as [Tab, string][]).map(([t, n]) => h('button', { type: 'button', role: 'tab', id: 'tab-' + t, 'aria-selected': S.tab === t ? 'true' : 'false', 'data-k': 'tab' + t, onclick: () => go(t) }, n))
  swap(panel, h('div', { class: 'tabs', role: 'tablist' }, tabs), h('div', { role: 'tabpanel', 'aria-labelledby': 'tab-' + S.tab, class: 'body' }, S.tab === 'room' ? roomTab() : S.tab === 'result' ? resultTab() : fixTab()))
}
function go(t: Tab) {
  S.tab = t; if (t === 'room' && (S.play || S.compare || S.view === 'all')) { S.play = null; S.compare = null; if (S.view === 'all') S.view = '3d'; drawBar(); showRoom(false) }
  if (stage) { stage.editable = t === 'room'; if (t !== 'room') stage.select(null); else stage.models[0].setHeat(null, 0) } if (t !== 'room') heat(); drawPanel(); redraw()
}
function dim(name: string, v: number, k: string, set: (m: number) => void, lim: [number, number]) {
  const u = S.units; return h('label', { class: 'dim' }, h('span', null, name), h('span', null, h('input', { type: 'number', value: toField(v, u), min: toField(lim[0], u), max: toField(lim[1], u), step: step(u) * (u === 'metric' ? 5 : 1), 'data-k': k, onchange: (e: Event) => { const n = Number((e.target as HTMLInputElement).value); if (Number.isFinite(n) && n > 0) set(Math.min(lim[1], Math.max(lim[0], fromField(n, u)))); else drawPanel() } }), h('small', null, fieldUnit(u))))
}
const pickOne = <T extends string>(name: string, k: string, now: T, all: [T, string][], set: (v: T) => void) => h('fieldset', { class: 'seg' }, h('legend', null, name), all.map(([v, t]) => h('label', { class: now === v ? 'on' : '' }, h('input', { type: 'radio', name: k, checked: now === v, 'data-k': k + v, onchange: () => set(v) }), t)))
const sideName: Record<Side, string> = { n: 'Back', e: 'Right', s: 'Front', w: 'Left' }
function roomTab() {
  const r = S.room, i = item(), start = (n: RoomName) => { S.undo = S.room; S.sel = null; setRoom(exampleRoom(n), false); S.preset = n; drawPanel() }
  if (i) return itemCard(i)
  const opening = (k: 'door' | 'window') => { const o = r[k], L = o.side === 'n' || o.side === 's' ? r.w : r.d; return [
    pickOne(k === 'door' ? 'Wall with the door' : 'Wall with the window', k, o.side, (['n', 'e', 's', 'w'] as Side[]).map(s => [s, sideName[s]]), side => setRoom(fitRoom({ ...r, [k]: { ...o, side } }))),
    h('div', { class: 'dims two' }, dim('Centre from left', o.at, k + 'at', at => setRoom(fitRoom({ ...r, [k]: { ...o, at } })), [0.3, L]), dim('Width', o.w, k + 'w', w => setRoom(fitRoom({ ...r, [k]: { ...o, w } })), [0.6, 2.6]))] }
  const warn = r.items.filter(o => blocksDoor(r, o)), out = wayOutNow(r)
  return [
    h('fieldset', { class: 'seg' }, h('legend', null, 'Start from'), ([['bedroom', 'Bedroom'], ['kids', 'Kids'], ['studio', 'Studio'], ['empty', 'Empty']] as [RoomName, string][]).map(([n, t]) => h('label', { class: S.preset === n ? 'on' : '' }, h('input', { type: 'radio', name: 'preset', checked: S.preset === n, 'data-k': 'p' + n, onclick: () => start(n) }), t))),
    h('div', { class: 'dims' }, dim('Width', r.w, 'rw', w => setRoom(fitRoom({ ...r, w }), false), [1.8, 8]), dim('Depth', r.d, 'rd', d => setRoom(fitRoom({ ...r, d }), false), [1.8, 8]), dim('Ceiling', r.h, 'rh', c => setRoom(fitRoom({ ...r, h: c }), false), [2.2, 3.5])),
    h('h2', null, 'Furniture'), r.items.length ? null : h('p', { class: 'hint' }, 'The room is empty. Add your bed first, then the tall things.'),
    h('ul', { class: 'list' }, r.items.map(o => h('li', null, h('button', { type: 'button', 'data-k': 'i' + o.id, onclick: () => pick(o.id) }, h('span', null, label(r, o)), h('small', null, o.kind === 'wallshelf' ? `${length(o.w, S.units)} wide, ${length(o.h, S.units)} up` : `${length(o.w, S.units)} \u00d7 ${length(o.d, S.units)}, ${length(o.h, S.units)} high`))))),
    r.items.length < 16 ? h('label', { class: 'add' }, h('span', null, 'Add furniture'), h('select', { 'data-k': 'add', onchange: (e: Event) => { const n = newItem(S.room, (e.target as HTMLSelectElement).value as Item['kind']); S.sel = n.id; setRoom({ ...S.room, items: [...S.room.items, n] }); if (clashes(S.room, n).length) say('It overlaps something. Drag it to a free place.') } }, h('option', { value: '', selected: true, disabled: true }, 'Choose what to add'), KIND_LIST.map(k => h('option', { value: k }, NAME[k])))) : null,
    warn.length ? h('p', { class: 'note' }, `${label(r, warn[0])} stands in the way of the door.`) : !out.open && r.items.length ? h('p', { class: 'note' }, 'There is no clear path from here to the door even before the shaking. The model looks for one 45 cm (18 in) wide.') : null,
    h('details', null, h('summary', { 'data-k': 'doors' }, 'Door and window'), opening('door'), pickOne('Door opens', 'swing', r.door.swing, [['in', 'Into the room'], ['out', 'Outwards']], swing => setRoom({ ...r, door: { ...r.door, swing } })), opening('window')),
    S.undo ? h('button', { type: 'button', class: 'plain', 'data-k': 'undo', onclick: () => { const u = S.undo!; S.undo = null; setRoom(u, false) } }, 'Bring back my last room') : null,
  ]
}
function pick(id: string | null) { if (S.tab !== 'room') return; if (S.sel !== id) { S.sel = id; const i = item(); stage?.select(i ?? null); drawPanel(); redraw(); if (!wide() && id) panel.scrollIntoView({ block: 'nearest' }) } }
function itemCard(i: Item) {
  const k = KINDS[i.kind], r = S.room, near = clashes(r, i), shelf = i.kind === 'wallshelf', move = (dx: number, dz: number) => { const [vx, vz] = [i.x + dx, i.z + dz]; const n = settle(r, { ...i, x: vx, z: vz }, 0); if (clashes(r, n).length > near.length) say('Something is in the way.'); else setRoom({ ...r, items: r.items.map(o => (o.id === i.id ? n : o)) }) }
  const turn = () => { const n = settle(r, { ...i, r: ((i.r + 1) % 4) as Item['r'] }); setRoom({ ...r, items: r.items.map(o => (o.id === i.id ? n : o)) }); if (clashes(S.room, n).length) say('It overlaps something now. Drag it to a free place.') }
  const load = h('label', { class: 'slide' }, h('span', null, i.kind === 'bookcase' || shelf ? 'How full of books' : 'How full'), h('output', null, pc(i.load)), h('input', { type: 'range', min: 0, max: 100, step: 10, value: Math.round(i.load * 100), 'data-k': 'load', oninput: (e: Event) => { (e.target as HTMLElement).previousElementSibling!.textContent = (e.target as HTMLInputElement).value + '%' }, onchange: (e: Event) => edit({ load: Number((e.target as HTMLInputElement).value) / 100 }) }))
  return [
    h('button', { type: 'button', class: 'plain back', 'data-k': 'back', onclick: () => pick(null) }, 'All furniture'), h('h2', null, label(r, i)),
    near.length ? h('p', { class: 'note' }, `Overlaps ${the(r, near[0].id)}. Drag one of them away.`) : null,
    h('div', { class: 'dims' }, dim('Width', i.w, 'w', w => edit({ w }), [k.min[0], k.max[0]]), dim('Depth', i.d, 'd', d => edit({ d }), [k.min[1], k.max[1]]), dim(shelf ? 'Above floor' : 'Height', i.h, 'h', v => edit({ h: v }), [k.min[2], Math.min(k.max[2], r.h - 0.05)])),
    k.loadable ? load : null,
    k.stowable ? pickOne('Heavy things are', 'stow', i.stow, [['low', 'Low'], ['even', 'Everywhere'], ['high', 'High']] as [Stow, string][], stow => edit({ stow })) : null,
    k.tops.length > 1 ? h('label', { class: 'add' }, h('span', null, 'On top of it'), h('select', { 'data-k': 'top', onchange: (e: Event) => edit({ top: (e.target as HTMLSelectElement).value as Top }) }, k.tops.map(t => h('option', { value: t, selected: i.top === t }, TOP[t])))) : null,
    k.anchorable ? h('label', { class: 'check' + (canAnchor(r, i) ? '' : ' off') }, h('input', { type: 'checkbox', checked: i.anchored, disabled: !canAnchor(r, i), 'data-k': 'anchor', onchange: (e: Event) => edit({ anchored: (e.target as HTMLInputElement).checked }) }), h('span', null, 'Fixed to the wall with two brackets', canAnchor(r, i) ? null : h('small', null, 'Put its back against a wall first.'))) : null,
    h('div', { class: 'moves' }, h('span', null, 'Move it'), ([['Left', -0.05, 0], ['Right', 0.05, 0], ['Back', 0, -0.05], ['Forward', 0, 0.05]] as [string, number, number][]).map(([t, a, b]) => h('button', { type: 'button', 'data-k': 'm' + t, onclick: () => move(a, b) }, t)), h('button', { type: 'button', 'data-k': 'turn', onclick: turn }, 'Turn')),
    h('button', { type: 'button', class: 'plain', 'data-k': 'del', onclick: () => { S.undo = S.room; S.sel = null; setRoom({ ...r, items: r.items.filter(o => o.id !== i.id) }) } }, `Remove ${the(r, i.id)}`),
  ]
}
/** 48 squares, one for every shake */
function dots() {
  return h('div', { class: 'dots', role: 'group', 'aria-label': 'Every shake. Choose one to watch it.' }, S.runs.map((r, k) => {
    const c = !r ? 'wait' : harmful(r) ? 'bad' : r.landed.length ? 'some' : 'none', t = !r ? 'not simulated yet' : [r.hits.length ? `something lands on the ${bedWord()}` : '', r.blocked ? 'no way out' : '', !harmful(r) ? (r.landed.length ? 'things fall, but not there' : 'nothing falls') : ''].filter(Boolean).join(', ')
    return h('button', { type: 'button', class: c, title: `Shake ${k + 1}: ${t}`, 'aria-label': `Shake ${k + 1}: ${t}`, 'aria-current': S.play?.k === k ? 'true' : null, 'data-k': 'dot' + k, disabled: !r, onclick: () => void replay(k).catch(quiet) })
  }))
}
function resultTab() {
  const s = S.sum
  if (!S.runs.length) return h('p', { class: 'hint' }, 'Choose how strong the shaking is and press \u201cShake this room\u201d. The model runs 48 different shakes and counts what goes wrong.')
  if (!s) return [h('p', { class: 'big' }, 'Shaking\u2026'), dots()]
  const w = bedWord(), n = s.n, rows = S.room.items.filter(i => s.topple[i.id].k || s.spill[i.id].k).sort((a, b) => s.blame[b.id] - s.blame[a.id] || s.topple[b.id].k + s.spill[b.id].k - s.topple[a.id].k - s.spill[a.id].k)
  const line = (t: string, r: Rate, x?: string) => h('li', null, h('b', null, `${r.k}`), h('span', null, t, x ? h('small', null, x) : null))
  return [
    h('p', { class: 'big' }, h('b', null, `${s.harm.k} of ${n}`), s.harm.k ? ' shakes end badly' : ' shakes end badly'),
    h('p', { class: 'under' }, complete() ? `Badly means something heavy hits the ${w} or the way out is blocked. With other shakes of this strength, expect ${range(s.harm)}.` : `${n} of ${N} simulated.`), dots(),
    h('p', { class: 'key' }, h('i', { class: 'bad' }), 'ends badly', h('i', { class: 'some' }), 'things fall', h('i', { class: 'none' }), 'nothing falls'),
    h('ul', { class: 'facts' }, line(`times something hits the ${w}`, s.bed, s.bed.k ? `Typically with ${Math.round(s.bedJ)} J, like a 2 kg (4.4 lb) book dropped from ${bookDrop(s.bedJ, S.units)}.` : undefined), line('times there is no clear path to the door', s.exit), h('li', null, h('b', null, pc(s.floor)), h('span', null, 'of the open floor gets hit on average', h('small', null, 'Printed on the floor of the model: the bigger the red square, the more often.')))),
    rows.length ? [h('h2', null, 'What falls'), h('table', null, h('thead', null, h('tr', null, h('th', null, ''), h('th', null, 'Tips over'), h('th', null, 'Drops things'))), h('tbody', null, rows.map(i => h('tr', null, h('th', { scope: 'row' }, label(S.room, i)), ...[s.topple[i.id], s.spill[i.id]].map(r => h('td', null, r.k ? h('span', { class: 'meter' }, h('i', { style: `width:${100 * r.p}%` })) : null, r.k ? `${r.k}` : '\u2013'))))))] : complete() ? h('p', { class: 'hint' }, 'Nothing tips over or drops at this strength. Try a stronger one.') : null,
    Object.entries(s.pull).map(([id, p]) => h('p', { class: 'hint' }, `Brackets on ${the(S.room, id)}: 9 out of 10 shakes pull with less than ${force(p.high, S.units)} on each. ${p.broke ? `They tore out in ${p.broke} of ${n}; the model assumes about ${force(1000, S.units)} of strength.` : ''}`)),
    complete() && rows.length ? h('button', { type: 'button', class: 'go wide', 'data-k': 'find', onclick: () => (S.found || S.fixing ? go('fix') : void findFixes()) }, 'Find what helps most') : null,
    h('p', { class: 'fine' }, 'An educational estimate, not an engineering assessment. It says nothing about whether the building stands. ', h('a', { href: './how.html#limits' }, 'What the model leaves out')),
  ]
}
function fixTab() {
  const s = S.sum
  if (!complete() || !s) return h('p', { class: 'hint' }, S.runs.length ? 'Waiting for all 48 shakes to finish.' : 'Shake the room first. Then the model tries each fix against the same 48 shakes and ranks them.')
  const F = S.found, ranked = F?.ranked ?? []
  if (!F && !S.fixing) return [h('p', { class: 'hint' }, s.harm.k || Object.values(s.topple).some(t => t.k) ? 'The model can try every simple fix against the same 48 shakes and rank them.' : 'Nothing goes wrong at this strength, so there is nothing to rank. Try a stronger shake.'), s.harm.k || Object.values(s.topple).some(t => t.k) ? h('button', { type: 'button', class: 'go wide', 'data-k': 'find', onclick: () => void findFixes() }, 'Find what helps most') : null]
  const P = S.plan, tot = s.n, bar1 = (r: Rate) => h('span', { class: 'meter', 'aria-hidden': 'true' }, h('i', { style: `width:${100 * r.p}%` }))
  const names = (l: Fix[]) => l.map(f => fixTitle(S.room, f.kind, f.item)).map((n, i) => i ? n[0].toLowerCase() + n.slice(1) : n).join('; ') + '.'
  const use = (r: Room, m: string) => { S.undo = S.room; S.tab = 'room'; setRoom(r, false); say(m) }
  return [
    P?.steps.length ? h('section', { class: 'plan' }, h('p', { class: 'big' }, h('b', null, `${s.harm.k} \u2192 ${P.steps[P.steps.length - 1].harm.k}`), ` of ${tot} shakes end badly`), h('p', { class: 'under' }, `after ${P.steps.length === 1 ? 'one change' : P.steps.length + ' changes'}, tested together. Floor that gets hit: ${pc(s.floor)} \u2192 ${pc(P.steps[P.steps.length - 1].floor)}.`),
      h('ol', { class: 'stairs' }, P.steps.map(q => h('li', null, h('span', null, fixTitle(S.room, q.fix.kind, q.fix.item)), h('em', null, `${q.harm.k}`), bar1(q.harm)))),
      S.fixing ? null : h('p', { class: 'fresh' }, S.fresh ? ['On ', h('b', null, `${N} new shakes`), ` that played no part in the choice: ${S.fresh[0]} \u2192 ${S.fresh[1]}.`] : `Checking the result on ${N} new shakes\u2026`),
      S.fixing ? null : h('div', { class: 'two' }, h('button', { type: 'button', class: 'go', 'data-k': 'cmp', onclick: () => void compare(!S.compare) }, S.compare ? 'Back to one room' : 'Watch before and after'), h('button', { type: 'button', class: 'alt', 'data-k': 'use', onclick: () => use(P.room, 'The room now has these changes. Shake it again to check.') }, 'Use this layout'))) : null,
    S.fixing ? h('div', { class: 'wait' }, h('p', null, !F || F.stage === 'screen' ? `Trying ${F ? F.of : 'every'} simple fixes on the 12 worst shakes.` : F.done < F.of ? `Testing the best ${F.of} on all 48 shakes.` : 'Testing the best fixes together.'), h('progress', { max: 1, value: !F ? 0 : F.stage === 'screen' ? 0.4 * F.done / F.of : F.done < F.of ? 0.4 + 0.4 * F.done / F.of : 0.85, 'aria-label': 'Progress' })) : !P?.steps.length ? h('p', { class: 'hint' }, 'None of the simple fixes helped in the model. Try moving the tall furniture yourself.') : null,
    ranked.length ? [h('h2', null, 'Each fix on its own'), h('ol', { class: 'fixes' }, ranked.map(f => h('li', null, h('div', null, h('b', null, fixTitle(S.room, f.fix.kind, f.fix.item)), h('em', null, `${s.harm.k} \u2192 ${f.harm.k}`)),
      h('p', null, f.gain > 0 ? `Prevents ${Math.round(f.gain * tot)} of the ${s.harm.k} bad shakes (95% range ${Math.round(Math.max(0, f.lo) * tot)} to ${Math.round(f.hi * tot)}).` : `Does not change the bad shakes, but ${pc(f.floorGain).replace('0%', 'under 1%')} less of the floor gets hit.`),
      h('p', { class: 'act' }, h('button', { type: 'button', class: 'plain', 'data-k': 'u' + f.fix.id, onclick: () => use(applyFix(S.room, f.fix), 'Done. Shake the room again to see the difference.') }, 'Apply this one'), h('a', { href: GUIDE[f.fix.kind].url, target: '_blank', rel: 'noopener' }, `Advice: ${GUIDE[f.fix.kind].who}`)))))] : null,
    F?.minor.length ? h('p', { class: 'hint' }, h('b', null, 'Helped less on the 12 worst shakes: '), names(F.minor)) : null,
    F?.idle.length ? h('p', { class: 'hint' }, h('b', null, 'Made no difference here: '), names(F.idle)) : null,
    h('p', { class: 'fine' }, 'A fix ranks higher when fewer shakes end badly, then when less floor gets hit. ', h('a', { href: './how.html#fixes' }, 'How the ranking works')),
  ]
}

/* ---------- start ---------- */
function header() {
  const u = $('#units'); u.textContent = S.units === 'metric' ? 'Metric' : 'Imperial'; u.setAttribute('aria-label', `Units: ${u.textContent}. Change`)
}
async function main() {
  header()
  try {
    const get = async (f: string) => { const r = await fetch(new URL('./data/' + f, document.baseURI)); if (!r.ok) throw new Error(f + ' ' + r.status); return r }
    const [index, bin] = await Promise.all([get('motions.json').then(r => r.json() as Promise<MotionIndex>), get('motions.bin').then(r => r.arrayBuffer())])
    lib = readMotions(index, bin)
    const size = Number(q.get('workers')) || Math.min(8, Math.max(2, (navigator.hardwareConcurrency || 4) - 2))
    pool = new Pool(index, bin, size, why => { console.warn(why); say('This browser could not start the simulation. Try a current Chrome, Edge, Firefox or Safari.') })
  } catch (e) { panel.replaceChildren(h('div', { class: 'body' }, h('h2', null, 'The recordings did not load'), h('p', { class: 'hint' }, 'Check the connection, then try again.'), h('button', { type: 'button', class: 'go wide', onclick: () => location.reload() }, 'Try again'))); console.warn(e); return }
  await document.fonts.load('400 20px "Geologica Variable"').catch(() => undefined)
  if (q.get('gl') !== '0' && Stage.supported()) try { stage = new Stage($<HTMLCanvasElement>('#gl')) } catch (e) { console.warn(e) }
  if (!stage) S.view = 'plan'
  if (stage) { stage.onFrame = tick; stage.onPick = pick; stage.onDrag = dragTo }
  $('#units').onclick = () => { S.units = S.units === 'metric' ? 'imperial' : 'metric'; store.set('units', S.units); header(); stage?.setUnits(S.units); drawPanel(); drawBar(); redraw() }
  $('#share').onclick = async () => { const u = new URL(location.href); u.search = ''; u.hash = 'r=' + encodeRoom(S.room); history.replaceState(null, '', u); try { await navigator.clipboard.writeText(u.href); say('Link copied. It holds the whole room; nothing is uploaded.') } catch { say('The link is now in the address bar.') } }
  addEventListener('hashchange', () => { const r = decodeRoom(location.hash.slice(3)); if (r) { S.tab = 'room'; setRoom(r, false) } })
  // the plan can be dragged too, and the wall of shakes can be clicked
  flat.addEventListener('pointerdown', e => {
    const b = flat.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, I = insets()
    if (S.view === 'all') { const L = wallLayout(S.room, S.runs.length, b.width - I.left - I.right, b.height - I.top - I.bottom); const k = S.runs.findIndex((_, i) => { const a = L.at(i), u = x - I.left - a.x, v = y - I.top - a.y; return u > 0 && v > 0 && u < S.room.w * L.s && v < S.room.d * L.s }); if (k >= 0 && S.runs[k]) void replay(k).then(() => { layout(); drawBar() }).catch(quiet); return }
    if (S.tab !== 'room') return
    const u = (x - viewBox.x) / viewBox.s, v = (y - viewBox.y) / viewBox.s, t = [...S.room.items].sort((a, c) => c.h - a.h).find(i => { const [w, d] = foot(i); return Math.abs(u - i.x) < w / 2 && Math.abs(v - i.z) < d / 2 }); pick(t?.id ?? null); if (t) { planDrag = t.id; flat.setPointerCapture(e.pointerId); grab = { dx: t.x - u, dz: t.z - v } }
  })
  flat.addEventListener('pointermove', e => { if (!planDrag) return; const b = flat.getBoundingClientRect(); dragTo(planDrag, (e.clientX - b.left - viewBox.x) / viewBox.s + grab.dx, (e.clientY - b.top - viewBox.y) / viewBox.s + grab.dz, false) })
  flat.addEventListener('pointerup', () => { if (planDrag) { const id = planDrag; planDrag = null; dragTo(id, 0, 0, true) } })
  addEventListener('resize', () => { layout(); drawWave() })
  drawPanel(); drawBar(); showRoom(false); requestAnimationFrame(() => { layout(); stage?.frame() }); document.body.dataset.ready = '1'
  if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => undefined)
  if (import.meta.env.DEV || q.has('test')) Object.assign(window, { app: { S, stage: () => stage, replay, compare, applyAll, box: () => viewBox } })
}
let grab = { dx: 0, dz: 0 }
void main()
