import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { defineConfig } from 'vite'

/** after the build, write a service worker that keeps every built file for offline use */
const offline = () => ({
  name: 'offline', apply: 'build' as const,
  closeBundle() {
    const files = (d: string): string[] => readdirSync(d).flatMap(f => (statSync(d + '/' + f).isDirectory() ? files(d + '/' + f) : [d + '/' + f]))
    const list = files('dist').filter(f => !/sw\.js$|\.map$|-(cyrillic|greek|vietnamese)[^/]*\.woff2$/.test(f)).map(f => './' + f.slice(5)), v = createHash('sha256'); for (const f of list) v.update(readFileSync('dist/' + f.slice(2)))
    writeFileSync('dist/sw.js', `const C='what-falls-${v.digest('hex').slice(0, 12)}',F=${JSON.stringify(['./', ...list])};
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n!==C&&n.startsWith('what-falls-')).map(n=>caches.delete(n)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==location.origin)return;e.respondWith(caches.match(e.request,{ignoreSearch:true}).then(r=>r||fetch(e.request)))});
`)
  },
})
export default defineConfig({ base: './', worker: { format: 'es' }, build: { target: 'es2022', chunkSizeWarningLimit: 6000, rollupOptions: { input: ['index.html', 'how.html'] } }, plugins: [offline()], server: { port: 8104, strictPort: true }, preview: { port: 8104, strictPort: true } })
