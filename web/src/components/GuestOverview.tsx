// Dashboard pieces for guests: invitation rings (opened, answers, arrivals), recent guest activity,
// and the event's steps from guest list to the door. Content only; the dashboard puts each in its card.

import { Box, Button, Stack, Typography } from '@mui/material';
import CheckCircle from '@mui/icons-material/CheckCircle';
import RadioButtonUnchecked from '@mui/icons-material/RadioButtonUnchecked';
import DraftsOutlined from '@mui/icons-material/DraftsOutlined';
import HowToRegOutlined from '@mui/icons-material/HowToRegOutlined';
import LoginOutlined from '@mui/icons-material/LoginOutlined';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Link as RouterLink } from 'react-router-dom';
import { pct, type Activity, type GuestStats, type Rsvp, type Step } from '../domain/guests';

const RSVP_COLORS: Record<Rsvp, string> = { yes: 'var(--pl-good)', maybe: 'var(--pl-amber)', no: 'var(--pl-bad)', pending: 'var(--pl-pledged)' };

/** A donut: segments drawn clockwise from the top over a light track. */
function Ring({ segments, total, center, sub, label }: { segments: { value: number; color: string }[]; total: number; center: string; sub: string; label: string }) {
  const r = 42, c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <Box component="svg" viewBox="0 0 100 100" role="img" aria-label={label} sx={{ width: 120, height: 120, display: 'block', mx: 'auto' }}>
      <circle cx="50" cy="50" r={r} fill="none" stroke="var(--pl-track)" strokeWidth="10" />
      {segments.filter((s) => s.value > 0).map((s, i) => {
        const len = total > 0 ? (s.value / total) * c : 0;
        const el = <circle key={i} cx="50" cy="50" r={r} fill="none" stroke={s.color} strokeWidth="10" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} transform="rotate(-90 50 50)" />;
        offset += len;
        return el;
      })}
      <text x="50" y="50" textAnchor="middle" fontSize="20" fontWeight="600" fill="currentColor" style={{ fontVariantNumeric: 'tabular-nums' }}>{center}</text>
      <text x="50" y="65" textAnchor="middle" fontSize="8.5" fill="currentColor" opacity="0.65">{sub}</text>
    </Box>
  );
}

function Legend({ color, label, value, to }: { color: string; label: string; value: string; to?: string }) {
  const { t } = useTranslation();
  return (
    <Stack direction="row" sx={{ alignItems: 'center', gap: 1, minHeight: 28 }}>
      <Box sx={{ width: 10, height: 10, borderRadius: 0.5, bgcolor: color, flexShrink: 0 }} />
      <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }}>{label}</Typography>
      <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{value}</Typography>
      {to && <Button size="small" component={RouterLink} to={to} sx={{ minWidth: 0, px: 1, displayPrint: 'none' }} aria-label={t('guests.seeListOf', { what: label })}>{t('guests.seeList')}</Button>}
    </Stack>
  );
}

export function InvitationRings({ eventId, s }: { eventId: string; s: GuestStats }) {
  const { t } = useTranslation();
  const list = (q = '') => `/e/${eventId}/cards${q}`;
  if (!s.cards) {
    return (
      <Stack sx={{ gap: 1, alignItems: 'flex-start' }}>
        <Typography variant="body2" color="text.secondary">{t('guests.noCards')}</Typography>
        <Button size="small" variant="outlined" component={RouterLink} to={list()} sx={{ displayPrint: 'none' }}>{t('guests.goCards')}</Button>
      </Stack>
    );
  }
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 13rem), 1fr))', gap: 3 }}>
      <Box>
        <Typography variant="overline" color="text.secondary">{t('guests.ringOpened')}</Typography>
        <Ring label={t('guests.ringOpenedAria', { pct: pct(s.opened, s.cards) })} total={s.cards} center={`${pct(s.opened, s.cards)}%`} sub={t('guests.openedShort')}
          segments={[{ value: s.opened, color: 'var(--pl-gold-line)' }]} />
        <Legend color="var(--pl-gold-line)" label={t('guests.openedYes')} value={`${s.opened}`} to={list('?opened=yes')} />
        <Legend color="var(--pl-pledged)" label={t('guests.openedNo')} value={`${s.cards - s.opened}`} to={list('?opened=no')} />
      </Box>
      <Box>
        <Typography variant="overline" color="text.secondary">{t('guests.ringRsvp')}</Typography>
        <Ring label={t('guests.ringRsvpAria', { yes: s.rsvp.yes, maybe: s.rsvp.maybe, no: s.rsvp.no, pending: s.rsvp.pending })} total={s.cards} center={`${s.cards}`} sub={t('guests.cardsShort')}
          segments={(['yes', 'maybe', 'no', 'pending'] as const).map((k) => ({ value: s.rsvp[k], color: RSVP_COLORS[k] }))} />
        {(['yes', 'maybe', 'no', 'pending'] as const).map((k) => (
          <Legend key={k} color={RSVP_COLORS[k]} label={t(`cards.rsvps.${k}`)} value={`${s.rsvp[k]} · ${pct(s.rsvp[k], s.cards)}%`} to={list(`?rsvp=${k}`)} />
        ))}
      </Box>
      <Box>
        <Typography variant="overline" color="text.secondary">{t('guests.ringArrived')}</Typography>
        <Ring label={t('guests.ringArrivedAria', { n: s.arrived, of: s.people })} total={s.people} center={`${pct(s.arrived, s.people)}%`} sub={t('guests.arrivedShort')}
          segments={[{ value: Math.min(s.arrived, s.people), color: 'var(--pl-good)' }]} />
        <Legend color="var(--pl-good)" label={t('guests.peopleIn')} value={`${s.arrived} / ${s.people}`} to={list('?arrived=yes')} />
        <Legend color="var(--pl-pledged)" label={t('guests.cardsNotIn')} value={`${s.cards - s.arrivedCards}`} to={list('?arrived=no')} />
      </Box>
    </Box>
  );
}

