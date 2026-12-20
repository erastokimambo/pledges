import { useEffect } from 'react';
import { Link as RouterLink, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Box, Button, Chip, Container, Divider, Grid, Link, Paper, Stack, ToggleButton, ToggleButtonGroup, Typography,
  Accordion, AccordionDetails, AccordionSummary, LinearProgress,
} from '@mui/material';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import HandshakeOutlinedIcon from '@mui/icons-material/HandshakeOutlined';
import PhoneAndroidOutlinedIcon from '@mui/icons-material/PhoneAndroidOutlined';
import MailOutlineRoundedIcon from '@mui/icons-material/MailOutlineRounded';
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import SmsOutlinedIcon from '@mui/icons-material/SmsOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import { useAuth } from '../auth/AuthContext';
import { setLang } from '../i18n';
import { COPY } from './copy';
import { LEGAL_UI } from './legal';
import { tzs, usePricing, type Lang, type Pricing } from './pricing';

// Velaro palette (19 Dec 2026): ivory, obsidian, muted champagne gold. Gold is for fills, thin borders and icons;
// on ivory it is too faint for text (2.3:1), so gold buttons carry obsidian text.
export const C = { obsidian: '#141414', gold: '#C5A059', goldHover: '#B08B47', ivory: '#FAF8F5', cream: '#F2EEE6', ink: '#141414', mist: '#F3ECDD', muted: '#5C574E', line: '#E6DCC8' };
export const HEAD = "'Space Grotesk', 'Inter', system-ui, sans-serif";

export const siteTheme = createTheme({
  palette: {
    primary: { main: C.obsidian, contrastText: C.ivory },
    secondary: { main: C.gold, contrastText: C.ink },
    background: { default: C.ivory, paper: C.ivory },
    text: { primary: C.ink, secondary: C.muted },
    divider: C.line,
  },
  shape: { borderRadius: 10 },
  typography: {
    fontFamily: "'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
    h1: { fontFamily: HEAD, fontWeight: 600, letterSpacing: '-0.03em' },
    h2: { fontFamily: HEAD, fontWeight: 600, letterSpacing: '-0.02em' },
    h3: { fontFamily: HEAD, fontWeight: 600, letterSpacing: '-0.02em' },
    h4: { fontFamily: HEAD, fontWeight: 600, letterSpacing: '-0.015em' },
    h5: { fontFamily: HEAD, fontWeight: 600 },
    h6: { fontFamily: HEAD, fontWeight: 600 },
    button: { textTransform: 'none', fontWeight: 600 },
  },
  shadows: Array(25).fill('none') as never,
  components: {
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        sizeLarge: { padding: '12px 22px', fontSize: 16 },
      },
      variants: [
        { props: { variant: 'contained', color: 'primary' }, style: { backgroundColor: C.gold, color: C.obsidian, '&:hover': { backgroundColor: C.goldHover } } },
        { props: { variant: 'outlined', color: 'primary' }, style: { borderColor: C.gold, '&:hover': { borderColor: C.goldHover, backgroundColor: 'rgba(197,160,89,0.10)' } } },
        { props: { variant: 'text', color: 'primary' }, style: { '&:hover': { backgroundColor: 'rgba(197,160,89,0.10)' } } },
      ],
    },
    MuiPaper: { defaultProps: { elevation: 0 }, styleOverrides: { root: { border: `1px solid ${C.line}`, backgroundImage: 'none' } } },
    MuiAccordion: { styleOverrides: { root: { '&:before': { display: 'none' } } } },
  },
});

const YEAR = new Date().getFullYear();
const FEATURE_ICONS = [HandshakeOutlinedIcon, PhoneAndroidOutlinedIcon, MailOutlineRoundedIcon, AccountBalanceWalletOutlinedIcon, SmsOutlinedIcon, GroupsOutlinedIcon];

function useLang(): Lang {
  const { i18n } = useTranslation();
  return i18n.language?.startsWith('sw') ? 'sw' : 'en';
}

/**
 * The public site. `lang` fixes the language from the address (/ is English, /sw is Swahili);
 * without it (/home, /pricing) it follows the app's language setting.
 */
