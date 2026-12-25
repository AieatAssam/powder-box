// The book of discoveries: every reaction the engine can report, with a hint before it is found and the story after.
import { REACTION_COUNT } from './types';

const KEY = 'powderbox.found';
/** In the order of the R ids: name, hint, what happened. */
export const ENTRIES: [name: string, hint: string, story: string][] = [
  ['Glassblower', 'Sand and a great deal of heat', 'Sand fused into glass.'],
  ['New ground', 'Lava meets water, ice or snow', 'The lava cooled into stone.'],
  ['Kettle', 'Water and heat', 'Water boiled away as steam.'],
  ['Cold snap', 'Water next to ice', 'The ice spread through the water.'],
  ['Thaw', 'Ice or snow, and heat', 'It melted back into water.'],
  ['First leaf', 'A seed that finds water', 'The seed sprouted.'],
  ['Out of the ashes', 'A seed on ash', 'Ash fed the seed without a drop of water.'],
  ['Burnt out', 'Wood and patience', 'The wood burned down to ash.'],
  ['Bang', 'A heap of gunpowder and a flame', 'Packed powder went off.'],
  ['Demolition', 'TNT and a flame', 'The TNT blew.'],
  ['One after another', 'TNT near TNT', 'One blast set off the next.'],
  ['Showtime', 'A firework and a flame', 'The rocket went up and burst.'],
  ['Eaten away', 'Acid on almost anything', 'Acid dissolved what it touched.'],
  ['Bad air', 'Acid at work', 'Dissolving things gave off gas.'],
  ['Watered down', 'Acid and water', 'Water made the acid harmless.'],
  ['Shoal', 'Fish and something to eat', 'Well-fed fish had young.'],
  ['Fish supper', 'Fish and heat', 'The fish was cooked.'],
  ['Cloudburst', 'Steam with time to cool', 'Steam turned back into water and rained.'],
  ['Back to the forge', 'Stone and lava, for a long time', 'Lava melted the stone again.'],
  ['Petrified lightning', 'Lightning and sand', 'The strike fused the sand to glass.'],
  ['Fire brigade', 'Burning wood and water', 'Water put the fire out.'],
  ['Oil fire', 'Oil and a flame', 'The oil caught.'],
  ['Gas leak', 'Gas and a spark', 'The gas went up in one breath.'],
  ['Copycat', 'A clone and anything', 'The clone learned what to pour.'],
  ['Timber', 'Take away what holds something up', 'It lost its footing and came down.'],
  ['Live wire', 'Metal and electricity', 'The current ran along the metal.'],
  ['Circuit', 'A battery, metal, and something that burns', 'The pulse ran down the wire and lit it.'],
  ['Set in stone', 'Cement and a little time', 'The cement hardened.'],
  ['Flash freeze', 'Cryo and water', 'Cryo froze the water at a touch.'],
  ['Quenched', 'Cryo and lava', 'Cryo turned the lava to stone.'],
  ['Winter', 'Steam and cryo', 'Cryo turned the steam to snow.'],
  ['White heat', 'Thermite and a flame', 'Burning thermite cut through what was under it.'],
  ['Uninvited', 'Termites and wood', 'The termites ate, and there were more of them.'],
  ['Rubble', 'A blast near stone', 'Rock broke into gravel.'],
  ['Smashed', 'Something brittle and a hard landing', 'It broke into pieces.'],
  ['Thirst', 'A plant and water', 'The plant drank and grew.'],
];

export class Book {
  readonly found: Set<number>;
  constructor() {
    let ids: unknown = [];
    try { ids = JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { /* storage blocked */ }
    this.found = new Set((Array.isArray(ids) ? ids : []).filter((n) => Number.isInteger(n) && n >= 0 && n < REACTION_COUNT));
  }

  /** Notes what was seen and returns the entries that are new. */
  see(ids: number[]): number[] {
    const fresh = ids.filter((n) => !this.found.has(n) && ENTRIES[n]);
    if (fresh.length === 0) return fresh;
    for (const n of fresh) this.found.add(n);
    try { localStorage.setItem(KEY, JSON.stringify([...this.found])); } catch { /* best effort */ }
    return fresh;
  }
}
