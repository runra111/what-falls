// quick look: node scripts/shot.mjs <name> <width> <height> <actions> [query]
import { chromium } from 'playwright-core'
const [, , name, w, h, acts = '', query = 'test&workers=4'] = process.argv
const b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] }), p = await b.newPage({ viewport: { width: +w, height: +h } }), t0 = Date.now()
p.on('console', m => { if (['error', 'warning'].includes(m.type())) console.log(m.type(), m.text().slice(0, 300)) }); p.on('pageerror', e => console.log('pageerror', e.message))
await p.goto('http://localhost:8104/' + (query.includes('html') ? query : '?' + query)); if (!query.includes('html')) await p.waitForSelector('body[data-ready]')
for (const a of acts.split(';').filter(Boolean)) {
  const j = a.indexOf('='), k = j < 0 ? a : a.slice(0, j), v = a.slice(j + 1); if (k === 'wait') await p.waitForTimeout(+v); else if (k === 'click') await p.click(v); else if (k === 'full') await p.waitForFunction(() => app.S.sum && app.S.runs.every(Boolean), null, { timeout: 90000 }); else if (k === 'fixed') await p.waitForFunction(() => app.S.plan && !app.S.fixing, null, { timeout: 110000 }); else if (k === 'shot') await p.screenshot({ path: `.tmp-${v}.png` }); else if (k === "js") console.log(JSON.stringify(await p.evaluate(v))); else if (k === 'played') await p.waitForFunction(() => app.S.play && !app.S.play.on && app.S.play.t >= app.S.play.end, null, { timeout: 90000 })
}
await p.waitForTimeout(1500); await p.screenshot({ path: `.tmp-${name}.png` }); console.log('scroll', await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth]), Date.now() - t0, 'ms'); await b.close()