export default function Landing({ lang: fixed }: { lang?: Lang }) {
  const chosen = useLang();
  const lang = fixed ?? chosen;
  const { user } = useAuth();
  const { pathname, hash } = useLocation();
  const pricing = usePricing();

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = COPY[lang].meta.title;
  }, [lang]);

  // /pricing and #anchors scroll to their section.
  useEffect(() => {
    const id = pathname === '/pricing' ? 'pricing' : hash.slice(1);
    if (!id) return;
    const t = window.setTimeout(() => document.getElementById(id)?.scrollIntoView(), 50);
    return () => window.clearTimeout(t);
  }, [pathname, hash]);

  return <LandingPage lang={lang} signedIn={!!user} pricing={pricing} />;
}

/** The page itself, without data hooks, so the build can also render it to static HTML (scripts/prerender.mjs). */
export function LandingPage({ lang, signedIn, pricing }: { lang: Lang; signedIn: boolean; pricing: Pricing }) {
  const c = COPY[lang];
  const plans = pricing.plans.filter((p) => !p.hidden);
  const startTo = signedIn ? '/events' : '/login';
  const startLabel = signedIn ? c.nav.openApp : c.hero.primary;

  return (
    <ThemeProvider theme={siteTheme}>
      <Box sx={{ bgcolor: C.ivory, color: C.ink, minHeight: '100vh' }}>
        {/* Header */}
        <Box component="header" sx={{ position: 'sticky', top: 0, zIndex: 10, bgcolor: 'rgba(250,248,245,0.92)', backdropFilter: 'blur(8px)', borderBottom: `1px solid ${C.line}` }}>
          <Container maxWidth="lg" sx={{ display: 'flex', alignItems: 'center', gap: { xs: 1, sm: 2 }, py: 1.5 }}>
            <Link component={RouterLink} to={lang === 'sw' ? '/sw' : '/'} aria-label="Velaro Events" sx={{ display: 'flex' }}>
              <Box component="img" src="/brand/lockup-ink.svg" alt="Velaro Events" sx={{ height: { xs: 22, sm: 28 }, width: 'auto' }} />
            </Link>
            <Stack direction="row" spacing={3} component="nav" sx={{ ml: 4, display: { xs: 'none', md: 'flex' } }}>
              {([['features', c.nav.features], ['how', c.nav.how], ['pricing', c.nav.pricing], ['faq', c.nav.faq]] as const).map(([id, label]) => (
                <Link key={id} href={`#${id}`} underline="hover" color="text.primary" sx={{ fontWeight: 500, fontSize: 15 }}>{label}</Link>
              ))}
            </Stack>
            <Box sx={{ flex: 1 }} />
            {/* Real links, so search engines find both language versions. */}
            <ToggleButtonGroup size="small" exclusive value={lang} onChange={(_, v) => v && setLang(v)} aria-label="Language">
              <ToggleButton value="sw" component={RouterLink} to="/sw" hrefLang="sw" lang="sw" sx={{ py: 0.25, px: 1 }}>SW</ToggleButton>
              <ToggleButton value="en" component={RouterLink} to="/" hrefLang="en" lang="en" sx={{ py: 0.25, px: 1 }}>EN</ToggleButton>
            </ToggleButtonGroup>
            {!signedIn && (
              <Button component={RouterLink} to="/login" color="primary" sx={{ display: { xs: 'none', sm: 'inline-flex' } }}>{c.nav.signin}</Button>
            )}
            <Button component={RouterLink} to={startTo} variant="contained" sx={{ whiteSpace: 'nowrap' }}>{signedIn ? c.nav.openApp : c.nav.start}</Button>
          </Container>
        </Box>

        {/* Hero */}
        <Container maxWidth="lg" sx={{ pt: { xs: 6, md: 10 }, pb: { xs: 8, md: 12 } }}>
          <Grid container spacing={{ xs: 6, md: 8 }} sx={{ alignItems: 'center' }}>
            <Grid size={{ xs: 12, md: 7 }}>
              <Chip label={c.hero.eyebrow} sx={{ bgcolor: C.mist, color: C.obsidian, fontWeight: 500, mb: 3, height: 'auto', py: 0.75, '& .MuiChip-label': { whiteSpace: 'normal' } }} />
              <Typography variant="h1" sx={{ fontSize: { xs: 40, sm: 52, md: 60 }, lineHeight: 1.05, mb: 3 }}>{c.hero.title}</Typography>
              <Typography sx={{ fontSize: { xs: 17, md: 19 }, color: C.muted, maxWidth: 560, mb: 4, lineHeight: 1.6 }}>{c.hero.body}</Typography>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mb: 2 }}>
                <Button component={RouterLink} to={startTo} size="large" variant="contained" color="secondary">{startLabel}</Button>
                <Button href="#pricing" size="large" variant="outlined">{c.hero.secondary}</Button>
              </Stack>
              <Typography variant="body2" color="text.secondary">{c.hero.note}</Typography>
            </Grid>
            <Grid size={{ xs: 12, md: 5 }}>
              <HeroCard lang={lang} />
            </Grid>
          </Grid>
        </Container>

        {/* Features */}
        <Box id="features" sx={{ bgcolor: C.cream, borderTop: `1px solid ${C.line}`, borderBottom: `1px solid ${C.line}`, py: { xs: 8, md: 12 }, scrollMarginTop: 64 }}>
          <Container maxWidth="lg">
            <Typography variant="h2" sx={{ fontSize: { xs: 30, md: 40 }, maxWidth: 640, mb: 6 }}>{c.features.title}</Typography>
            <Grid container spacing={3}>
              {c.features.items.map((f, i) => {
                const Icon = FEATURE_ICONS[i];
                return (
                  <Grid key={f.t} size={{ xs: 12, sm: 6, md: 4 }}>
                    <Box sx={{ height: '100%' }}>
                      <Box sx={{ width: 44, height: 44, borderRadius: '50%', bgcolor: C.mist, color: C.obsidian, display: 'grid', placeItems: 'center', mb: 2 }}>
                        <Icon />
                      </Box>
                      <Typography variant="h6" sx={{ mb: 1 }}>{f.t}</Typography>
                      <Typography color="text.secondary" sx={{ lineHeight: 1.6 }}>{f.b}</Typography>
                    </Box>
                  </Grid>
                );
              })}
            </Grid>
          </Container>
        </Box>

        {/* How it works */}
        <Container id="how" maxWidth="lg" sx={{ py: { xs: 8, md: 12 }, scrollMarginTop: 64 }}>
          <Typography variant="h2" sx={{ fontSize: { xs: 30, md: 40 }, mb: 6 }}>{c.how.title}</Typography>
          <Grid container spacing={4}>
            {c.how.steps.map((s, i) => (
              <Grid key={s.t} size={{ xs: 12, md: 4 }}>
                <Typography sx={{ fontFamily: HEAD, fontWeight: 600, fontSize: 48, color: C.obsidian, lineHeight: 1, mb: 2 }}>{i + 1}</Typography>
                <Typography variant="h6" sx={{ mb: 1 }}>{s.t}</Typography>
                <Typography color="text.secondary" sx={{ lineHeight: 1.6 }}>{s.b}</Typography>
              </Grid>
            ))}
          </Grid>
        </Container>

        {/* Pricing */}
        <Box id="pricing" sx={{ bgcolor: C.obsidian, color: C.ivory, py: { xs: 8, md: 12 }, scrollMarginTop: 64 }}>
          <Container maxWidth="lg">
            <Typography variant="h2" sx={{ fontSize: { xs: 30, md: 40 }, mb: 1.5 }}>{c.pricing.title}</Typography>
            <Typography sx={{ fontSize: 18, opacity: 0.85, mb: 6 }}>{c.pricing.body}</Typography>
            <Grid container spacing={3} sx={{ alignItems: 'stretch' }}>
              {plans.map((p) => (
                <Grid key={p.id} size={{ xs: 12, md: 12 / Math.min(Math.max(plans.length, 1), 4) }}>
                  <Paper sx={{
                    p: 4, height: '100%', display: 'flex', flexDirection: 'column', position: 'relative',
                    border: p.highlight ? `2px solid ${C.gold}` : `1px solid ${C.line}`,
                  }}>
                    {p.highlight && (
                      <Chip label={c.pricing.popular} size="small" sx={{ position: 'absolute', top: -12, left: 24, bgcolor: C.gold, color: C.ink, fontWeight: 600 }} />
                    )}
                    <Typography variant="h5" sx={{ mb: 0.5 }}>{p.name[lang]}</Typography>
                    <Typography color="text.secondary" sx={{ mb: 3, minHeight: 48 }}>{p.blurb[lang]}</Typography>
                    <Box sx={{ mb: 3 }}>
                      <Typography component="span" sx={{ fontFamily: HEAD, fontWeight: 600, fontSize: 36, letterSpacing: '-0.02em' }}>
                        {tzs(p.price)}
                      </Typography>
                      {p.price > 0 && <Typography component="span" color="text.secondary" sx={{ ml: 1 }}>{c.pricing.perEvent}</Typography>}
                    </Box>
                    <Stack spacing={1.25} sx={{ mb: 4, flex: 1 }}>
                      {p.features.map((f, i) => (
                        <Stack key={i} direction="row" spacing={1.25} sx={{ alignItems: 'flex-start' }}>
                          <CheckRoundedIcon sx={{ color: C.obsidian, fontSize: 20, mt: '2px' }} />
                          <Typography>{f[lang]}</Typography>
                        </Stack>
                      ))}
                    </Stack>
                    <Button component={RouterLink} to={startTo} fullWidth size="large"
                      variant={p.highlight ? 'contained' : 'outlined'} color={p.highlight ? 'secondary' : 'primary'}>
                      {p.price === 0 ? c.pricing.startFree : `${c.pricing.choose} ${p.name[lang]}`}
                    </Button>
                  </Paper>
                </Grid>
              ))}
            </Grid>

            <Box sx={{ mt: 6, p: { xs: 3, md: 4 }, borderRadius: 2.5, border: '1px solid rgba(250,248,245,0.25)' }}>
              <Grid container spacing={4} sx={{ alignItems: 'center' }}>
                <Grid size={{ xs: 12, md: 5 }}>
                  <Typography variant="h5" sx={{ mb: 1 }}>{c.pricing.smsTitle}</Typography>
                  <Typography sx={{ opacity: 0.85, lineHeight: 1.6 }}>{c.pricing.smsBody}</Typography>
                </Grid>
                <Grid size={{ xs: 12, md: 7 }}>
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                    {pricing.smsBundles.map((b) => (
                      <Box key={b.sms} sx={{ flex: 1, p: 2.5, borderRadius: 2, bgcolor: 'rgba(250,248,245,0.08)' }}>
                        <Typography sx={{ fontFamily: HEAD, fontWeight: 600, fontSize: 22 }}>{b.sms.toLocaleString('en-US')} {c.pricing.sms}</Typography>
                        <Typography sx={{ fontWeight: 600, color: C.gold }}>{tzs(b.price)}</Typography>
                        <Typography variant="body2" sx={{ opacity: 0.75 }}>{b.sms > 0 ? `${tzs(Math.round(b.price / b.sms))} ${c.pricing.perSms}` : ''}</Typography>
                      </Box>
                    ))}
                  </Stack>
                </Grid>
              </Grid>
            </Box>
            {pricing.draftNote && <Typography variant="body2" sx={{ mt: 3, opacity: 0.7 }}>{c.pricing.draft}</Typography>}
          </Container>
        </Box>

        {/* FAQ */}
        <Container id="faq" maxWidth="md" sx={{ py: { xs: 8, md: 12 }, scrollMarginTop: 64 }}>
          <Typography variant="h2" sx={{ fontSize: { xs: 30, md: 40 }, mb: 4 }}>{c.faq.title}</Typography>
          {c.faq.items.map((f) => (
            <Accordion key={f.q} disableGutters sx={{ bgcolor: 'transparent', border: 'none', borderBottom: `1px solid ${C.line}` }}>
              <AccordionSummary expandIcon={<ExpandMoreRoundedIcon />} sx={{ px: 0 }}>
                <Typography sx={{ fontWeight: 600, fontSize: 17 }}>{f.q}</Typography>
              </AccordionSummary>
              <AccordionDetails sx={{ px: 0, pt: 0 }}>
                <Typography color="text.secondary" sx={{ lineHeight: 1.6 }}>{f.a}</Typography>
              </AccordionDetails>
            </Accordion>
          ))}
        </Container>

        {/* Final call to action */}
        <Container maxWidth="lg" sx={{ pb: { xs: 8, md: 12 } }}>
          <Box sx={{ bgcolor: C.ink, color: C.ivory, borderRadius: 4, p: { xs: 4, md: 8 }, textAlign: 'center' }}>
            <Typography variant="h2" sx={{ fontSize: { xs: 28, md: 40 }, mb: 1.5 }}>{c.cta.title}</Typography>
            <Typography sx={{ opacity: 0.85, fontSize: 18, mb: 4 }}>{c.cta.body}</Typography>
            <Button component={RouterLink} to={startTo} size="large" variant="contained" color="secondary">{signedIn ? c.nav.openApp : c.cta.button}</Button>
          </Box>
        </Container>

        <Divider />
        <Container maxWidth="lg" component="footer" sx={{ py: 4, display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'center', justifyContent: 'space-between' }}>
          <Box component="img" src="/brand/lockup-ink.svg" alt="Velaro Events" sx={{ height: 22, width: 'auto' }} />
          <Stack direction="row" component="nav" spacing={2.5} aria-label={LEGAL_UI[lang].privacy + ', ' + LEGAL_UI[lang].terms}>
            {(['privacy', 'terms', 'contact'] as const).map((k) => (
              <Link key={k} component={RouterLink} to={`/${k}${lang === 'sw' ? '?lang=sw' : ''}`} underline="hover" color="text.secondary" variant="body2">{LEGAL_UI[lang][k]}</Link>
            ))}
          </Stack>
          <Typography variant="body2" color="text.secondary">© {YEAR} {c.footer.rights}</Typography>
        </Container>
      </Box>
    </ThemeProvider>
  );
}

