import { readFileSync } from 'node:fs'
import { readMotions } from '../src/core/motion.ts'
const at = (f: string) => new URL('../public/data/' + f, import.meta.url)
export function loadLib() { const b = readFileSync(at('motions.bin')); return readMotions(JSON.parse(readFileSync(at('motions.json'), 'utf8')), b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer) }
