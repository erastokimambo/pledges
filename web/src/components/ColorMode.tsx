// Light / dark / auto (behaviour rule 14.4). Auto follows the phone or computer; a pick is remembered on this
// device. Printouts are always light.
import type { ReactNode } from 'react';
import { Box, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import { useColorScheme } from '@mui/material/styles';
import BrightnessAutoOutlined from '@mui/icons-material/BrightnessAutoOutlined';
import LightModeOutlined from '@mui/icons-material/LightModeOutlined';
import DarkModeOutlined from '@mui/icons-material/DarkModeOutlined';
import { useTranslation } from 'react-i18next';
import { COLOR_ATTR } from '../theme';

type Mode = 'system' | 'light' | 'dark';

/** Three-way switch for the profile menu. */
export function ColorModeSwitch() {
  const { t } = useTranslation();
  const { mode, setMode } = useColorScheme();
  const options: { value: Mode; label: string; icon: ReactNode }[] = [
    { value: 'system', label: t('profile.modeSystem'), icon: <BrightnessAutoOutlined fontSize="small" /> },
    { value: 'light', label: t('profile.modeLight'), icon: <LightModeOutlined fontSize="small" /> },
    { value: 'dark', label: t('profile.modeDark'), icon: <DarkModeOutlined fontSize="small" /> },
  ];
  return (
    <Box sx={{ px: 2, py: 1.25 }}>
      <Typography id="appearance-label" variant="caption" color="text.secondary" component="div" sx={{ mb: 0.75 }}>{t('profile.appearance')}</Typography>
      <ToggleButtonGroup exclusive fullWidth size="small" value={mode ?? 'system'} aria-labelledby="appearance-label"
        onChange={(_, v: Mode | null) => { if (v) setMode(v); }}>
        {options.map((o) => (
          <Tooltip key={o.value} title={o.value === 'system' ? t('profile.modeSystemHint') : ''}>
            <ToggleButton value={o.value} sx={{ gap: 0.75, minHeight: 44, textTransform: 'none' }}>{o.icon}{o.label}</ToggleButton>
          </Tooltip>
        ))}
      </ToggleButtonGroup>
    </Box>
  );
}

/** Printing (report, cards, ⌘P anywhere) always uses the light colours, then puts the screen back. */
export function setupPrintLight() {
  const root = document.documentElement;
  let before: string | null = null;
  window.addEventListener('beforeprint', () => {
    before = root.getAttribute(COLOR_ATTR);
    root.setAttribute(COLOR_ATTR, 'light');
  });
  window.addEventListener('afterprint', () => {
    if (before) root.setAttribute(COLOR_ATTR, before);
    before = null;
  });
}
