import { useEffect, useState, type ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
  Alert, Box, Button, Card, CardActionArea, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel,
  IconButton, InputAdornment, MenuItem, Paper, Skeleton, Stack, Switch, TextField, Typography, useMediaQuery, useTheme,
} from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import CheckCircleOutlineRoundedIcon from '@mui/icons-material/CheckCircleOutlineRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded';
import StarRoundedIcon from '@mui/icons-material/StarRounded';
import { useTranslation } from 'react-i18next';
import { store } from '../data';
import { DEFAULT_CARD_DESIGN_PRICE, DEFAULT_PRICING, PRICING_KEY, cardDesignPrice, type PayTo, type Plan, type Pricing } from '../site/pricing';
import { DEFAULT_LIMITS, limitsFor, type PlanLimits } from '../domain/plans';
import type { PaymentMethod, PlanId } from '../domain/types';

const APP_PLANS = Object.keys(DEFAULT_LIMITS) as PlanId[];
const PAY_METHODS: PaymentMethod[] = ['mpesa', 'mixx', 'airtel', 'halopesa', 'bank', 'other'];

// Super admin editor for the prices on the public site (/pricing).
// Saved in settings 'pricing'; the site reads it on every visit. Plan limits and the payment
// numbers saved here are also what the app and the database enforce and show (see the plans migration).

const lines = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean);
const num = (v: string) => Math.max(0, Number(v.replace(/[^\d]/g, '')) || 0);
const fmt = (n: number) => n.toLocaleString('en-US');

type PlanDraft = { plan: Plan; featuresEn: string; featuresSw: string };

function toDraft(p: Plan): PlanDraft {
  return { plan: p, featuresEn: p.features.map((f) => f.en).join('\n'), featuresSw: p.features.map((f) => f.sw).join('\n') };
}

function fromDraft(d: PlanDraft): Plan {
  const en = lines(d.featuresEn);
  const sw = lines(d.featuresSw);
  const features = Array.from({ length: Math.max(en.length, sw.length) }, (_, i) => ({ en: en[i] ?? sw[i], sw: sw[i] ?? en[i] }));
  return { ...d.plan, features };
}

// Shared look for things you can press: quick colour change, a small press, no motion for people who turned it off.
const pressable = {
  transition: 'background-color 160ms cubic-bezier(0.23, 1, 0.32, 1), transform 120ms cubic-bezier(0.23, 1, 0.32, 1)',
  '&:active': { transform: 'scale(0.99)' },
  '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
  '@media (prefers-reduced-motion: reduce)': { transition: 'none', '&:active': { transform: 'none' } },
} as const;

const PLAN_ROWS = 6; // header, price, blurb, limits, features, footer: every card shares these rows so they line up

