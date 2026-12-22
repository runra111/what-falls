// Main flow in a real browser, on the built site served from a sub-path: npm run build && npm run test:browser
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
const BASE = '/what-falls/', PORT = 8104, types = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', woff2: 'font/woff2', webmanifest: 'application/manifest+json' }
const server = createServer(async (q, r) => {
  const p = new URL(q.url, 'http://x').pathname; if (!p.startsWith(BASE)) { r.writeHead(404).end(); return }
  const f = p.slice(BASE.length) || 'index.html'; try { const b = await readFile(new URL('../dist/' + f, import.meta.url)); r.writeHead(200, { 'content-type': types[f.split('.').pop()] ?? 'application/octet-stream' }).end(b) } catch { r.writeHead(404).end() }
}).listen(PORT)
const url = `http://localhost:${PORT}${BASE}`, browser = await chromium.launch({ channel: process.env.CHANNEL ?? 'msedge', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] })
let bad = 0; const step = async (n, f) => { const t = Date.now(); try { await f(); console.log('ok  ', n, `(${((Date.now() - t) / 1000).toFixed(1)} s)`) } catch (e) { bad++; console.log('FAIL', n, '\n    ', e.message.split('\n').slice(0, 4).join('\n     ')) } }
const open = async (o, path = '?test&workers=4') => { const c = await browser.newContext(o), p = await c.newPage(), errors = []; p.on('console', m => m.type() === 'error' && errors.push(m.text())); p.on('pageerror', e => errors.push(e.message)); await p.goto(url + path); if (!path.startsWith('how')) await p.waitForSelector('body[data-ready]'); return { c, p, errors } }
const finished = p => p.waitForFunction(() => app.S.sum && app.S.runs.every(Boolean), null, { timeout: 90000 }), count = p => p.evaluate(() => app.S.sum.harm.k), fits = async p => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'page is wider than the screen')

