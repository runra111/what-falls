type Child = Node | string | number | null | undefined | false | Child[]
type Props = Record<string, unknown>
/** a tiny element builder: on* are listeners, data-k marks what keeps focus when a panel is redrawn */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props | null = null, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener)
    else if (k in e && !['list', 'for'].includes(k) && !k.includes('-')) (e as unknown as Props)[k] = v
    else e.setAttribute(k === 'for_' ? 'for' : k, v === true ? '' : String(v))
  }
  const put = (c: Child) => { if (Array.isArray(c)) c.forEach(put); else if (c !== null && c !== undefined && c !== false) e.append(c instanceof Node ? c : String(c)) }
  kids.forEach(put); return e
}
export function swap(box: HTMLElement, ...kids: Child[]) {
  const a = document.activeElement as HTMLElement | null, key = a && box.contains(a) ? a.dataset.k : undefined, top = box.scrollTop
  box.replaceChildren(h('div', null, ...kids)); box.scrollTop = top
  if (key) box.querySelector<HTMLElement>(`[data-k="${key}"]`)?.focus({ preventScroll: true })
}
export const $ = <T extends HTMLElement = HTMLElement>(q: string) => document.querySelector<T>(q)!
