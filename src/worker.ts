/** Worker: loads the recordings once, then simulates one shake per message. */
import { readMotions, type MotionLib, type Shake } from './core/motion.ts'
import type { Room } from './core/room.ts'
import { initPhysics, runShake } from './core/simulate.ts'

let lib: MotionLib
export interface Job { id: number; room: Room; shake: Shake; record: number }
const post = self.postMessage as (m: unknown, t?: Transferable[]) => void
self.onmessage = async (e: MessageEvent) => {
  const m = e.data
  if (m.lib) { try { lib = readMotions(m.lib.index, m.lib.bin); await initPhysics(); post({ ready: true }) } catch (x) { post({ failed: String(x) }) } return }
  const j = m as Job
  try { const r = runShake(j.room, lib, j.shake, { record: j.record }); post({ id: j.id, r }, r.traj ? [r.traj.data.buffer] : []) } catch (x) { post({ id: j.id, error: String(x) }) }
}