for (const [w, hgt] of [[1440, 900], [390, 844]]) {
  const { c, p, errors } = await open({ viewport: { width: w, height: hgt }, isMobile: w < 500, hasTouch: w < 500 }); let link, k0
  await step(`${w}: opens on the tool, nothing overflows`, async () => { assert.equal(await p.locator('h1').innerText(), 'What falls in your room?'); assert.ok(await p.locator('#gl').isVisible()); await fits(p) })
  await step(`${w}: edit furniture, units, add and remove`, async () => {
    await p.click('.list li:nth-child(3) button'); await p.fill('[data-k=h]', '190'); await p.keyboard.press('Tab'); assert.equal(await p.evaluate(() => app.S.room.items[2].h), 1.9); await p.click('[data-k=back]')
    await p.click('#units'); assert.match(await p.locator('.list li:nth-child(3) small').innerText(), /6\u2032 3\u2033 high/); await p.click('#units')
    const n = await p.locator('.list li').count(); await p.selectOption('[data-k=add]', 'nightstand'); await p.click('[data-k=del]'); assert.equal(await p.locator('.list li').count(), n); await p.click('[data-k=pbedroom]', { force: true })
  })
  await step(`${w}: 48 shakes run and are counted`, async () => { await p.click('[data-k=go]'); await finished(p); k0 = await count(p); assert.ok(k0 > 0 && k0 < 48); await p.waitForTimeout(400); assert.match(await p.locator('.big').innerText(), new RegExp(`${k0} of 48`)); assert.equal(await p.locator('.dots button').count(), 48); assert.equal(await p.locator('.dots .bad').count(), k0); await fits(p) })
  await step(`${w}: replay another shake, pause, scrub, all shakes, plan`, async () => { await p.click('[data-k=dot14]'); await p.waitForFunction(() => app.S.play?.k === 14); await p.click('[data-k=play]'); assert.equal(await p.evaluate(() => app.S.play.on), false); await p.locator('#seek').focus(); await p.keyboard.press('ArrowRight'); await p.click('[data-k=vall]'); await p.waitForTimeout(500); assert.ok(await p.locator('#flat').isVisible()); await p.click('[data-k=vplan]'); await p.click('[data-k=v3d]'); assert.ok(await p.locator('#gl').isVisible()) })
  if (w > 1000) {
    await step(`${w}: fixes are ranked, combined, checked on new shakes and compared`, async () => {
      await p.click('[data-k=find]'); await p.waitForFunction(() => app.S.fresh, null, { timeout: 200000 }); const r = await p.evaluate(() => ({ g: app.S.found.ranked.map(f => f.gain), end: app.S.plan.steps.at(-1).harm.k, fresh: app.S.fresh })); console.log('      ', k0, '->', r.end, '; new shakes', r.fresh.join(' -> ')); assert.ok(r.end < k0 && r.fresh[1] < r.fresh[0]); assert.deepEqual(r.g, [...r.g].sort((a, b) => b - a))
      await p.click('[data-k=cmp]'); await p.waitForFunction(() => app.S.play?.runs.length === 2, null, { timeout: 20000 }); assert.equal(await p.locator('#tags span').count(), 2); await p.click('[data-k=use]'); await p.click('[data-k=go]'); await finished(p); assert.equal(await count(p), r.end)
    })
  }
  await step(`${w}: a copied link gives the same room and the same count`, async () => { await p.click('[data-k=tabroom]'); await p.click('[data-k=pbedroom]', { force: true }); await p.click('#share'); link = p.url(); assert.match(link, /#r=/); const o = await open({ viewport: { width: w, height: hgt } }, '?test&workers=4' + new URL(link).hash); await o.p.click('[data-k=go]'); await finished(o.p); assert.equal(await count(o.p), k0); await o.c.close() })
  await step(`${w}: works offline after the first visit`, async () => { await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForFunction(async () => (await caches.keys()).length > 0); await p.waitForTimeout(800); await c.setOffline(true); await p.reload(); await p.waitForSelector('body[data-ready]', { timeout: 15000 }); await c.setOffline(false) })
  await step(`${w}: no console errors`, async () => assert.deepEqual(errors, [])); await c.close()
  await step(`${w}: method page and its live checks`, async () => { const o = await open({ viewport: { width: w, height: hgt } }, 'how.html'); await fits(o.p); assert.equal(await o.p.locator('#records tr').count(), 6); if (w > 1000) { await o.p.click('#run'); await o.p.waitForFunction(() => document.querySelector('#state').textContent.startsWith('Done'), null, { timeout: 90000 }); console.log('      ', await o.p.locator('#state').innerText()) } assert.deepEqual(o.errors, []); await o.c.close() })
}
await step('without WebGL the plan is used, and a piece can be dragged', async () => { const o = await open({ viewport: { width: 1200, height: 800 } }, '?test&workers=4&gl=0'); assert.ok(await o.p.locator('#flat').isVisible()); const b = await o.p.evaluate(() => { const i = app.S.room.items[4], v = app.box(); return { x: v.x + i.x * v.s, y: v.y + i.z * v.s, was: i.x } }); await o.p.mouse.move(b.x, b.y); await o.p.mouse.down(); await o.p.mouse.move(b.x + 60, b.y, { steps: 6 }); await o.p.mouse.up(); assert.ok(await o.p.evaluate(() => app.S.room.items[4].x) > b.was + 0.1); await o.c.close() })
await step('reduced motion: the whole run works', async () => { const o = await open({ viewport: { width: 1200, height: 800 }, reducedMotion: 'reduce' }); await o.p.click('[data-k=go]'); await finished(o.p); assert.deepEqual(o.errors, []); await o.c.close() })
await step('if the recordings fail to load, it says so and offers a retry', async () => { const c = await browser.newContext({ serviceWorkers: 'block' }), p = await c.newPage(); await p.route('**/motions.bin', r => r.abort()); await p.goto(url); await p.waitForSelector('text=The recordings did not load'); assert.ok(await p.getByRole('button', { name: 'Try again' }).isVisible()); await c.close() })
await browser.close(); server.close(); console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0)
