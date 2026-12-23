import { overlaps } from './time.ts';
import type { RoomType, Slots } from './types.ts';

/** How many more rooms of a type fit, on the fullest night of the stay. A type without its own count shares what is left of the total. */
export function roomsLeft(types: RoomType[], total: number, name: string, slots: Slots): number {
  const type = types.find((x) => x.name === name);
  if (!type) return 0;
  let left = Infinity;
  for (let from = slots[0]; from < slots[1]; from += 2) {
    const used = (list: Slots[]) => list.filter((b) => overlaps(b, [from, from + 2])).length;
    left = Math.min(left, (type.rooms ?? total) - used(type.busy), total - used(types.flatMap((x) => x.busy)));
  }
  return left;
}
