import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Alert, Box, Button, Divider, FormControlLabel, IconButton, Paper, Stack, Switch, TextField, Typography } from '@mui/material';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import { useTranslation } from 'react-i18next';
import { store } from '../data';
import { DEFAULT_PRICING, PRICING_KEY, type Plan, type Pricing } from '../site/pricing';

// Super admin editor for the prices on the public site (/pricing).
// Saved to Firestore settings/pricing; the site reads it on every visit.

const lines = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean);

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

export default function AdminPricing() {
  const { t } = useTranslation();
  const [plans, setPlans] = useState<PlanDraft[]>(DEFAULT_PRICING.plans.map(toDraft));
  const [bundles, setBundles] = useState(DEFAULT_PRICING.smsBundles);
  const [draftNote, setDraftNote] = useState(DEFAULT_PRICING.draftNote);
  const [saved, setSaved] = useState<boolean | null>(null);
  const [msg, setMsg] = useState<{ sev: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    store.getSetting?.<Pricing>(PRICING_KEY).then((p) => {
      setSaved(!!p?.plans?.length);
      if (!p?.plans?.length) return;
      setPlans(p.plans.map(toDraft));
      setBundles(p.smsBundles ?? []);
      setDraftNote(!!p.draftNote);
    }).catch((e) => { setSaved(false); setMsg({ sev: 'error', text: t('admin.pricing.loadFailed', { error: (e as Error).message }) }); });
  }, []);

  const setPlan = (i: number, patch: Partial<Plan>) =>
    setPlans(plans.map((d, j) => (j === i ? { ...d, plan: { ...d.plan, ...patch } } : d)));
  const setText = (i: number, key: 'featuresEn' | 'featuresSw', v: string) =>
    setPlans(plans.map((d, j) => (j === i ? { ...d, [key]: v } : d)));

  async function save() {
    setBusy(true);
    try {
      const value: Pricing = {
        plans: plans.map(fromDraft),
        smsBundles: bundles.filter((b) => b.sms > 0).sort((a, b) => a.sms - b.sms),
        draftNote,
      };
      await store.setSetting?.(PRICING_KEY, value);
      setSaved(true);
      setMsg({ sev: 'success', text: t('admin.pricing.saved') });
    } catch (e) {
      setMsg({ sev: 'error', text: t('admin.pricing.notSaved', { error: (e as Error).message }) });
    } finally {
      setBusy(false);
    }
  }

  const num = (v: string) => Math.max(0, Number(v.replace(/[^\d]/g, '')) || 0);

  return (
    <Paper sx={{ p: 3, mb: 3 }}>
      <Stack direction="row" spacing={2} sx={{ alignItems: 'center', mb: 2, flexWrap: 'wrap' }}>
        <Typography variant="body2" color="text.secondary" sx={{ flex: 1, minWidth: 240 }}>
          {t('admin.pricing.intro')}
          {saved === false && t('admin.pricing.nothingSaved')}
        </Typography>
        <Button component={RouterLink} to="/pricing" target="_blank">{t('admin.pricing.viewOnSite')}</Button>
      </Stack>
      {msg && <Alert severity={msg.sev} onClose={() => setMsg(null)} sx={{ mb: 2 }}>{msg.text}</Alert>}

      <Stack spacing={3} divider={<Divider />}>
        {plans.map((d, i) => (
          <Box key={i}>
            <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ mb: 1.5, alignItems: { md: 'center' } }}>
              <TextField label={t('admin.pricing.nameEn')} value={d.plan.name.en} onChange={(e) => setPlan(i, { name: { ...d.plan.name, en: e.target.value } })} />
              <TextField label={t('admin.pricing.nameSw')} value={d.plan.name.sw} onChange={(e) => setPlan(i, { name: { ...d.plan.name, sw: e.target.value } })} />
              <TextField label={t('admin.pricing.price')} value={d.plan.price ? d.plan.price.toLocaleString('en-US') : '0'} inputMode="numeric"
                onChange={(e) => setPlan(i, { price: num(e.target.value) })} />
              <FormControlLabel control={<Switch checked={!d.plan.hidden} onChange={(e) => setPlan(i, { hidden: !e.target.checked })} />} label={t('admin.pricing.show')} />
              <FormControlLabel control={<Switch checked={!!d.plan.highlight} onChange={(e) => setPlan(i, { highlight: e.target.checked })} />} label={t('admin.pricing.popular')} sx={{ whiteSpace: 'nowrap' }} />
              <IconButton aria-label={t('admin.pricing.removePlan')} onClick={() => setPlans(plans.filter((_, j) => j !== i))}><DeleteOutlineRoundedIcon /></IconButton>
            </Stack>
            <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ mb: 1.5 }}>
              <TextField label={t('admin.pricing.blurbEn')} value={d.plan.blurb.en} onChange={(e) => setPlan(i, { blurb: { ...d.plan.blurb, en: e.target.value } })} />
              <TextField label={t('admin.pricing.blurbSw')} value={d.plan.blurb.sw} onChange={(e) => setPlan(i, { blurb: { ...d.plan.blurb, sw: e.target.value } })} />
            </Stack>
            <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5}>
              <TextField label={t('admin.pricing.featuresEn')} multiline minRows={4} value={d.featuresEn} onChange={(e) => setText(i, 'featuresEn', e.target.value)} />
              <TextField label={t('admin.pricing.featuresSw')} multiline minRows={4} value={d.featuresSw} onChange={(e) => setText(i, 'featuresSw', e.target.value)} />
            </Stack>
          </Box>
        ))}
      </Stack>
      <Button sx={{ mt: 2 }} onClick={() => setPlans([...plans, toDraft({
        id: `plan-${Date.now().toString(36)}`, name: { en: 'New plan', sw: 'Kifurushi kipya' }, price: 0,
        blurb: { en: '', sw: '' }, features: [],
      })])}>{t('admin.pricing.addPlan')}</Button>

      <Typography variant="body2" sx={{ fontWeight: 600, mt: 4, mb: 1.5 }}>{t('admin.pricing.bundles')}</Typography>
      <Stack spacing={1.5}>
        {bundles.map((b, i) => (
          <Stack key={i} direction="row" spacing={1.5} sx={{ alignItems: 'center', maxWidth: 520 }}>
            <TextField label="SMS" value={b.sms.toLocaleString('en-US')} inputMode="numeric"
              onChange={(e) => setBundles(bundles.map((x, j) => (j === i ? { ...x, sms: num(e.target.value) } : x)))} />
            <TextField label={t('admin.pricing.priceTzs')} value={b.price.toLocaleString('en-US')} inputMode="numeric"
              onChange={(e) => setBundles(bundles.map((x, j) => (j === i ? { ...x, price: num(e.target.value) } : x)))} />
            <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'nowrap', minWidth: 90 }}>
              {b.sms ? t('admin.pricing.perSms', { price: Math.round(b.price / b.sms) }) : ''}
            </Typography>
            <IconButton aria-label={t('admin.pricing.removeBundle')} onClick={() => setBundles(bundles.filter((_, j) => j !== i))}><DeleteOutlineRoundedIcon /></IconButton>
          </Stack>
        ))}
      </Stack>
      <Button sx={{ mt: 1 }} onClick={() => setBundles([...bundles, { sms: 0, price: 0 }])}>{t('admin.pricing.addBundle')}</Button>

      <Stack direction="row" spacing={2} sx={{ alignItems: 'center', mt: 3, flexWrap: 'wrap' }}>
        <FormControlLabel control={<Switch checked={draftNote} onChange={(e) => setDraftNote(e.target.checked)} />}
          label={t('admin.pricing.draftNote')} />
        <Box sx={{ flex: 1 }} />
        <Button variant="contained" disabled={busy || !plans.length} onClick={save}>{t('admin.pricing.save')}</Button>
      </Stack>
    </Paper>
  );
}