/** A small, static picture of an event's totals: what the app's dashboard shows. */
function HeroCard({ lang }: { lang: Lang }) {
  const c = COPY[lang].card;
  const pledged = 18_400_000;
  const collected = 12_650_000;
  const pct = Math.round((collected / pledged) * 100);
  return (
    <Paper sx={{ p: 3.5, borderRadius: 4 }} aria-hidden>
      <Stack direction="row" spacing={2} sx={{ alignItems: 'center', mb: 3 }}>
        <Ring pct={pct} />
        <Box>
          <Typography variant="body2" color="text.secondary">{c.event}</Typography>
          <Typography sx={{ fontFamily: HEAD, fontWeight: 600, fontSize: 28, letterSpacing: '-0.02em' }}>{tzs(collected)}</Typography>
          <Typography variant="body2" color="text.secondary">{c.collected}</Typography>
        </Box>
      </Stack>
      <LinearProgress variant="determinate" value={pct} sx={{ height: 8, borderRadius: 4, bgcolor: C.mist, mb: 2, '& .MuiLinearProgress-bar': { bgcolor: C.gold, borderRadius: 4 } }} />
      <Stack direction="row" sx={{ justifyContent: 'space-between', mb: 3 }}>
        <Box>
          <Typography variant="body2" color="text.secondary">{c.pledged}</Typography>
          <Typography sx={{ fontWeight: 600 }}>{tzs(pledged)}</Typography>
        </Box>
        <Box sx={{ textAlign: 'right' }}>
          <Typography variant="body2" color="text.secondary">{c.outstanding}</Typography>
          <Typography sx={{ fontWeight: 600 }}>{tzs(pledged - collected)}</Typography>
        </Box>
      </Stack>
      <Box sx={{ bgcolor: C.mist, borderRadius: 2, p: 2 }}>
        <Typography variant="caption" sx={{ color: C.obsidian, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{c.latest}</Typography>
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mt: 0.5 }}>
          <Typography sx={{ fontWeight: 500 }}>{c.from}</Typography>
          <Typography sx={{ fontWeight: 600, whiteSpace: 'nowrap', ml: 1 }}>{tzs(150_000)}</Typography>
        </Stack>
        <Chip label={c.paid} size="small" sx={{ mt: 1, bgcolor: C.obsidian, color: C.ivory }} />
      </Box>
    </Paper>
  );
}

function Ring({ pct }: { pct: number }) {
  const r = 26;
  const len = 2 * Math.PI * r;
  return (
    <Box component="svg" viewBox="0 0 64 64" sx={{ width: 64, height: 64, flexShrink: 0 }}>
      <circle cx="32" cy="32" r={r} fill="none" stroke={C.mist} strokeWidth="8" />
      <circle cx="32" cy="32" r={r} fill="none" stroke={C.obsidian} strokeWidth="8" strokeLinecap="round"
        strokeDasharray={`${(len * pct) / 100} ${len}`} transform="rotate(-90 32 32)" />
      <text x="32" y="37" textAnchor="middle" fontSize="14" fontWeight="600" fill={C.ink} fontFamily={HEAD}>{pct}%</text>
    </Box>
  );
}