export default function AdminPricing() {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const narrow = useMediaQuery(theme.breakpoints.down('sm'));
  const lang = i18n.language?.startsWith('sw') ? 'sw' : 'en';
  const other = lang === 'sw' ? 'en' : 'sw';

  const [plans, setPlans] = useState<PlanDraft[]>(DEFAULT_PRICING.plans.map(toDraft));
  const [bundles, setBundles] = useState(DEFAULT_PRICING.smsBundles);
  const [draftNote, setDraftNote] = useState(DEFAULT_PRICING.draftNote);
  const [payTo, setPayTo] = useState<PayTo[]>(DEFAULT_PRICING.payTo ?? []);
  const [cardDesign, setCardDesign] = useState(DEFAULT_CARD_DESIGN_PRICE);
  // Keys this editor does not show (e.g. whatsappRate) are kept when saving.
  const [rest, setRest] = useState<Partial<Pricing>>({});
  const [saved, setSaved] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ sev: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [payTouched, setPayTouched] = useState<Set<number>>(new Set());

  async function load() {
    try {
      const p = await store.getSetting?.<Pricing>(PRICING_KEY);
      const has = !!p?.plans?.length;
      setSaved(has);
      setPlans((has ? p!.plans : DEFAULT_PRICING.plans).map(toDraft));
      setBundles(has ? (p!.smsBundles ?? []) : DEFAULT_PRICING.smsBundles);
      setDraftNote(has ? !!p!.draftNote : DEFAULT_PRICING.draftNote);
      setPayTo(has ? (p!.payTo ?? []) : (DEFAULT_PRICING.payTo ?? []));
      setCardDesign(has ? cardDesignPrice(p!) : DEFAULT_CARD_DESIGN_PRICE);
      setRest(has ? p! : {});
    } catch (e) {
      setSaved(false);
      setMsg({ sev: 'error', text: t('admin.pricing.loadFailed', { error: (e as Error).message }) });
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { load(); }, []);

  // Leaving with unsaved edits would lose them.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // Every edit marks the page as changed until it is saved.
  const touch = <T,>(set: (v: T) => void) => (v: T) => { set(v); setDirty(true); setJustSaved(false); setMsg(null); };
  const changePlans = touch(setPlans);
  const changeBundles = touch(setBundles);
  const changePayTo = touch(setPayTo);
  const changeDraftNote = touch(setDraftNote);
  const changeCardDesign = touch(setCardDesign);
  const setPlan = (i: number, patch: Partial<Plan>) =>
    changePlans(plans.map((d, j) => (j === i ? { ...d, plan: { ...d.plan, ...patch } } : d)));
  const setText = (i: number, key: 'featuresEn' | 'featuresSw', v: string) =>
    changePlans(plans.map((d, j) => (j === i ? { ...d, [key]: v } : d)));
  function addPlan() {
    const next = [...plans, toDraft({
      id: `plan-${Date.now().toString(36)}`, name: { en: 'New plan', sw: 'Kifurushi kipya' }, price: 0,
      blurb: { en: '', sw: '' }, features: [],
    })];
    changePlans(next);
    setEditing(next.length - 1);
  }

  const namesOk = plans.every((p) => p.plan.name.en.trim() && p.plan.name.sw.trim());

  async function save() {
    setBusy(true);
    try {
      const value: Pricing = {
        ...rest,
        cardDesign,
        plans: plans.map(fromDraft),
        smsBundles: bundles.filter((b) => b.sms > 0).sort((a, b) => a.sms - b.sms),
        draftNote,
        payTo: payTo.filter((x) => x.number.trim()),
      };
      await store.setSetting?.(PRICING_KEY, value);
      setSaved(true);
      setDirty(false);
      setJustSaved(true);
      setMsg(null);
    } catch (e) {
      setMsg({ sev: 'error', text: t('admin.pricing.notSaved', { error: (e as Error).message }) });
    } finally {
      setBusy(false);
    }
  }

  async function discard() {
    setLoading(true);
    setEditing(null);
    setPayTouched(new Set());
    setDirty(false);
    setMsg(null);
    await load();
  }

  const section = (id: string, title: string, help: string, children: ReactNode, action?: ReactNode) => (
    <Paper component="section" aria-labelledby={id} sx={{ p: { xs: 2, md: 3 }, minWidth: 0 }}>
      <Stack direction="row" spacing={2} sx={{ alignItems: 'flex-start', justifyContent: 'space-between', mb: 2.5, flexWrap: 'wrap', rowGap: 1 }}>
        <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
          <Typography id={id} variant="subtitle1" component="h2" sx={{ fontWeight: 600, lineHeight: 1.3 }}>{title}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ maxWidth: '65ch', textWrap: 'pretty' }}>{help}</Typography>
        </Box>
        {action}
      </Stack>
      {children}
    </Paper>
  );

  if (loading) {
    return (
      <Stack spacing={3} aria-busy="true">
        <Paper sx={{ p: { xs: 2, md: 3 } }}>
          <Skeleton width={120} height={24} />
          <Skeleton width="55%" height={20} sx={{ mb: 2.5 }} />
          <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: 'repeat(auto-fill, minmax(min(260px, 100%), 1fr))' }}>
            {[0, 1, 2].map((k) => <Skeleton key={k} variant="rounded" height={330} />)}
          </Box>
        </Paper>
      </Stack>
    );
  }

  const d = editing === null ? null : plans[editing];
  const shown = plans.filter((p) => !p.plan.hidden).length;
  const planName = (p: Plan) => p.name[lang].trim() || p.name.en.trim() || t('admin.pricing.untitled');

  // Bundle table: the same columns in the header and in every row.
  const bundleCols = { xs: 'minmax(88px, 1fr) minmax(104px, 1fr) 40px', sm: 'minmax(104px, 1fr) minmax(112px, 1.2fr) 92px 40px' };
  const numeric = { style: { textAlign: 'right' as const, fontVariantNumeric: 'tabular-nums' as const } };

  const status = !namesOk ? { tone: 'warning.main', text: t('admin.pricing.nameNeeded') }
    : busy ? { tone: 'text.secondary', text: t('admin.pricing.saving') }
    : dirty ? { tone: 'warning.main', text: t('admin.pricing.unsaved') }
    : justSaved ? { tone: 'success.main', text: t('admin.pricing.saved') }
    : null;

  return (
    <Stack spacing={3}>
      {saved === false && !msg && <Alert severity="info" variant="outlined">{t('admin.pricing.nothingSaved').trim()}</Alert>}

      {/* Plans */}
      {section('prices-plans', t('admin.pricing.plansTitle'), t('admin.pricing.plansHelp'), (
        <>
          <Box sx={{ display: 'grid', columnGap: 2, rowGap: 0, mb: -2, gridTemplateColumns: 'repeat(auto-fill, minmax(min(260px, 100%), 1fr))' }}>
            {plans.map((p, i) => {
              const l = APP_PLANS.includes(p.plan.id as PlanId) ? limitsFor(p.plan.id as PlanId, p.plan.limits) : null;
              const feats = lines(lang === 'sw' ? p.featuresSw : p.featuresEn);
              const features = feats.length ? feats : lines(lang === 'sw' ? p.featuresEn : p.featuresSw);
              const hidden = !!p.plan.hidden;
              const otherName = p.plan.name[other].trim();
              return (
                <Card key={p.plan.id} variant="outlined" sx={{
                  display: 'grid', gridTemplateRows: 'subgrid', gridRow: `span ${PLAN_ROWS}`, mb: 2, borderRadius: 2, minWidth: 0,
                  borderStyle: hidden ? 'dashed' : 'solid', bgcolor: hidden ? 'var(--pl-dim)' : 'background.paper',
                  borderColor: p.plan.highlight ? 'primary.main' : 'divider',
                  boxShadow: p.plan.highlight ? (th) => `0 0 0 1px ${(th.vars ?? th).palette.primary.main}` : 'none',
                }}>
                  <CardActionArea onClick={() => setEditing(i)} aria-label={`${t('admin.pricing.editPlan')}: ${planName(p.plan)}`}
                    sx={{
                      ...pressable, gridRow: `1 / span ${PLAN_ROWS - 1}`, display: 'grid', gridTemplateRows: 'subgrid', alignContent: 'start', alignItems: 'start', justifyItems: 'stretch', textAlign: 'left',
                      px: 2.5, pt: 2.5, pb: 1, minWidth: 0,
                      '& .MuiCardActionArea-focusHighlight': { display: 'none' },
                      '@media (hover: hover) and (pointer: fine)': { '&:hover': { bgcolor: 'action.hover' }, '&:hover .plan-edit': { color: 'primary.main' } },
                    }}>
                    <Box sx={{ gridRow: 1, mb: 2, minWidth: 0 }}>
                      <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
                        <Typography variant="h6" component="h3" title={planName(p.plan)} sx={{
                          fontSize: 18, lineHeight: 1.3, flex: 1, minWidth: 0, overflowWrap: 'anywhere', color: hidden ? 'text.secondary' : 'text.primary',
                          display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                        }}>
                          {planName(p.plan)}
                        </Typography>
                        <EditOutlinedIcon className="plan-edit" fontSize="small" aria-hidden sx={{ color: 'text.secondary', mt: '2px', transition: 'color 160ms ease-out' }} />
                      </Stack>
                      {otherName && otherName !== p.plan.name[lang].trim() && (
                        <Typography variant="caption" color="text.secondary" noWrap title={otherName} sx={{ display: 'block' }}>{otherName}</Typography>
                      )}
                      {(p.plan.highlight || hidden) && (
                        <Stack direction="row" spacing={0.75} sx={{ mt: 1, flexWrap: 'wrap', rowGap: 0.75 }}>
                          {p.plan.highlight && <Chip size="small" color="primary" icon={<StarRoundedIcon />} label={t('admin.pricing.popular')} />}
                          {hidden && <Chip size="small" variant="outlined" label={t('admin.pricing.hidden')} />}
                        </Stack>
                      )}
                    </Box>

                    <Stack direction="row" spacing={0.75} sx={{ gridRow: 2, alignItems: 'baseline', flexWrap: 'wrap', mb: 1.5, fontVariantNumeric: 'tabular-nums' }}>
                      {p.plan.price ? (
                        <>
                          <Typography component="span" variant="body2" color="text.secondary">TZS</Typography>
                          <Typography component="span" sx={{ fontSize: 28, fontWeight: 600, lineHeight: 1, letterSpacing: '-0.02em' }}>{fmt(p.plan.price)}</Typography>
                          <Typography component="span" variant="body2" color="text.secondary">{t('admin.pricing.perEvent')}</Typography>
                        </>
                      ) : (
                        <Typography component="span" sx={{ fontSize: 28, fontWeight: 600, lineHeight: 1, letterSpacing: '-0.02em' }}>{t('admin.pricing.free')}</Typography>
                      )}
                    </Stack>

                    <Typography variant="body2" color="text.secondary" sx={{
                      gridRow: 3, mb: 2, overflowWrap: 'anywhere', textWrap: 'pretty',
                      display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                    }}>{p.plan.blurb[lang] || p.plan.blurb[other]}</Typography>

                    <Box component="dl" sx={{ gridRow: 4, m: 0, mb: 2, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', alignContent: 'start', rowGap: 0.75, columnGap: 2, fontSize: 14, fontVariantNumeric: 'tabular-nums' }}>
                      {l && ([
                        [t('admin.pricing.limitContributors'), l.contributors == null ? t('upgrade.unlimited') : fmt(l.contributors)],
                        [t('admin.pricing.limitCommittee'), l.committee == null ? t('upgrade.unlimited') : fmt(l.committee)],
                        [t('admin.pricing.limitManagers'), l.managers == null ? t('upgrade.unlimited') : fmt(l.managers)],
                        [t('admin.pricing.limitSms'), fmt(l.sms)],
                      ] as const).map(([k, v]) => (
                        <Box key={k} sx={{ display: 'contents' }}>
                          <Box component="dt" sx={{ color: 'text.secondary' }}>{k}</Box>
                          <Box component="dd" sx={{ m: 0, fontWeight: 600, textAlign: 'right' }}>{v}</Box>
                        </Box>
                      ))}
                    </Box>

                    <Box component="ul" sx={{ gridRow: 5, listStyle: 'none', m: 0, p: 0, mb: 1.5, minWidth: 0 }}>
                      {!features.length && <Typography component="li" variant="body2" color="text.secondary">{t('admin.pricing.noFeatures')}</Typography>}
                      {features.slice(0, 3).map((f, k) => (
                        <Stack key={k} component="li" direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0, mb: 0.5 }}>
                          <CheckRoundedIcon aria-hidden sx={{ fontSize: 16, color: 'success.main', flexShrink: 0 }} />
                          <Typography variant="body2" noWrap title={f} sx={{ minWidth: 0 }}>{f}</Typography>
                        </Stack>
                      ))}
                      {features.length > 3 && <Typography component="li" variant="caption" color="text.secondary" sx={{ pl: 3 }}>{t('admin.pricing.moreFeatures', { n: features.length - 3 })}</Typography>}
                    </Box>
                  </CardActionArea>

                  <Box sx={{ gridRow: PLAN_ROWS, px: 2.5, py: 0.5, borderTop: '1px solid', borderColor: 'divider' }}>
                    <FormControlLabel
                      control={<Switch size="small" checked={!hidden} onChange={(e) => setPlan(i, { hidden: !e.target.checked })} />}
                      label={<Typography variant="body2">{t('admin.pricing.shownOnSite')}</Typography>} />
                  </Box>
                </Card>
              );
            })}

            <Card variant="outlined" sx={{ gridRow: `span ${PLAN_ROWS}`, mb: 2, borderRadius: 2, borderStyle: 'dashed', minHeight: 160, display: 'grid' }}>
              <CardActionArea onClick={addPlan} sx={{ ...pressable, display: 'flex', flexDirection: 'column', gap: 1, color: 'text.secondary', p: 2.5,
                '@media (hover: hover) and (pointer: fine)': { '&:hover': { bgcolor: 'action.hover', color: 'primary.main' } } }}>
                <AddRoundedIcon />
                <Typography variant="body2" sx={{ fontWeight: 600 }}>{t('admin.pricing.addPlan')}</Typography>
              </CardActionArea>
            </Card>
          </Box>

          <Box sx={{ mt: 4, pt: 2, borderTop: '1px solid', borderColor: 'divider' }}>
            <FormControlLabel
              control={<Switch size="small" checked={draftNote} onChange={(e) => changeDraftNote(e.target.checked)} />}
              label={<Typography variant="body2">{t('admin.pricing.draftNote')}</Typography>} />
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', ml: 6 }}>{t('admin.pricing.draftNoteHelp')}</Typography>
          </Box>
        </>
      ), (
        <Stack spacing={0.5} sx={{ alignItems: { xs: 'flex-start', sm: 'flex-end' } }}>
          <Button component={RouterLink} to="/pricing" target="_blank" size="small" endIcon={<OpenInNewRoundedIcon fontSize="small" />}>{t('admin.pricing.viewOnSite')}</Button>
          <Typography variant="caption" color="text.secondary" sx={{ px: 1 }}>{t('admin.pricing.summary', { shown, total: plans.length })}</Typography>
        </Stack>
      ))}

      <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) minmax(0, 1fr)' }, alignItems: 'start' }}>
        {/* SMS bundles: a small table, numbers right-aligned so sizes and prices compare down the column */}
        {section('prices-bundles', t('admin.pricing.bundles'), t('admin.pricing.bundlesHelp'), (
          <>
            {!bundles.length ? (
              <Box sx={{ border: '1px dashed', borderColor: 'divider', borderRadius: 1, p: 2.5, textAlign: 'center' }}>
                <Typography variant="body2" color="text.secondary" sx={{ textWrap: 'balance' }}>{t('admin.pricing.noBundles')}</Typography>
              </Box>
            ) : (
              <Box role="table" aria-labelledby="prices-bundles">
                <Box role="row" sx={{ display: { xs: 'none', sm: 'grid' }, gridTemplateColumns: bundleCols, columnGap: 1.5, pb: 0.75, mb: 1, borderBottom: '1px solid', borderColor: 'divider' }}>
                  {[t('admin.pricing.colSms'), t('admin.pricing.priceTzs'), t('admin.pricing.colPer')].map((h) => (
                    <Typography key={h} role="columnheader" variant="caption" color="text.secondary" sx={{ textAlign: 'right', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', fontSize: 11 }}>{h}</Typography>
                  ))}
                  <span role="columnheader" aria-label={t('admin.pricing.removeBundle')} />
                </Box>
                <Stack spacing={1.25}>
                  {bundles.map((b, i) => (
                    <Box key={i} role="row" sx={{ display: 'grid', gridTemplateColumns: bundleCols, columnGap: 1.5, rowGap: 0.5, alignItems: 'center' }}>
                      <Box role="cell"><TextField label={narrow ? t('admin.pricing.colSms') : undefined} value={fmt(b.sms)}
                        slotProps={{ htmlInput: { inputMode: 'numeric', 'aria-label': t('admin.pricing.colSms'), ...numeric } }}
                        onChange={(e) => changeBundles(bundles.map((x, j) => (j === i ? { ...x, sms: num(e.target.value) } : x)))} /></Box>
                      <Box role="cell"><TextField label={narrow ? t('admin.pricing.priceTzs') : undefined} value={fmt(b.price)}
                        slotProps={{ htmlInput: { inputMode: 'numeric', 'aria-label': t('admin.pricing.priceTzs'), ...numeric } }}
                        onChange={(e) => changeBundles(bundles.map((x, j) => (j === i ? { ...x, price: num(e.target.value) } : x)))} /></Box>
                      <Typography role="cell" variant="body2" color="text.secondary" sx={{
                        textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums',
                        gridColumn: { xs: '1 / 3', sm: 'auto' }, gridRow: { xs: 2, sm: 'auto' },
                      }}>{b.sms ? t('admin.pricing.perSms', { price: fmt(Math.round(b.price / b.sms)) }) : '–'}</Typography>
                      <Box role="cell" sx={{ gridColumn: { xs: 3, sm: 4 }, gridRow: { xs: 1, sm: 'auto' } }}>
                        <IconButton size="small" aria-label={t('admin.pricing.removeBundle')} onClick={() => changeBundles(bundles.filter((_, j) => j !== i))}><DeleteOutlineRoundedIcon fontSize="small" /></IconButton>
                      </Box>
                    </Box>
                  ))}
                </Stack>
              </Box>
            )}
            <Button sx={{ mt: 2 }} startIcon={<AddRoundedIcon />} onClick={() => changeBundles([...bundles, { sms: 0, price: 0 }])}>{t('admin.pricing.addBundle')}</Button>
          </>
        ))}

        {/* Where customers pay */}
        {section('prices-pay', t('admin.pricing.payTitle'), t('admin.pricing.payNote'), (
          <Box sx={{ containerType: 'inline-size' }}>
            {!payTo.length ? (
              <Alert severity="warning" variant="outlined" sx={{ alignItems: 'center' }}>{t('admin.pricing.noPay')}</Alert>
            ) : (
              <Stack spacing={1.5}>
                {payTo.map((x, i) => {
                  const missing = payTouched.has(i) && !x.number.trim();
                  return (
                    <Box key={i} sx={{
                      display: 'grid', gap: 1.5, alignItems: 'start', gridTemplateColumns: 'minmax(0, 1fr) 40px',
                      p: 1.5, border: '1px solid', borderColor: 'divider', borderRadius: 1,
                      '@container (min-width: 560px)': { gridTemplateColumns: '150px minmax(0, 1fr) minmax(0, 1fr) 40px', p: 0, border: 0 },
                    }}>
                      <TextField select label={t('admin.pricing.network')} value={x.method}
                        sx={{ gridColumn: '1 / 2', '@container (min-width: 560px)': { gridColumn: 'auto' } }}
                        onChange={(e) => changePayTo(payTo.map((y, j) => (j === i ? { ...y, method: e.target.value as PaymentMethod } : y)))}>
                        {PAY_METHODS.map((v) => <MenuItem key={v} value={v}>{t(`payments.methods.${v}`)}</MenuItem>)}
                      </TextField>
                      <TextField label={t('admin.pricing.payNumber')} value={x.number} error={missing} helperText={missing ? t('admin.pricing.numberNeeded') : undefined}
                        slotProps={{ htmlInput: { inputMode: 'tel', autoComplete: 'off' } }}
                        sx={{ gridColumn: '1 / 2', '@container (min-width: 560px)': { gridColumn: 'auto' } }}
                        onBlur={() => setPayTouched((s) => new Set(s).add(i))}
                        onChange={(e) => changePayTo(payTo.map((y, j) => (j === i ? { ...y, number: e.target.value } : y)))} />
                      <TextField label={t('admin.pricing.accountName')} value={x.name}
                        sx={{ gridColumn: '1 / 2', '@container (min-width: 560px)': { gridColumn: 'auto' } }}
                        onChange={(e) => changePayTo(payTo.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} />
                      <IconButton size="small" aria-label={t('admin.pricing.remove')}
                        sx={{ gridColumn: 2, gridRow: 1, '@container (min-width: 560px)': { gridColumn: 'auto', gridRow: 'auto', mt: '4px' } }}
                        onClick={() => { changePayTo(payTo.filter((_, j) => j !== i)); setPayTouched(new Set()); }}><DeleteOutlineRoundedIcon fontSize="small" /></IconButton>
                    </Box>
                  );
                })}
              </Stack>
            )}
            <Button sx={{ mt: 2 }} startIcon={<AddRoundedIcon />} onClick={() => changePayTo([...payTo, { method: 'mpesa', number: '', name: '' }])}>{t('admin.pricing.addPayNumber')}</Button>
          </Box>
        ))}

        {/* Card design: one fee for our designer to make an event's invitation card */}
        {section('prices-design', t('admin.pricing.designTitle'), t('admin.pricing.designHelp'), (
          <TextField label={t('admin.pricing.priceTzs')} value={fmt(cardDesign)} sx={{ maxWidth: 220 }}
            slotProps={{ htmlInput: { inputMode: 'numeric', ...numeric } }}
            onChange={(e) => changeCardDesign(num(e.target.value))} />
        ))}
      </Box>

      {/* Save bar: sticks to the bottom of the visible page, wherever the sidebar is. */}
      <Paper sx={{ position: 'sticky', bottom: 'max(12px, env(safe-area-inset-bottom))', zIndex: 10, px: { xs: 2, md: 3 }, py: 1.5, borderRadius: 2 }}>
        {msg && <Alert severity={msg.sev} onClose={() => setMsg(null)} sx={{ mb: 1.5 }}>{msg.text}</Alert>}
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <Stack direction="row" spacing={0.75} role="status" aria-live="polite" sx={{ alignItems: 'center', minWidth: 0 }}>
            {status && (
              <>
                {status.tone === 'success.main' && <CheckCircleOutlineRoundedIcon fontSize="small" color="success" />}
                <Typography variant="body2" sx={{ color: status.tone, overflowWrap: 'anywhere' }}>{status.text}</Typography>
              </>
            )}
          </Stack>
          <Stack direction="row" spacing={1} sx={{ flexShrink: 0 }}>
            <Button color="inherit" disabled={busy || !dirty} onClick={discard}>{t('admin.pricing.discard')}</Button>
            <Button variant="contained" disabled={busy || !plans.length || !dirty || !namesOk} onClick={save}>{t('admin.pricing.save')}</Button>
          </Stack>
        </Stack>
      </Paper>

      {/* Plan editor: opens as a full screen sheet on a phone. */}
      <Dialog open={!!d} onClose={() => setEditing(null)} fullWidth maxWidth="md" scroll="paper" fullScreen={narrow}>
        {d && editing !== null && (() => {
          const i = editing;
          const l = APP_PLANS.includes(d.plan.id as PlanId) ? limitsFor(d.plan.id as PlanId, d.plan.limits) : null;
          const setLimit = (patch: Partial<PlanLimits>) => l && setPlan(i, { limits: { ...l, ...patch } });
          const cap = (v: string) => (v.trim() === '' ? null : num(v));
          const label = (s: string) => <Typography variant="overline" color="text.secondary" sx={{ display: 'block', mb: 1.5 }}>{s}</Typography>;
          const numField = { inputMode: 'numeric' as const, ...numeric };
          return (
            <>
              <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1, overflowWrap: 'anywhere' }}>
                <EditOutlinedIcon fontSize="small" sx={{ flexShrink: 0 }} /> {t('admin.pricing.editPlan')}: {planName(d.plan)}
              </DialogTitle>
              <DialogContent dividers sx={{ pt: 3 }}>
                {label(t('admin.pricing.basics'))}
                <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr 1fr' }, mb: 2 }}>
                  <TextField label={t('admin.pricing.nameEn')} value={d.plan.name.en} required error={!d.plan.name.en.trim()} helperText={!d.plan.name.en.trim() ? t('admin.pricing.required') : undefined}
                    onChange={(e) => setPlan(i, { name: { ...d.plan.name, en: e.target.value } })} />
                  <TextField label={t('admin.pricing.nameSw')} value={d.plan.name.sw} required error={!d.plan.name.sw.trim()} helperText={!d.plan.name.sw.trim() ? t('admin.pricing.required') : undefined}
                    onChange={(e) => setPlan(i, { name: { ...d.plan.name, sw: e.target.value } })} />
                  <TextField label={t('admin.pricing.price')} value={fmt(d.plan.price ?? 0)}
                    slotProps={{ htmlInput: numField, input: { startAdornment: <InputAdornment position="start">TZS</InputAdornment> } }}
                    onChange={(e) => setPlan(i, { price: num(e.target.value) })} />
                  <TextField sx={{ gridColumn: { md: 'span 3' } }} label={t('admin.pricing.blurbEn')} value={d.plan.blurb.en} onChange={(e) => setPlan(i, { blurb: { ...d.plan.blurb, en: e.target.value } })} />
                  <TextField sx={{ gridColumn: { md: 'span 3' } }} label={t('admin.pricing.blurbSw')} value={d.plan.blurb.sw} onChange={(e) => setPlan(i, { blurb: { ...d.plan.blurb, sw: e.target.value } })} />
                </Box>
                <Stack direction="row" sx={{ flexWrap: 'wrap', columnGap: 3, mb: 3.5 }}>
                  <FormControlLabel control={<Switch checked={!d.plan.hidden} onChange={(e) => setPlan(i, { hidden: !e.target.checked })} />} label={t('admin.pricing.shownOnSite')} />
                  <FormControlLabel control={<Switch checked={!!d.plan.highlight} onChange={(e) => changePlans(plans.map((p, j) => ({ ...p, plan: { ...p.plan, highlight: j === i ? e.target.checked : e.target.checked ? false : p.plan.highlight } })))} />} label={t('admin.pricing.popular')} />
                </Stack>

                {l && <>
                  {label(t('admin.pricing.limitsTitle'))}
                  <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)' }, mb: 1 }}>
                    <TextField label={t('admin.pricing.maxContributors')} placeholder={t('upgrade.unlimited')} value={l.contributors ?? ''} slotProps={{ htmlInput: numField }} onChange={(e) => setLimit({ contributors: cap(e.target.value) })} />
                    <TextField label={t('admin.pricing.maxCommittee')} placeholder={t('upgrade.unlimited')} value={l.committee ?? ''} slotProps={{ htmlInput: numField }} onChange={(e) => setLimit({ committee: cap(e.target.value) })} />
                    <TextField label={t('admin.pricing.maxManagers')} placeholder={t('upgrade.unlimited')} value={l.managers ?? ''} slotProps={{ htmlInput: numField }} onChange={(e) => setLimit({ managers: cap(e.target.value) })} />
                    <TextField label={t('admin.pricing.smsIncluded')} value={l.sms} slotProps={{ htmlInput: numField }} onChange={(e) => setLimit({ sms: num(e.target.value) })} />
                  </Box>
                  <Stack direction="row" sx={{ flexWrap: 'wrap', columnGap: 3, mb: 3.5 }}>
                    <FormControlLabel control={<Switch checked={l.cards} onChange={(e) => setLimit({ cards: e.target.checked })} />} label={t('admin.pricing.cards')} />
                    <FormControlLabel control={<Switch checked={l.smsMatching} onChange={(e) => setLimit({ smsMatching: e.target.checked })} />} label={t('admin.pricing.smsMatching')} />
                    <FormControlLabel control={<Switch checked={l.export} onChange={(e) => setLimit({ export: e.target.checked })} />} label={t('admin.pricing.csvExport')} />
                  </Stack>
                </>}

                {label(t('admin.pricing.featuresTitle'))}
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>{t('admin.pricing.featuresHelp')}</Typography>
                <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
                  <TextField label={t('admin.pricing.featuresEn')} multiline minRows={5} value={d.featuresEn} onChange={(e) => setText(i, 'featuresEn', e.target.value)} />
                  <TextField label={t('admin.pricing.featuresSw')} multiline minRows={5} value={d.featuresSw} onChange={(e) => setText(i, 'featuresSw', e.target.value)} />
                </Box>
              </DialogContent>
              <DialogActions sx={{ px: 3, py: 1.5 }}>
                <Button color="error" startIcon={<DeleteOutlineRoundedIcon />} onClick={() => { changePlans(plans.filter((_, j) => j !== i)); setEditing(null); }}>{t('admin.pricing.removePlan')}</Button>
                <Box sx={{ flex: 1 }} />
                <Button variant="contained" onClick={() => setEditing(null)}>{t('admin.pricing.done')}</Button>
              </DialogActions>
            </>
          );
        })()}
      </Dialog>
    </Stack>
  );
}
