// Event theme: the colours, dress code and style the family agreed on. Edited in Settings → Theme,
// shown on the report (and its printout) as swatches.
import { useEffect, useState } from 'react';
import { Box, Button, IconButton, Paper, Stack, TextField, Tooltip, Typography } from '@mui/material';
import SettingsOutlined from '@mui/icons-material/SettingsOutlined';
import Close from '@mui/icons-material/Close';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { useEventData, audit } from '../data/event';
import { store } from '../data';
import { useAuth } from '../auth/AuthContext';
import { ActionButton } from './actions';
import { useFeedback } from './feedback';
import type { EventTheme, ThemeColor } from '../domain/types';

/** Colours often picked for weddings and send-offs. Names are translated; the hex is what's saved with the chosen name. */
const PRESETS: [string, string][] = [
  ['gold', '#D4AF37'], ['maroon', '#800020'], ['emerald', '#0B6E4F'], ['navy', '#1F2A56'], ['blush', '#F4C2C2'],
  ['ivory', '#FFFFF0'], ['purple', '#6A0DAD'], ['silver', '#C0C0C0'], ['sky', '#87CEEB'], ['peach', '#FFCBA4'],
];

/** The committee's theme, palette and styling notes for screen and print. */
export function ThemeSummary() {
  const { t } = useTranslation();
  const { eventId, event } = useEventData();
  const theme = event?.theme;
  const colors = theme?.colors ?? [];
  const hasDetails = Boolean(theme?.dressCode || theme?.notes);
  const hasTheme = Boolean(theme?.name || colors.length || hasDetails);
  const settings = `/e/${eventId}/settings/theme`;
  const label = { fontSize: '0.75rem', fontWeight: 600, color: 'var(--pl-parch-label)' };

  return (
    <Paper component="article" className="report-card" sx={{
      p: 2.5, minWidth: 0, breakInside: 'avoid', containerType: 'inline-size',
      bgcolor: 'var(--pl-parch)', border: '1px solid var(--pl-parch-line)', color: 'var(--pl-parch-ink)',
    }}>
      <Stack component="header" direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 1.5 }}>
        <Typography component="h2" variant="subtitle2" sx={label}>{t('theme.title')}</Typography>
        {hasTheme && (
          <Tooltip title={t('theme.set')}>
            <IconButton component={RouterLink} to={settings} aria-label={t('theme.set')} sx={{
              width: 44, height: 44, bgcolor: 'var(--pl-parch-2)', color: 'inherit', displayPrint: 'none',
            }}>
              <SettingsOutlined fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
      </Stack>
      {!hasTheme && (
        <Button size="small" variant="outlined" component={RouterLink} to={settings} sx={{ displayPrint: 'none' }}>
          {t('theme.set')}
        </Button>
      )}
      {theme?.name && (
        <Typography sx={{
          fontFamily: 'Georgia, serif', fontSize: 'clamp(1.75rem, 8cqi, 2.75rem)', lineHeight: 1.1,
          overflowWrap: 'anywhere', textWrap: 'balance', mb: colors.length || hasDetails ? 2.5 : 0,
        }}>
          {theme.name}
        </Typography>
      )}
      <Box sx={{
        display: 'grid', gap: 2.5,
        ...(colors.length > 0 && hasDetails && {
          '@container (min-width: 32rem)': { gridTemplateColumns: '3fr 2fr' },
        }),
      }}>
        {colors.length > 0 && (
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={label}>{t('theme.colors')}</Typography>
            <Box component="ul" aria-label={t('theme.colors')} sx={{
              listStyle: 'none', p: 0, mb: 0, mt: 0.75, display: 'grid', gap: 0.75,
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 4.5rem), 1fr))',
            }}>
              {colors.map((color, index) => (
                <Box component="li" key={index} sx={{ minWidth: 0 }}>
                  <Box aria-hidden="true" sx={{
                    height: '2.25rem', borderRadius: 1, bgcolor: color.hex,
                    border: '1px solid var(--pl-swatch-line)', printColorAdjust: 'exact',
                  }} />
                  <Typography sx={{ fontSize: '0.75rem', mt: 0.5, overflowWrap: 'anywhere' }}>{color.name}</Typography>
                </Box>
              ))}
            </Box>
          </Box>
        )}
        {hasDetails && (
          <Box component="dl" sx={{ m: 0, p: 1.5, bgcolor: 'var(--pl-parch-2)', borderRadius: 1.5 }}>
            {[
              [t('theme.dressCode'), theme?.dressCode],
              [t('theme.notes'), theme?.notes],
            ].map(([heading, value]) => value && (
              <Box key={heading} sx={{ '& + &': { mt: 1.25 } }}>
                <Typography component="dt" sx={label}>{heading}</Typography>
                <Typography component="dd" variant="body2" sx={{ m: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                  {value}
                </Typography>
              </Box>
            ))}
          </Box>
        )}
      </Box>
    </Paper>
  );
}

