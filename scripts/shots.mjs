// Screenshots (3:2) from the running preview, and the PDF deck: node scripts/shots.mjs [deck]
import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
const D = 'submission/shots/', b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] })
if (process.argv[2] !== 'deck') {
  const p = await (await b.newContext({ viewport: { width: 1350, height: 900 }, deviceScaleFactor: 4 / 3, locale: 'en-US' })).newPage(), snap = async n => { await p.mouse.move(5, 500); await p.waitForTimeout(1800); await p.screenshot({ path: D + n + '.jpg', type: 'jpeg', quality: 90 }) }, ended = () => p.waitForFunction(() => app.S.play && !app.S.play.on, null, { timeout: 60000 })
  await p.goto('http://localhost:8104/?test&workers=4'); await p.waitForSelector('body[data-ready]'); await snap('5-set-up-your-room')
  await p.click('[data-k=go]'); await p.waitForFunction(() => app.S.runs.length && app.S.runs.every(Boolean), null, { timeout: 90000 }); await ended(); await snap('1-after-the-shake')
  await p.click('[data-k=vall]'); await p.waitForTimeout(19000); await p.click('[data-k=play]'); await snap('2-all-48-shakes')
  await p.click('[data-k=find]'); await p.waitForFunction(() => app.S.fresh, null, { timeout: 200000 }); await p.click('[data-k=cmp]'); await p.waitForFunction(() => app.S.play?.on); await ended(); await p.evaluate(() => document.querySelector('#panel').scrollTo(0, 0)); await snap('3-before-and-after')
  await p.goto('http://localhost:8104/how.html'); await p.click('#run'); await p.waitForFunction(() => document.querySelector('#state').textContent.startsWith('Done'), null, { timeout: 90000 }); await p.evaluate(() => { document.querySelector('#checks').scrollIntoView(); scrollBy(0, 40) }); await snap('4-physics-checks')
}
const p = await b.newPage(); await p.goto(pathToFileURL('submission/deck.html').href); await p.evaluate(() => document.fonts.ready); await p.pdf({ path: 'submission/deck.pdf', width: '1600px', height: '900px', printBackground: true }); await b.close()
