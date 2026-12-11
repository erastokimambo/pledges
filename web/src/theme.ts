import { createTheme } from '@mui/material/styles';

// Very clean, very flat: no shadows, no gradients, hairline borders, single-line table cells.
export const theme = createTheme({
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
    MuiPaper: { defaultProps: { elevation: 0 }, styleOverrides: { root: { border: '1px solid #e3e7ee', backgroundImage: 'none' } } },
    MuiAppBar: { defaultProps: { elevation: 0, color: 'inherit' }, styleOverrides: { root: { borderWidth: '0 0 1px 0' } } },
    MuiButton: { defaultProps: { disableElevation: true } },
    MuiTableCell: {
      styleOverrides: {
        root: { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 280, borderColor: '#edf0f4' },
        head: { fontWeight: 500, fontSize: 12, color: '#5b6b80', textTransform: 'uppercase', letterSpacing: '0.06em', background: '#fafbfc' },
      },
    },
    MuiDialog: { styleOverrides: { paper: { border: 'none' } } },
    MuiTextField: { defaultProps: { size: 'small', fullWidth: true } },
    MuiSelect: { defaultProps: { size: 'small' } },
    MuiChip: { defaultProps: { size: 'small' } },
  },
});
