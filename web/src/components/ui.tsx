import { Box, Paper, Stack, Typography, Chip, Table, TableBody, TableCell, TableContainer, TableFooter, TableHead, TableRow, TableSortLabel, useMediaQuery } from '@mui/material';
import { useSearchParams } from 'react-router-dom';
import SearchIcon from '@mui/icons-material/Search';
import ArrowUpward from '@mui/icons-material/ArrowUpward';
import UnfoldMore from '@mui/icons-material/UnfoldMore';
import { isValidElement, useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { tzs } from '../domain/money';
import { formatDate } from '../domain/dates';
import { haystack, matches } from '../domain/search';
import { PHONE_QUERY } from '../theme';

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 3, alignItems: { sm: 'flex-end' }, justifyContent: 'space-between' }}>
      <Box>
        <Typography variant="h5">{title}</Typography>
        {subtitle && <Typography variant="body2" color="text.secondary">{subtitle}</Typography>}
      </Box>
      {/* On phones the header buttons wrap under the title. */}
      {actions && <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>{actions}</Stack>}
    </Stack>
  );
}

export function Stat({ label, value, tone }: { label: string; value: number; tone?: 'good' | 'bad' | 'neutral' }) {
  const color = tone === 'good' ? 'var(--pl-good)' : tone === 'bad' ? 'var(--pl-bad)' : 'text.primary';
  return (
    <Paper sx={{ p: 2, flex: '1 1 180px', minWidth: 0 }}>
      <Typography variant="overline" color="text.secondary" sx={{ fontSize: 10 }}>{label}</Typography>
      <Typography variant="h6" sx={{ color, fontVariantNumeric: 'tabular-nums' }}>{tzs(value)}</Typography>
    </Paper>
  );
}

/** Status pills: green finished well, amber waiting on someone, red refused or failed, grey nothing happening. */
export function StatusChip({ status, label }: { status: string; label: string }) {
  const map: Record<string, { bg: string; fg: string }> = {
    paid: { bg: 'var(--pl-good-bg)', fg: 'var(--pl-good)' }, matched: { bg: 'var(--pl-good-bg)', fg: 'var(--pl-good)' },
    part_paid: { bg: 'var(--pl-warn-bg)', fg: 'var(--pl-warn)' }, review: { bg: 'var(--pl-warn-bg)', fg: 'var(--pl-warn)' },
    pledged: { bg: 'var(--pl-neutral-bg)', fg: 'var(--pl-neutral)' }, unmatched: { bg: 'var(--pl-bad-bg)', fg: 'var(--pl-bad)' },
    // Overpaid needs someone to sort out the extra: amber, like anything waiting on someone.
    overpaid: { bg: 'var(--pl-warn-bg)', fg: 'var(--pl-warn)' },
  };
  const c = map[status] ?? map.pledged;
  return <Chip label={label} sx={{ bgcolor: c.bg, color: c.fg, fontWeight: 500, borderRadius: 1 }} />;
}

export interface Column<T> {
  key: string;
  label: string;
  render: (row: T) => ReactNode;
  text?: (row: T) => string; // used for search (and sorting, when no sort is given)
  sort?: (row: T) => string | number; // what a header click sorts by
  align?: 'left' | 'right';
  width?: number | string;
  /** Buttons-only columns (SMS/Call, Remove…) don't sort. Every other column does. */
  noSort?: boolean;
  /** Totals row (last, per the rules): what this column adds up to over the rows shown. */
  total?: (rows: T[]) => ReactNode;
}

/** The words a cell shows, read out of what it renders (text, numbers, chips' labels, nested elements). */
function nodeText(n: ReactNode): string {
  if (n == null || typeof n === 'boolean') return '';
  if (typeof n === 'string' || typeof n === 'number') return String(n);
  if (Array.isArray(n)) return n.map(nodeText).join(' ');
  if (isValidElement(n)) {
    const p = n.props as { children?: ReactNode; label?: ReactNode; title?: ReactNode };
    return [nodeText(p.label), nodeText(p.children)].join(' ').trim();
  }
  return '';
}

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
/** Sort key for shown text: amounts ("TZS 1,500") and dates ("12 Oct 2026") sort as numbers, the rest as text. */
function sortKeyOf(text: string): string | number {
  const t = text.trim();
  const money = /^(?:TZS|TSh)?\s*(-?[\d,]+(?:\.\d+)?)$/.exec(t);
  if (money) return Number(money[1].replace(/,/g, ''));
  const d = /^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})/.exec(t);
  if (d && MONTHS.includes(d[2])) return Number(d[3]) * 10000 + (MONTHS.indexOf(d[2]) + 1) * 100 + Number(d[1]);
  return t;
}

