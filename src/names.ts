import type { FixKind } from './core/ensemble.ts'
import type { Item, Kind, Room, Top } from './core/room.ts'
export const NAME: Record<Kind, string> = { bed: 'Bed', sofa: 'Sofa', wardrobe: 'Wardrobe', bookcase: 'Bookcase', chest: 'Chest of drawers', tvunit: 'TV unit', fridge: 'Fridge', desk: 'Desk', nightstand: 'Bedside table', wallshelf: 'Wall shelf' }
export const TOP: Record<Top, string> = { none: 'Nothing', boxes: 'Boxes', tv: 'TV or monitor', lamp: 'Lamp', vase: 'Vase' }
export const MMI: Record<number, [string, string]> = { 6: ['VI', 'Strong'], 7: ['VII', 'Very strong'], 8: ['VIII', 'Severe'], 9: ['IX', 'Violent'] }
/** "Bookcase", or "Bookcase 2" when there are several */
export function label(room: Room, i: Item) { const same = room.items.filter(o => o.kind === i.kind); return NAME[i.kind] + (same.length > 1 ? ' ' + (same.indexOf(i) + 1) : '') }
export const the = (room: Room, id: string) => { const i = room.items.find(o => o.id === id); return i ? 'the ' + label(room, i).toLowerCase().replace('tv', 'TV') : 'it' }
export function fixTitle(room: Room, kind: FixKind, id: string) {
  const t = the(room, id), shelf = room.items.find(i => i.id === id)?.kind === 'bookcase'
  return { anchor: `Bracket ${t} to the wall`, low: shelf ? `Put the heavy books at the bottom of ${t}` : `Keep heavy things low in ${t}`, top: `Clear the top of ${t}`, move: `Move ${t}`, moveBed: `Move ${t}`, empty: `Empty ${t}` }[kind]
}
export interface Guide { who: string; url: string }
export const GUIDE: Record<FixKind, Guide> = {
  anchor: { who: 'Natural Hazards Commission, New Zealand', url: 'https://www.naturalhazards.govt.nz/be-prepared/tenants/secure-tall-and-heavy-furniture/' },
  low: { who: 'Ready.gov, USA', url: 'https://www.ready.gov/earthquakes' },
  top: { who: 'Ready.gov, USA', url: 'https://www.ready.gov/earthquakes' },
  move: { who: 'Earthquake Country Alliance, USA', url: 'https://www.earthquakecountry.org/step1/' },
  moveBed: { who: 'Civil Protection Department, Italy', url: 'https://emergenze.protezionecivile.gov.it/static/eeb63f30b2a5c7cfd35a1f3c52a00092/Pieg_IoNonRischioDPC2012.pdf' },
  empty: { who: 'Earthquake Country Alliance, USA', url: 'https://www.earthquakecountry.org/step1/' },
}
