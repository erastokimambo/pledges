import { useEffect } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Alert, Box, Container, Divider, Link, Paper, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { ThemeProvider } from '@mui/material/styles';
import { setLang } from '../i18n';
import { C, siteTheme } from './Landing';
import { DRAFT, LEGAL, LEGAL_UI, OPERATOR, UPDATED } from './legal';
import type { Lang } from './pricing';

type Page = 'privacy' | 'terms' | 'contact';

/** Language: ?lang=sw|en from the link wins, else the app's language. */
function usePageLang(): Lang {
  const { i18n } = useTranslation();
  const [params] = useSearchParams();
  const q = params.get('lang');
  if (q === 'sw' || q === 'en') return q;
  return i18n.language?.startsWith('sw') ? 'sw' : 'en';
}

/** /privacy, /terms and /contact: the public legal pages, in English and Swahili. */
export default function Legal({ page }: { page: Page }) {
  const lang = usePageLang();
  const [, setParams] = useSearchParams();
  const ui = LEGAL_UI[lang];
  const doc = page === 'contact' ? null : LEGAL[page](lang);
  const title = doc?.title ?? ui.contactTitle;

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = `${title} · Velaro Events`;
  }, [lang, title]);

  const switchLang = (v: Lang) => { setLang(v); setParams(v === 'sw' ? { lang: 'sw' } : {}, { replace: true }); };
  const q = lang === 'sw' ? '?lang=sw' : '';

  return (
    <ThemeProvider theme={siteTheme}>
      <Box sx={{ bgcolor: C.ivory, color: C.ink, minHeight: '100vh' }}>
        <Box component="header" sx={{ borderBottom: `1px solid ${C.line}` }}>
          <Container maxWidth="md" sx={{ display: 'flex', alignItems: 'center', gap: 2, py: 1.5 }}>
            <Link component={RouterLink} to={lang === 'sw' ? '/sw' : '/'} aria-label="Velaro Events" sx={{ display: 'flex' }}>
              <Box component="img" src="/brand/lockup-ink.svg" alt="Velaro Events" sx={{ height: { xs: 22, sm: 26 }, width: 'auto' }} />
            </Link>
            <Box sx={{ flex: 1 }} />
            <ToggleButtonGroup size="small" exclusive value={lang} onChange={(_, v) => v && switchLang(v)} aria-label="Language">
              <ToggleButton value="sw" sx={{ py: 0.25, px: 1 }}>SW</ToggleButton>
              <ToggleButton value="en" sx={{ py: 0.25, px: 1 }}>EN</ToggleButton>
            </ToggleButtonGroup>
          </Container>
        </Box>

        <Container maxWidth="md" component="main" sx={{ py: { xs: 4, md: 6 } }}>
          <Typography variant="h3" component="h1" sx={{ fontSize: { xs: 30, md: 40 }, mb: 1 }}>{title}</Typography>
          {doc && <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>{ui.updated}: {UPDATED}</Typography>}
          {DRAFT && page !== 'contact' && <Alert severity="warning" sx={{ mb: 3 }}>{ui.draft}</Alert>}

          {doc ? (
            <Stack spacing={3.5} sx={{ '& p, & li': { lineHeight: 1.7 } }}>
              <Typography sx={{ fontSize: 17 }}>{doc.intro}</Typography>
              {doc.sections.map((s, i) => (
                <Box key={s.h} component="section" aria-labelledby={`s${i}`}>
                  <Typography id={`s${i}`} variant="h5" component="h2" sx={{ mb: 1 }}>{i + 1}. {s.h}</Typography>
                  {s.p?.map((p) => <Typography key={p} sx={{ mb: 1 }}>{p}</Typography>)}
                  {s.list && (
                    <Box component="ul" sx={{ pl: 3, my: 1 }}>
                      {s.list.map((l) => <Typography component="li" key={l} sx={{ mb: 0.75 }}>{l}</Typography>)}
                    </Box>
                  )}
                  {s.after?.map((p) => <Typography key={p} sx={{ mb: 1 }}>{p}</Typography>)}
                </Box>
              ))}
            </Stack>
          ) : (
            <Contact lang={lang} />
          )}

          <Divider sx={{ my: 5 }} />
          <Stack direction="row" component="nav" spacing={3} sx={{ flexWrap: 'wrap' }}>
            <Link component={RouterLink} to={lang === 'sw' ? '/sw' : '/'} underline="hover">{ui.home}</Link>
            {(['privacy', 'terms', 'contact'] as const).filter((k) => k !== page).map((k) => (
              <Link key={k} component={RouterLink} to={`/${k}${q}`} underline="hover">{ui[k]}</Link>
            ))}
          </Stack>
        </Container>
      </Box>
    </ThemeProvider>
  );
}

function Contact({ lang }: { lang: Lang }) {
  const ui = LEGAL_UI[lang];
  const wa = OPERATOR.whatsapp.replace(/\D/g, '');
  const rows: [string, React.ReactNode][] = [
    ...(OPERATOR.email ? [[ui.email, <Link href={`mailto:${OPERATOR.email}`}>{OPERATOR.email}</Link>] as [string, React.ReactNode]] : []),
    ...(OPERATOR.phone ? [[ui.phone, <Link href={`tel:${OPERATOR.phone.replace(/\s/g, '')}`}>{OPERATOR.phone}</Link>] as [string, React.ReactNode]] : []),
    ...(wa ? [[ui.whatsapp, <Link href={`https://wa.me/${wa}`} target="_blank" rel="noopener">{OPERATOR.whatsapp}</Link>] as [string, React.ReactNode]] : []),
    ...(OPERATOR.address ? [[ui.address, OPERATOR.address] as [string, React.ReactNode]] : []),
    ...(OPERATOR.dpo ? [[ui.dpo, OPERATOR.dpo] as [string, React.ReactNode]] : []),
    ...(OPERATOR.pdpcNumber ? [[ui.pdpc, OPERATOR.pdpcNumber] as [string, React.ReactNode]] : []),
  ];
  return (
    <Stack spacing={3}>
      <Typography sx={{ fontSize: 17 }}>{ui.contactIntro}</Typography>
      {OPERATOR.name && <Typography sx={{ fontWeight: 600 }}>{OPERATOR.name}</Typography>}
      {rows.length ? (
        <Paper sx={{ p: 3 }}>
          <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '200px 1fr' }, rowGap: 1.5, columnGap: 2 }}>
            {rows.map(([k, v]) => (
              <Box key={k} sx={{ display: 'contents' }}>
                <Typography component="dt" color="text.secondary">{k}</Typography>
                <Typography component="dd" sx={{ m: 0, fontWeight: 500 }}>{v}</Typography>
              </Box>
            ))}
          </Box>
        </Paper>
      ) : (
        <Alert severity="info">{ui.noContact}</Alert>
      )}
      <Typography color="text.secondary">{ui.dataRequests}</Typography>
    </Stack>
  );
}