export function ThemeTab() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { eventId, event } = useEventData();
  const fb = useFeedback();
  const saved: EventTheme = { name: '', colors: [], dressCode: '', notes: '', ...(event?.theme ?? {}) };
  const [form, setForm] = useState<EventTheme>(saved);
  useEffect(() => { setForm(saved); }, [JSON.stringify(event?.theme ?? {})]); // eslint-disable-line react-hooks/exhaustive-deps
  const changed = JSON.stringify(form) !== JSON.stringify(saved);
  const colors = form.colors ?? [];
  const setColor = (i: number, c: Partial<ThemeColor>) => setForm({ ...form, colors: colors.map((x, j) => (j === i ? { ...x, ...c } : x)) });

  return (
    <Paper sx={{ p: 2.5, maxWidth: 720 }}>
      <Stack spacing={2.5}>
        <Typography variant="body2" color="text.secondary">{t('theme.intro')}</Typography>
        <TextField label={t('theme.name')} placeholder={t('theme.nameHint')} value={form.name ?? ''} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <Box>
          <Typography variant="subtitle2" sx={{ mb: 1 }}>{t('theme.colors')}</Typography>
          <Stack spacing={1.25}>
            {colors.map((c, i) => (
              <Stack key={i} direction="row" sx={{ alignItems: 'center', gap: 1.5 }}>
                <Box component="input" type="color" value={c.hex} aria-label={c.name || t('theme.colorName')} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setColor(i, { hex: e.target.value })}
                  sx={{ width: 44, height: 44, p: 0, border: '1px solid', borderColor: 'divider', borderRadius: 1, bgcolor: 'transparent', cursor: 'pointer' }} />
                <TextField size="small" label={t('theme.colorName')} value={c.name} onChange={(e) => setColor(i, { name: e.target.value })} sx={{ flex: 1 }} />
                <Tooltip title={t('theme.removeColor', { name: c.name })}>
                  <IconButton aria-label={t('theme.removeColor', { name: c.name })} onClick={() => setForm({ ...form, colors: colors.filter((_, j) => j !== i) })}><Close /></IconButton>
                </Tooltip>
              </Stack>
            ))}
          </Stack>
          <Button sx={{ mt: 1 }} onClick={() => setForm({ ...form, colors: [...colors, { name: '', hex: '#D4AF37' }] })}>{t('theme.addColor')}</Button>
          <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 1.5, mb: 0.75 }}>{t('theme.presets')}</Typography>
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
            {PRESETS.map(([key, hex]) => {
              const name = t(`theme.swatches.${key}`);
              const on = colors.some((c) => c.hex.toLowerCase() === hex.toLowerCase());
              return (
                <Button key={key} size="small" variant={on ? 'contained' : 'outlined'} disabled={on}
                  startIcon={<Box sx={{ width: 14, height: 14, borderRadius: '50%', bgcolor: hex, border: '1px solid var(--pl-swatch-line)' }} />}
                  onClick={() => setForm({ ...form, colors: [...colors, { name, hex }] })}>{name}</Button>
              );
            })}
          </Stack>
        </Box>
        <TextField label={t('theme.dressCode')} placeholder={t('theme.dressHint')} multiline minRows={2} value={form.dressCode ?? ''} onChange={(e) => setForm({ ...form, dressCode: e.target.value })} />
        <TextField label={t('theme.notes')} multiline minRows={2} value={form.notes ?? ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
          {changed && <Button onClick={() => setForm(saved)}>{t('common.cancel')}</Button>}
          <ActionButton kind="save" variant="contained" disabled={!changed} run={async () => {
            const clean: EventTheme = { name: form.name?.trim() || undefined, colors: colors.filter((c) => c.hex).map((c) => ({ hex: c.hex, name: c.name.trim() || c.hex })), dressCode: form.dressCode?.trim() || undefined, notes: form.notes?.trim() || undefined };
            await store.update('events', eventId, { theme: clean });
            await audit(eventId, user!.uid, 'event_theme', clean.name ?? '');
            fb.toast({ kind: 'success', text: t('ui.saved') });
          }}>{t('common.save')}</ActionButton>
        </Stack>
      </Stack>
    </Paper>
  );
}
