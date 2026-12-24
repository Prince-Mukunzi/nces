import type { OrderStatus } from './types.ts';

/** Money held that is not owed to the church: all of it once an order has ended, otherwise only the extra. */
export const toGiveBack = (status: OrderStatus, total: number, held: number) =>
  Math.max(0, status === 'cancelled' || status === 'expired' ? held : held - total);