const ICONS = { opened: <DraftsOutlined fontSize="small" />, rsvp: <HowToRegOutlined fontSize="small" />, arrived: <LoginOutlined fontSize="small" /> };

/** "5 minutes ago", "3 hours ago", "2 days ago", else the date. */
function ago(iso: string, t: TFunction): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return t('guests.justNow');
  if (mins < 60) return t('guests.minutesAgo', { count: mins });
  if (mins < 60 * 24) return t('guests.hoursAgo', { count: Math.round(mins / 60) });
  if (mins < 60 * 24 * 7) return t('guests.daysAgo', { count: Math.round(mins / 1440) });
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export function GuestActivityList({ items }: { items: Activity[] }) {
  const { t } = useTranslation();
  if (!items.length) return <Typography variant="body2" color="text.secondary">{t('guests.noActivity')}</Typography>;
  return (
    <Stack component="ul" sx={{ listStyle: 'none', m: 0, p: 0, gap: 1.25 }}>
      {items.map((a) => (
        <Stack component="li" key={`${a.kind}${a.cardId}`} direction="row" sx={{ gap: 1.25, alignItems: 'center' }}>
          <Box sx={{ width: 32, height: 32, borderRadius: 2, display: 'grid', placeItems: 'center', flexShrink: 0,
            bgcolor: a.kind === 'arrived' ? 'var(--pl-good-bg)' : a.kind === 'rsvp' ? 'var(--pl-info-bg)' : 'var(--pl-gold-bg)',
            color: a.kind === 'arrived' ? 'var(--pl-good)' : a.kind === 'rsvp' ? 'var(--pl-info)' : 'var(--pl-gold)' }}>{ICONS[a.kind]}</Box>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>{a.name || '—'}</Typography>
            <Typography variant="caption" color="text.secondary">
              {a.kind === 'rsvp' ? t('guests.didRsvp', { answer: t(`cards.rsvps.${a.rsvp}`) }) : a.kind === 'arrived' ? t('guests.didArrive', { count: a.people ?? 1 }) : t('guests.didOpen')} · {ago(a.at, t)}
            </Typography>
          </Box>
        </Stack>
      ))}
    </Stack>
  );
}

export function EventStepsList({ eventId, steps }: { eventId: string; steps: Step[] }) {
  const { t } = useTranslation();
  return (
    <Stack component="ol" sx={{ listStyle: 'none', m: 0, p: 0, gap: 1 }}>
      {steps.map((s, i) => (
        <Stack component="li" key={s.id} direction="row" sx={{ gap: 1.25, alignItems: 'center', minHeight: 40 }}>
          {s.done ? <CheckCircle sx={{ color: 'var(--pl-good)' }} aria-label={t('guests.stepDone')} /> : <RadioButtonUnchecked sx={{ color: 'var(--pl-muted)' }} aria-label={t('guests.stepTodo')} />}
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>{i + 1}. {t(`guests.steps.${s.id}.t`)}</Typography>
            <Typography variant="caption" color="text.secondary">{t(`guests.steps.${s.id}.d`, { n: s.n, of: s.of })}</Typography>
          </Box>
          {!s.done && <Button size="small" variant="outlined" component={RouterLink} to={`/e/${eventId}/${s.link}`} sx={{ flexShrink: 0, displayPrint: 'none' }}>{t(`guests.steps.${s.id}.go`)}</Button>}
        </Stack>
      ))}
    </Stack>
  );
}