const isEmpty = (v: ReactNode) => v === '' || v == null || v === false;

/**
 * The one list: every typed word must match somewhere in the row (phones by their last 9 digits); a header click
 * sorts ascending, descending, then back to the default order; search and sort live in the address (?q=, ?sort=)
 * so refresh, Back and shared links keep them. Empty cells show "—", amounts are right-aligned.
 * On phones each row becomes a card: no sideways scrolling.
 */
// Compact rows so ~100 entries read at a glance: ~36px rows, smaller pills, 30px icon buttons with a mouse.
// Touch screens (pointer: coarse) keep the full 44px tap size.
export const TABLE_DENSE = {
  '& .MuiTableCell-root': { py: 0.5, px: 1.25, fontSize: 13.5, lineHeight: 1.45 },
  '& .MuiTableCell-head': { py: 0.75, fontSize: 11.5 },
  '& .MuiChip-root': { height: 22, fontSize: 12 },
  '@media (pointer: fine)': { '& .MuiTableCell-body .MuiIconButton-root': { minWidth: 30, minHeight: 30, width: 30, height: 30, p: 0.5 } },
} as const;

export function DataTable<T extends { id: string }>({
  rows, columns, empty, onRowClick, searchable = true,
}: { rows: T[]; columns: Column<T>[]; empty?: string; onRowClick?: (r: T) => void; searchable?: boolean }) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const phone = useMediaQuery(PHONE_QUERY);
  const q = params.get('q') ?? '';
  const [sortKey, dir] = (params.get('sort') ?? '').split(':') as [string, 'asc' | 'desc' | undefined];
  const setParam = (k: string, v: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });

  const hasTotals = columns.some((c) => c.total);
  const filtered = useMemo(() => {
    let out = rows;
    if (q.trim()) out = rows.filter((r) => matches(q, haystack(columns.map((c) => c.text?.(r)))));
    const col = columns.find((c) => c.key === sortKey);
    const by = col?.sort ?? (col && !col.noSort ? (r: T) => sortKeyOf(nodeText(col.render(r)) || (col.text?.(r) ?? '')) : undefined);
    if (col && by && dir) {
      const m = dir === 'asc' ? 1 : -1;
      out = [...out].sort((a, b) => {
        const x = by(a), y = by(b);
        // Empty cells go last whichever way it's sorted.
        if (x === '' || y === '') return x === y ? 0 : x === '' ? 1 : -1;
        return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: 'base' })) * m;
      });
    }
    return out;
  }, [rows, q, columns, sortKey, dir]);

  const clickSort = (key: string) => {
    if (sortKey !== key) setParam('sort', `${key}:asc`);
    else if (dir === 'asc') setParam('sort', `${key}:desc`);
    else setParam('sort', null);
  };
  const cell = (c: Column<T>, r: T) => { const v = c.render(r); return isEmpty(v) ? '—' : v; };
  const emptyText = q.trim() ? t('ui.noMatches', { q }) : empty ?? t('table.empty');

  return (
    <Paper>
      {/* One search for the whole app (top bar, ⌘K). A result opened from it filters this table; the chip shows it and clears it. */}
      {searchable && q.trim() && (
        <Box sx={{ px: 1.5, py: 1, borderBottom: '1px solid', borderColor: 'divider' }}>
          <Chip size="small" icon={<SearchIcon fontSize="small" />} label={t('table.filtered', { q })} onDelete={() => setParam('q', null)} />
        </Box>
      )}
      {phone ? (
        <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
          {filtered.map((r) => {
            const [head, ...rest] = columns.filter((c) => c.label || c.key !== 'x');
            const money = rest.find((c) => c.align === 'right');
            return (
              <Box component="li" key={r.id} onClick={onRowClick ? () => onRowClick(r) : undefined}
                sx={{ px: 2, py: 1, borderBottom: '1px solid', borderColor: 'divider', cursor: onRowClick ? 'pointer' : undefined, '&:active': onRowClick ? { bgcolor: 'action.hover' } : undefined }}>
                <Stack direction="row" sx={{ justifyContent: 'space-between', gap: 1, alignItems: 'baseline' }}>
                  <Typography sx={{ fontWeight: 600, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{cell(head, r)}</Typography>
                  {money && <Typography sx={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{cell(money, r)}</Typography>}
                </Stack>
                <Stack direction="row" sx={{ flexWrap: 'wrap', columnGap: 1.5, rowGap: 0.25, mt: 0.25, color: 'text.secondary', fontSize: 13, alignItems: 'center', fontVariantNumeric: 'tabular-nums' }}>
                  {rest.filter((c) => c !== money).map((c) => {
                    const v = c.render(r);
                    if (isEmpty(v)) return null;
                    return <Box key={c.key} component="span" onClick={c.label ? undefined : (e) => e.stopPropagation()}>{c.label && c.align === 'right' ? `${c.label}: ` : ''}{v}</Box>;
                  })}
                </Stack>
              </Box>
            );
          })}
          {!filtered.length && <Box component="li" sx={{ py: 5, textAlign: 'center', color: 'text.secondary' }}>{emptyText}</Box>}
          {hasTotals && filtered.length > 1 && (
            <Box component="li" sx={{ px: 2, py: 1.25, bgcolor: 'var(--pl-inset)', borderTop: '2px solid', borderColor: 'divider', fontVariantNumeric: 'tabular-nums' }}>
              <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.25 }}>{t('common.total')}</Typography>
              <Stack direction="row" sx={{ flexWrap: 'wrap', columnGap: 2, rowGap: 0.25, fontSize: 13 }}>
                {columns.filter((c) => c.total).map((c) => <span key={c.key}>{c.label}: <b>{c.total!(filtered)}</b></span>)}
              </Stack>
            </Box>
          )}
        </Box>
      ) : (
      <TableContainer sx={filtered.length > 15 ? { maxHeight: 'calc(100dvh - 190px)' } : undefined}>
        <Table size="small" stickyHeader sx={TABLE_DENSE}>
          <TableHead>
            <TableRow>{columns.map((c) => {
              const can = !!c.label && !c.noSort;
              return (
                <TableCell key={c.key} align={c.align} sx={{ width: c.width }} sortDirection={sortKey === c.key && dir ? dir : false}>
                  {can ? (() => {
                    // Up/down arrows always show, always after the label (also on right-aligned money columns): faint ⇅ when not sorted, a dark ↑ or ↓ on the sorted column.
                    const on = sortKey === c.key && !!dir;
                    return (
                      <TableSortLabel active={on} direction={on ? dir : 'asc'} onClick={() => clickSort(c.key)} IconComponent={on ? ArrowUpward : UnfoldMore}
                        sx={{ flexDirection: 'row !important', '&& .MuiTableSortLabel-icon': { opacity: on ? 1 : 0.4, fontSize: 16, mx: 0.25 }, '&:hover .MuiTableSortLabel-icon': { opacity: on ? 1 : 0.8 } }}>
                        {c.label}
                      </TableSortLabel>
                    );
                  })() : c.label}
                </TableCell>
              );
            })}</TableRow>
          </TableHead>
          <TableBody>
            {filtered.map((r) => (
              <TableRow key={r.id} hover={!!onRowClick} onClick={onRowClick ? () => onRowClick(r) : undefined} sx={{ cursor: onRowClick ? 'pointer' : undefined }}>
                {columns.map((c) => (
                  <TableCell key={c.key} align={c.align} title={c.text?.(r)} sx={{ fontVariantNumeric: 'tabular-nums' }}>
                    {c.label ? cell(c, r) : c.render(r)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
            {!filtered.length && (
              <TableRow><TableCell colSpan={columns.length} sx={{ py: 5, textAlign: 'center', color: 'text.secondary' }}>{emptyText}</TableCell></TableRow>
            )}
          </TableBody>
          {hasTotals && filtered.length > 1 && (
            <TableFooter sx={{ position: 'sticky', bottom: 0, zIndex: 1, '& td': { bgcolor: 'var(--pl-inset)', fontWeight: 700, color: 'text.primary', fontSize: 'inherit', borderTop: '2px solid', borderColor: 'divider', fontVariantNumeric: 'tabular-nums' } }}>
              <TableRow>
                {columns.map((c, i) => <TableCell key={c.key} align={c.align}>{c.total ? c.total(filtered) : i === 0 ? t('common.total') : ''}</TableCell>)}
              </TableRow>
            </TableFooter>
          )}
        </Table>
      </TableContainer>
      )}
      {rows.length > 10 && (
        <Box sx={{ px: 2, py: 0.75, borderTop: '1px solid', borderColor: 'divider', fontSize: 12, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
          {filtered.length === rows.length ? t('ui.rows', { count: rows.length }) : t('ui.rowsOf', { shown: filtered.length, count: rows.length })}
        </Box>
      )}
    </Paper>
  );
}

export const money = (n: number) => tzs(n);
/** "12 Oct 2026" for a date (YYYY-MM-DD) or a timestamp; empty in, empty out. */
export const date = (iso?: string) => {
  if (!iso) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return formatDate(iso);
  const d = new Date(iso);
  return Number.isNaN(+d) ? '' : `${d.getDate()} ${d.toLocaleString('en-GB', { month: 'short' })} ${d.getFullYear()}`;
};
