import { freeRocking, heapEnergy, overturning, sliding, tippingThreshold } from './core/checks.ts'
import { readMotions } from './core/motion.ts'
import { initPhysics } from './core/simulate.ts'
self.onmessage = async e => {
  try {
    await initPhysics(); const { index, bin } = e.data, lib = readMotions(index, bin)
    for (const [b, h] of [[0.6, 2.1], [0.4, 2], [0.28, 2]]) { const t = tippingThreshold(b, h); postMessage({ kind: 'tip', b, h, ...t }) }
    postMessage({ kind: 'slide', ...sliding(0.4, 1.5) }); postMessage({ kind: 'heap', ...heapEnergy() }); postMessage({ kind: 'rock', ...freeRocking(0.6, 2.1) })
    for (const g of [0.2, 0.3, 0.4, 0.6, 0.8, 1]) postMessage({ kind: 'over', ...overturning(lib, [[0.28, 1.8], [0.4, 1.8], [0.58, 2.2]], [g])[0] })
    postMessage({ kind: 'done' })
  } catch (x) { postMessage({ kind: 'failed', why: String(x) }) }
}
