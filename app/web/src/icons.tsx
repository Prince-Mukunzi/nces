import Alert02Icon from '@hugeicons/core-free-icons/Alert02Icon';
import ArrowDown01Icon from '@hugeicons/core-free-icons/ArrowDown01Icon';
import ArrowRight01Icon from '@hugeicons/core-free-icons/ArrowRight01Icon';
import BedDoubleIcon from '@hugeicons/core-free-icons/BedDoubleIcon';
import BubbleChatIcon from '@hugeicons/core-free-icons/BubbleChatIcon';
import Building03Icon from '@hugeicons/core-free-icons/Building03Icon';
import Calendar03Icon from '@hugeicons/core-free-icons/Calendar03Icon';
import Call02Icon from '@hugeicons/core-free-icons/Call02Icon';
import Cancel01Icon from '@hugeicons/core-free-icons/Cancel01Icon';
import CheckmarkCircle02Icon from '@hugeicons/core-free-icons/CheckmarkCircle02Icon';
import Clock01Icon from '@hugeicons/core-free-icons/Clock01Icon';
import Coffee01Icon from '@hugeicons/core-free-icons/Coffee01Icon';
import CustomerService01Icon from '@hugeicons/core-free-icons/CustomerService01Icon';
import Dish01Icon from '@hugeicons/core-free-icons/Dish01Icon';
import HandPrayerIcon from '@hugeicons/core-free-icons/HandPrayerIcon';
import Image01Icon from '@hugeicons/core-free-icons/Image01Icon';
import ListViewIcon from '@hugeicons/core-free-icons/ListViewIcon';
import MapsLocation01Icon from '@hugeicons/core-free-icons/MapsLocation01Icon';
import Notebook01Icon from '@hugeicons/core-free-icons/Notebook01Icon';
import Restaurant01Icon from '@hugeicons/core-free-icons/Restaurant01Icon';
import Search01Icon from '@hugeicons/core-free-icons/Search01Icon';
import ShoppingBag01Icon from '@hugeicons/core-free-icons/ShoppingBag01Icon';
import SoftDrink01Icon from '@hugeicons/core-free-icons/SoftDrink01Icon';
import SmartPhone01Icon from '@hugeicons/core-free-icons/SmartPhone01Icon';
import TentIcon from '@hugeicons/core-free-icons/TentIcon';
import Tick02Icon from '@hugeicons/core-free-icons/Tick02Icon';
import UmbrellaIcon from '@hugeicons/core-free-icons/UmbrellaIcon';
import UserMultipleIcon from '@hugeicons/core-free-icons/UserMultipleIcon';
import UserShield01Icon from '@hugeicons/core-free-icons/UserShield01Icon';
import WifiDisconnected01Icon from '@hugeicons/core-free-icons/WifiDisconnected01Icon';
import { createElement } from 'preact';
import type { teamDrawings } from './icons-team.ts';

const guestDrawings = {
  care: HandPrayerIcon,
  guests: UserMultipleIcon,
  orders: ShoppingBag01Icon,
  menu: Restaurant01Icon,
  people: UserShield01Icon,
  log: Notebook01Icon,
  event: Calendar03Icon,
  food: Dish01Icon,
  tent: TentIcon,
  igitaka: UmbrellaIcon,
  room: BedDoubleIcon,
  hall: Building03Icon,
  desk: CustomerService01Icon,
  map: MapsLocation01Icon,
  cup: Coffee01Icon,
  bottle: SoftDrink01Icon,
  talk: BubbleChatIcon,
  list: ListViewIcon,
  search: Search01Icon,
  close: Cancel01Icon,
  tick: Tick02Icon,
  done: CheckmarkCircle02Icon,
  call: Call02Icon,
  clock: Clock01Icon,
  phone: SmartPhone01Icon,
  next: ArrowRight01Icon,
  down: ArrowDown01Icon,
  offline: WifiDisconnected01Icon,
  picture: Image01Icon,
  alert: Alert02Icon,
};
export type IconName = keyof typeof guestDrawings | keyof typeof teamDrawings;

type Drawing = typeof guestDrawings.close;
const drawings: Partial<Record<IconName, Drawing>> = { ...guestDrawings };
export const addDrawings = (more: Partial<Record<IconName, Drawing>>) => void Object.assign(drawings, more);

const dashed = (key: string) => key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

export function Icon({ name, size = 24 }: { name: IconName; size?: number }) {
  return (
    <svg class="icon" aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none">
      {(drawings[name] ?? []).map(([tag, { key, ...shape }]) => createElement(tag, { key, ...Object.fromEntries(Object.entries(shape).map(([k, v]) => [dashed(k), v])) }))}
    </svg>
  );
}

export const Glyph = ({ name, tone = '' }: { name: IconName; tone?: string }) => <span class={`glyph ${tone}`}><Icon name={name} size={28} /></span>;
