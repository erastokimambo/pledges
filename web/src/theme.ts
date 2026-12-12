import { createTheme } from '@mui/material/styles';
import { isNative } from './native/platform';

// Tap targets: 44x44 px on the web, 48 dp in the Android app.
const TAP = isNative ? 48 : 44;

// Phones are anything under 640px, everywhere (behaviour rules: one breakpoint).
export const PHONE_MAX = 640;
export const PHONE = `@media (max-width:${PHONE_MAX - 0.05}px)`;
/** For useMediaQuery. */
export const PHONE_QUERY = `(max-width:${PHONE_MAX - 0.05}px)`;

// Very clean, very flat: no shadows, no gradients, hairline borders, single-line table cells.
export const theme = createTheme({
  breakpoints: { values: { xs: 0, sm: PHONE_MAX, md: 900, lg: 1200, xl: 1536 } },
  palette: {
    mode: 'light',
    primary: { main: '#0b2349' },
    secondary: { main: '#1f5f9e' },
    info: { main: '#2f9ad6' },
    background: { default: '#f6f2ea', paper: '#ffffff' },
    text: { primary: '#1d2633', secondary: '#5b6b80' },
    divider: '#e3e7ee',
  },
  shape: { borderRadius: 6 },
  typography: {
    fontFamily: "'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
    h4: { fontWeight: 600, letterSpacing: '-0.02em' },
    h5: { fontWeight: 600, letterSpacing: '-0.015em' },
    h6: { fontWeight: 600, letterSpacing: '-0.01em' },
    button: { textTransform: 'none', fontWeight: 600 },
    overline: { fontFamily: "'JetBrains Mono', ui-monospace, monospace", letterSpacing: '0.12em' },
  },
  shadows: Array(25).fill('none') as never,
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        // A short shake for refused forms and offline taps. All motion stops under reduced motion.
        '@keyframes pledges-shake': { '0%,100%': { transform: 'none' }, '20%,60%': { transform: 'translateX(-6px)' }, '40%,80%': { transform: 'translateX(6px)' } },
        '.pledges-shake': { animation: 'pledges-shake 320ms ease-in-out' },
        '@media (prefers-reduced-motion: reduce)': {
          '*, *::before, *::after': { animationDuration: '0.01ms !important', animationIterationCount: '1 !important', transitionDuration: '0.01ms !important', scrollBehavior: 'auto !important' },
        },
      },
    },
    // 44x44 (48 dp in the app) tap area for icon-only buttons.
    MuiIconButton: { styleOverrides: { root: { minWidth: TAP, minHeight: TAP } } },
    // Phones: 44px buttons, 16px text in fields so iOS doesn't zoom.
    MuiButton: { defaultProps: { disableElevation: true }, styleOverrides: { root: { [PHONE]: { minHeight: TAP } } } },
    MuiInputBase: { styleOverrides: { input: { [PHONE]: { fontSize: 16 } } } },
    MuiOutlinedInput: { styleOverrides: { root: { [PHONE]: { minHeight: 44 } } } },
    // Phones: every dialog opens as a sheet from the bottom.
    MuiDialog: {
      styleOverrides: {
        paper: { border: 'none', [PHONE]: { margin: 0, width: '100%', maxWidth: '100% !important', maxHeight: '92vh', borderRadius: '12px 12px 0 0', paddingBottom: 'env(safe-area-inset-bottom)' } },
        container: { [PHONE]: { alignItems: 'flex-end' } },
      },
    },
    MuiPaper: { defaultProps: { elevation: 0 }, styleOverrides: { root: { border: '1px solid #e3e7ee', backgroundImage: 'none' } } },
    MuiAppBar: { defaultProps: { elevation: 0, color: 'inherit' }, styleOverrides: { root: { borderWidth: '0 0 1px 0' } } },
    MuiTableCell: {
      styleOverrides: {
        root: { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 280, borderColor: '#edf0f4' },
        head: { fontWeight: 500, fontSize: 12, color: '#5b6b80', textTransform: 'uppercase', letterSpacing: '0.06em', background: '#fafbfc' },
      },
    },
    MuiTextField: { defaultProps: { size: 'small', fullWidth: true } },
    MuiSelect: { defaultProps: { size: 'small' } },
    MuiChip: { defaultProps: { size: 'small' } },
  },
});
