/** A small pool of simulation workers. Jobs can be cancelled as a group when the room changes. */
import type { MotionIndex, Shake } from './core/motion.ts'
import type { Room } from './core/room.ts'
import type { RunResult } from './core/simulate.ts'

export class Cancelled extends Error {}
export interface Batch { cancelled: boolean }
interface Task { room: Room; shake: Shake; record: number; batch: Batch; ok: (r: RunResult) => void; no: (e: Error) => void }

export class Pool {
  size: number
  private idle: Worker[] = []
  private queue: Task[] = []
  private busy = new Map<number, Task>()
  private next = 1
  constructor(index: MotionIndex, bin: ArrayBuffer, size: number, onFail: (why: string) => void) {
    this.size = size
    for (let i = 0; i < size; i++) {
      const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
      w.onerror = e => onFail(e.message || 'The simulation could not start.')
      w.onmessage = e => {
        const m = e.data
        if (m.failed) return onFail(m.failed)
        if (!m.ready) { const t = this.busy.get(m.id)!; this.busy.delete(m.id); if (t.batch.cancelled) t.no(new Cancelled()); else if (m.error) t.no(new Error(m.error)); else t.ok(m.r) }
        this.idle.push(w); this.pump()
      }
      w.postMessage({ lib: { index, bin } })
    }
  }
  private pump() {
    while (this.idle.length && this.queue.length) {
      const t = this.queue.shift()!; if (t.batch.cancelled) { t.no(new Cancelled()); continue }
      const id = this.next++; this.busy.set(id, t); this.idle.pop()!.postMessage({ id, room: t.room, shake: t.shake, record: t.record })
    }
  }
  one(room: Room, shake: Shake, batch: Batch, record = 0, first = false) {
    return new Promise<RunResult>((ok, no) => { const t = { room, shake, record, batch, ok, no }; if (first) this.queue.unshift(t); else this.queue.push(t); this.pump() })
  }
  many(room: Room, shakes: Shake[], batch: Batch, record = 0, onEach?: (r: RunResult, k: number) => void) {
    return Promise.all(shakes.map((s, k) => this.one(room, s, batch, record).then(r => { onEach?.(r, k); return r })))
  }
}
