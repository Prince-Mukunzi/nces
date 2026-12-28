import type { OrderKind, OrderStatus, Role } from './types.ts';

/** Room money belongs to the hotel. It never goes through the church's Paypack account or MoMo code. */
export const HOTEL = 'DOVE Hotel';
/** Works for the hotel: sees and handles rooms only. The desk and admins already handle everything. */
export const hotelOnly = (roles: Role[]) => roles.includes('hotel') && !roles.includes('money') && !roles.includes('admin');
export const forHotel = (kind: OrderKind) => kind === 'room';

/** Money held that is not owed to the church: all of it once an order has ended, otherwise only the extra. */
export const toGiveBack = (status: OrderStatus, total: number, held: number) =>
  Math.max(0, status === 'cancelled' || status === 'expired' ? held : held - total);
