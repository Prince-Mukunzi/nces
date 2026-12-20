import type { ComponentChildren } from 'preact';
import { flushSync } from 'preact/compat';
import { useEffect, useState } from 'preact/hooks';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { Button, Empty, type EmptyProps } from './ui.tsx';

export const Tag = ({ tone = '', children }: { tone?: '' | 'good' | 'bad' | 'off' | 'warm'; children: ComponentChildren }) => <span class={`tag ${tone}`}>{children}</span>;

export function SearchBox({ label, value, onValue }: { label: string; value: string; onValue: (v: string) => void }) {
  return (
    <label class="search"><span class="sr">{label}</span><Icon name="search" />
      <input type="search" placeholder={label} value={value} onInput={(e) => onValue(e.currentTarget.value)} />
      {value && <button type="button" aria-label={t('Clear')} onClick={() => onValue('')}><Icon name="close" size={20} /></button>}
    </label>
  );
}

export function Filters<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: { value: T; label: string; count?: number }[]; onPick: (value: T) => void }) {
  return (
    <div class="chips filters" role="group" aria-label={label}>
      {options.map((o) => <button type="button" key={o.value} aria-pressed={o.value === value} onClick={() => onPick(o.value)}>{o.label}{o.count !== undefined && <i>{o.count}</i>}</button>)}
    </div>
  );
}

export type Column<T> = {
  label: string;
  cell: (row: T) => ComponentChildren;
  sort?: (row: T) => string | number;
  num?: boolean;
  spot?: 'main' | 'side' | 'sub' | 'act' | 'extra';
};
type View = 'list' | 'grid';
type Props<T> = {
  name: string;
  rows: T[];
  columns: Column<T>[];
  id: (row: T) => string;
  empty: EmptyProps;
  onOpen?: (row: T) => void;
  urgent?: (row: T) => boolean;
  narrowed?: boolean;
  first?: View;
};

const PAGE = 50;
const saved = (name: string, first: View): View => {
  try { return localStorage.getItem(`view:${name}`) === (first === 'list' ? 'grid' : 'list') ? (first === 'list' ? 'grid' : 'list') : first; } catch { return first; }
};

export function DataView<T>({ name, rows, columns, id, empty, onOpen, urgent, narrowed = false, first = 'list' }: Props<T>) {
  const [view, setView] = useState<View>(() => saved(name, first));
  const [order, setOrder] = useState<{ by: number; down: boolean } | null>(null);
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => {
    const all = () => flushSync(() => setLimit(Infinity));
    addEventListener('beforeprint', all);
    return () => removeEventListener('beforeprint', all);
  }, []);
  const pick = (next: View) => { setView(next); try { localStorage.setItem(`view:${name}`, next); } catch { /* storage can be blocked */ } };

  if (!rows.length) return narrowed ? <Empty icon="search" title={t('Nothing matches.')} text={t('Try another word or filter.')} /> : <Empty {...empty} />;

  const by = order ? columns[order.by]?.sort : undefined;
  const sorted = by ? [...rows].sort((a, b) => {
    const [x, y] = [by(a), by(b)];
    const way = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
    return order?.down ? -way : way;
  }) : rows;
  const sortBy = (n: number) => setOrder(order?.by !== n ? { by: n, down: false } : order.down ? null : { by: n, down: true });

  return (
    <div class="data">
      <div class="row between noprint"><span class="muted">{t('{n} in this list', { n: rows.length })}</span>
        <div class="views" role="group" aria-label={t('View')}>
          <button type="button" aria-pressed={view === 'list'} aria-label={t('List')} onClick={() => pick('list')}><Icon name="list" size={22} /></button>
          <button type="button" aria-pressed={view === 'grid'} aria-label={t('Grid')} onClick={() => pick('grid')}><Icon name="grid" size={22} /></button>
        </div></div>
      <table class={`rows as-${view}`} role="table">
        <thead role="rowgroup"><tr role="row">{columns.map((c, n) => (
          <th key={n} role="columnheader" class={`at-${c.spot ?? 'rest'} ${c.num ? 'figure' : ''}`} aria-sort={order?.by === n ? order.down ? 'descending' : 'ascending' : undefined}>
            {c.sort ? <button type="button" onClick={() => sortBy(n)}>{c.label}<Icon name={order?.by === n ? order.down ? 'down' : 'up' : 'sort'} size={16} /></button> : c.label}
          </th>
        ))}</tr></thead>
        <tbody role="rowgroup">{sorted.slice(0, limit).map((row) => (
          <tr key={id(row)} role="row" class={`${onOpen ? 'opens' : ''} ${urgent?.(row) ? 'urgent' : ''}`}
            onClick={onOpen && ((e: MouseEvent) => { if (!(e.target instanceof Element && e.target.closest('button, a, input, label'))) onOpen(row); })}>
            {columns.map((c, n) => <td key={n} role="cell" data-label={c.label} class={`at-${c.spot ?? 'rest'} ${c.num ? 'figure' : ''}`}>
              {c.spot === 'main' && onOpen ? <button type="button" class="open" onClick={() => onOpen(row)}>{c.cell(row)}</button> : c.cell(row)}
            </td>)}
          </tr>
        ))}</tbody>
      </table>
      {rows.length > limit && <Button kind="light" class="noprint" onClick={() => setLimit(limit + PAGE)}>{t('Show more ({n} left)', { n: rows.length - limit })}</Button>}
    </div>
  );
}
