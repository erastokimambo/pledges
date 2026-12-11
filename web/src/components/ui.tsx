import { Box, Paper, Stack, Typography, Chip, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, InputAdornment } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { tzs } from '../domain/money';

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 3, alignItems: { sm: 'flex-end' }, justifyContent: 'space-between' }}>
      <Box>
        <Typography variant="h5">{title}</Typography>
        {subtitle && <Typography variant="body2" color="text.secondary">{subtitle}</Typography>}
      </Box>
      {actions && <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1 }}>{actions}</Stack>}
    </Stack>
  );
}

export function Stat({ label, value, tone }: { label: string; value: number; tone?: 'good' | 'bad' | 'neutral' }) {
  const color = tone === 'good' ? '#1b7f4b' : tone === 'bad' ? '#b3261e' : 'text.primary';
  return (
    <Paper sx={{ p: 2, flex: '1 1 180px', minWidth: 0 }}>
      <Typography variant="overline" color="text.secondary" sx={{ fontSize: 10 }}>{label}</Typography>
      <Typography variant="h6" sx={{ color, fontVariantNumeric: 'tabular-nums' }}>{tzs(value)}</Typography>
    </Paper>
  );
}

export function StatusChip({ status, label }: { status: string; label: string }) {
  const map: Record<string, { bg: string; fg: string }> = {
    paid: { bg: '#e6f4ec', fg: '#1b7f4b' }, matched: { bg: '#e6f4ec', fg: '#1b7f4b' },
    part_paid: { bg: '#fff4e0', fg: '#8a5300' }, review: { bg: '#fff4e0', fg: '#8a5300' },
    pledged: { bg: '#eef2f7', fg: '#334155' }, unmatched: { bg: '#fdecea', fg: '#b3261e' },
    overpaid: { bg: '#e8f1fb', fg: '#1f5f9e' },
  };
  const c = map[status] ?? map.pledged;
  return <Chip label={label} sx={{ bgcolor: c.bg, color: c.fg, fontWeight: 500, borderRadius: 1 }} />;
}

export interface Column<T> {
  key: string;
  label: string;
  render: (row: T) => ReactNode;
  text?: (row: T) => string; // used for search
  align?: 'left' | 'right';
  width?: number | string;
}

export function DataTable<T extends { id: string }>({
  rows, columns, empty, onRowClick, searchable = true,
}: { rows: T[]; columns: Column<T>[]; empty?: string; onRowClick?: (r: T) => void; searchable?: boolean }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const filtered = useMemo(() => {
    if (!q.trim()) return rows;
    const s = q.toLowerCase();
    return rows.filter((r) => columns.some((c) => c.text?.(r).toLowerCase().includes(s)));
  }, [rows, q, columns]);
  return (
    <Paper>
      {searchable && (
        <Box sx={{ p: 1.5, borderBottom: '1px solid', borderColor: 'divider' }}>
          <TextField
            placeholder={t('table.search')} value={q} onChange={(e) => setQ(e.target.value)} sx={{ maxWidth: 320 }}
            slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
          />
        </Box>
      )}
      <TableContainer>
        <Table size="small">
          <TableHead>
            <TableRow>{columns.map((c) => <TableCell key={c.key} align={c.align} sx={{ width: c.width }}>{c.label}</TableCell>)}</TableRow>
          </TableHead>
          <TableBody>
            {filtered.map((r) => (
              <TableRow key={r.id} hover={!!onRowClick} onClick={onRowClick ? () => onRowClick(r) : undefined} sx={{ cursor: onRowClick ? 'pointer' : undefined }}>
                {columns.map((c) => (
                  <TableCell key={c.key} align={c.align} title={c.text?.(r)} sx={{ fontVariantNumeric: c.align === 'right' ? 'tabular-nums' : undefined }}>
                    {c.render(r)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
            {!filtered.length && (
              <TableRow><TableCell colSpan={columns.length} sx={{ py: 5, textAlign: 'center', color: 'text.secondary' }}>{empty ?? t('table.empty')}</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </Paper>
  );
}

export const money = (n: number) => tzs(n);
export const date = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
