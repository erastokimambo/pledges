import { useMemo, useState } from 'react';
import {
  Box, Button, ButtonBase, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton,
  List, ListItemButton, ListItemText, MenuItem, Paper, Stack, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography, useMediaQuery, useTheme,
} from '@mui/material';
import DeleteOutline from '@mui/icons-material/DeleteOutlineOutlined';
import ChevronLeft from '@mui/icons-material/ChevronLeft';
import ChevronRight from '@mui/icons-material/ChevronRight';
import VideocamOutlined from '@mui/icons-material/VideocamOutlined';
import SettingsOutlined from '@mui/icons-material/SettingsOutlined';
import CalendarMonthOutlined from '@mui/icons-material/CalendarMonthOutlined';
import ViewListOutlined from '@mui/icons-material/ViewListOutlined';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useEventData, audit } from '../data/event';
import { useCollection } from '../data/hooks';
import { store } from '../data';
import { newId } from '../data/repo';
import { useAuth } from '../auth/AuthContext';
import { PageHeader } from '../components/ui';
import { formatDate } from '../domain/dates';
import { localDay, meetingIcs, meetingShareText, monthGrid, openActions, splitMeetings, videoKind } from '../domain/meetings';
import type { MeetingAction, MeetingDoc, MeetingStatus, VideoProvider, VideoSettings } from '../domain/types';
import { ActionButton, NewButton, useDirty, useNewParam } from '../components/actions';
import { DateField } from '../components/fields';
import { useFeedback } from '../components/feedback';

const STATUSES: MeetingStatus[] = ['scheduled', 'held', 'cancelled'];

/** ISO time <-> the value of an <input type="datetime-local"> in the phone's own time zone. */
const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const fromLocalInput = (v: string) => new Date(v).toISOString();

function nextEvening(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(18, 0, 0, 0);
  return d.toISOString();
}

/** Colour per meeting status (and for the event day and to-dos), shared by the calendar, its legend and the list. */
const COLORS = {
  scheduled: { bg: 'var(--pl-info-bg)', fg: 'var(--pl-info)' },
  held: { bg: 'var(--pl-good-bg)', fg: 'var(--pl-good)' },
  cancelled: { bg: 'var(--pl-muted-bg)', fg: 'var(--pl-muted)' },
  todo: { bg: 'var(--pl-warn-bg)', fg: 'var(--pl-warn)' },
  event: { bg: 'var(--pl-gold-bg)', fg: 'var(--pl-gold)' },
} as const;

const isLink = (v: string) => videoKind(v) !== null;

/** Month calendar, Monday first. Meetings are coloured by status; the event day and to-dos due show too.
 * Tap a meeting to open it, tap an empty part of a day to plan a meeting that day. */
function MonthCalendar({ meetings, eventDate, todos, onOpen, onNew, locale }: {
  meetings: MeetingDoc[]; eventDate?: string; todos: { id: string; text: string; due?: string; meeting: MeetingDoc }[];
  onOpen(m: MeetingDoc): void; onNew(day: string): void; locale: string;
}) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const today = localDay(new Date());
  const ym = params.get('month') ?? today.slice(0, 7);
  const month = new Date(`${ym}-01T12:00:00`);
  const go = (n: number) => {
    const d = new Date(month); d.setMonth(d.getMonth() + n);
    setParams((p) => { const x = new URLSearchParams(p); x.set('month', localDay(d).slice(0, 7)); return x; }, { replace: true });
  };
  const weeks = monthGrid(month);
  const byDay = new Map<string, MeetingDoc[]>();
  for (const m of [...meetings].sort((a, b) => a.startsAt.localeCompare(b.startsAt))) {
    const k = localDay(m.startsAt); byDay.set(k, [...(byDay.get(k) ?? []), m]);
  }
  const dueByDay = new Map<string, number>();
  for (const a of todos) if (a.due) dueByDay.set(a.due, (dueByDay.get(a.due) ?? 0) + 1);
  const time = (iso: string) => new Date(iso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const dayNames = weeks[0].map((d) => new Date(`${d}T12:00:00`).toLocaleDateString(locale, { weekday: 'short' }));
  const pill = (c: { bg: string; fg: string }) => ({ bgcolor: c.bg, color: c.fg, borderRadius: 0.75, px: 0.75, py: 0.25, fontSize: 12, lineHeight: 1.35, textAlign: 'left' as const, width: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' as const, display: 'block' });

  return (
    <Paper sx={{ mb: 3 }}>
      <Stack direction="row" sx={{ alignItems: 'center', px: 1, py: 0.75, borderBottom: '1px solid', borderColor: 'divider', gap: 0.5 }}>
        <IconButton aria-label={t('meetings.prevMonth')} onClick={() => go(-1)}><ChevronLeft /></IconButton>
        <Typography sx={{ fontWeight: 600, minWidth: 150, textAlign: 'center' }}>{month.toLocaleDateString(locale, { month: 'long', year: 'numeric' })}</Typography>
        <IconButton aria-label={t('meetings.nextMonth')} onClick={() => go(1)}><ChevronRight /></IconButton>
        <Button size="small" sx={{ ml: 1 }} onClick={() => setParams((p) => { const x = new URLSearchParams(p); x.delete('month'); return x; }, { replace: true })}>{t('meetings.today')}</Button>
        <Stack direction="row" sx={{ ml: 'auto', gap: 1.5, flexWrap: 'wrap', justifyContent: 'flex-end', display: { xs: 'none', sm: 'flex' } }}>
          {(['scheduled', 'held', 'cancelled'] as const).map((k) => (
            <Stack key={k} direction="row" sx={{ alignItems: 'center', gap: 0.5, fontSize: 12, color: 'text.secondary' }}>
              <Box sx={{ width: 10, height: 10, borderRadius: 0.5, bgcolor: COLORS[k].fg }} />{t(`meetings.status.${k}`)}
            </Stack>
          ))}
          <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5, fontSize: 12, color: 'text.secondary' }}><Box sx={{ width: 10, height: 10, borderRadius: 0.5, bgcolor: COLORS.todo.fg }} />{t('meetings.todo')}</Stack>
          <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5, fontSize: 12, color: 'text.secondary' }}><Box sx={{ width: 10, height: 10, borderRadius: 0.5, bgcolor: 'var(--pl-gold-line)' }} />{t('meetings.eventDay')}</Stack>
        </Stack>
      </Stack>
      <Box role="grid" sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))' }}>
        {dayNames.map((n) => <Box key={n} role="columnheader" sx={{ px: 1, py: 0.5, fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'text.secondary', borderBottom: '1px solid', borderColor: 'divider' }}>{n}</Box>)}
        {weeks.flat().map((d) => {
          const inMonth = d.slice(0, 7) === ym;
          const list = byDay.get(d) ?? [];
          const due = dueByDay.get(d) ?? 0;
          const isEvent = d === eventDate;
          return (
            <Box key={d} role="gridcell" onClick={() => onNew(d)} title={t('meetings.newOn', { date: formatDate(d) })}
              sx={{ minHeight: { xs: 64, sm: 96 }, p: 0.5, borderRight: '1px solid', borderBottom: '1px solid', borderColor: 'divider', cursor: 'pointer', bgcolor: inMonth ? undefined : 'var(--pl-dim)', '&:hover': { bgcolor: 'action.hover' }, display: 'flex', flexDirection: 'column', gap: 0.25, minWidth: 0 }}>
              <Typography component="span" sx={{ fontSize: 12, fontWeight: d === today ? 700 : 400, color: inMonth ? 'text.primary' : 'text.disabled', alignSelf: 'flex-start',
                ...(d === today ? { bgcolor: 'primary.main', color: 'primary.contrastText', borderRadius: 999, px: 0.75 } : { px: 0.5 }) }}>{Number(d.slice(8))}</Typography>
              {isEvent && <Box sx={{ ...pill(COLORS.event), borderLeft: '3px solid var(--pl-gold-line)' }}>★ {t('meetings.eventDay')}</Box>}
              {list.slice(0, 3).map((m) => (
                <Tooltip key={m.id} title={`${time(m.startsAt)} ${m.title}${m.place ? ` · ${m.place}` : ''}`}>
                  <ButtonBase onClick={(e) => { e.stopPropagation(); onOpen(m); }} sx={{ ...pill(COLORS[m.status]), textDecoration: m.status === 'cancelled' ? 'line-through' : undefined }}>
                    {m.videoUrl ? '● ' : ''}<Box component="span" sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{time(m.startsAt)}</Box> {m.title}
                  </ButtonBase>
                </Tooltip>
              ))}
              {list.length > 3 && <Typography sx={{ fontSize: 11, color: 'text.secondary', px: 0.5 }}>{t('meetings.more', { n: list.length - 3 })}</Typography>}
              {due > 0 && <Box sx={pill(COLORS.todo)}>{t('meetings.todo')} · {due}</Box>}
            </Box>
          );
        })}
      </Box>
    </Paper>
  );
}

function download(name: string, text: string, mime: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Committee meetings (vikao): schedule, minutes, attendance and action items. */
export default function Meetings() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const { eventId, event } = useEventData();
  const { rows: meetings } = useCollection('meetings', eventId);
  const { rows: members } = useCollection('members', eventId);
  const [edit, setEdit] = useState<MeetingDoc | null>(null);
  const [isNew, setIsNew] = useState(false);
  const fb = useFeedback();
  const dirty = useDirty(edit, !!edit);
  const [asking, setAsking] = useState(false);
  const closeEdit = () => { setEdit(null); setAsking(false); };
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down('sm'));
  const [params, setParams] = useSearchParams();
  const view = params.get('view') ?? (phone ? 'list' : 'calendar');
  const setView = (v: string) => setParams((p) => { const x = new URLSearchParams(p); x.set('view', v); return x; }, { replace: true });
  // ?open=<id> (from the app search) opens that meeting once it has loaded.
  const openId = params.get('open');
  if (openId && !edit) {
    const m = meetings.find((x) => x.id === openId);
    if (m) { setEdit(m); setIsNew(false); setParams((p) => { const x = new URLSearchParams(p); x.delete('open'); return x; }, { replace: true }); }
  }
  const video: VideoSettings = event?.videoSettings ?? {};
  const providerLink = (p?: VideoProvider) => (p === 'zoom' ? video.zoomLink : p === 'meet' ? video.meetLink : undefined) ?? '';

  const locale = i18n.language === 'sw' ? 'sw-TZ' : 'en-GB';
  const when = (iso: string) => new Date(iso).toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const memberName = useMemo(() => new Map(members.map((m) => [m.id, m.name || m.email])), [members]);

  const { upcoming, past } = useMemo(() => splitMeetings(meetings), [meetings]);
  const todo = useMemo(() => openActions(meetings), [meetings]);
  useNewParam(() => startNew());
  const openMeeting = (m: MeetingDoc) => { setIsNew(false); setEdit(structuredClone(m)); };

  function startNew(day?: string) {
    setIsNew(true);
    let startsAt = nextEvening();
    if (day) { const d = new Date(`${day}T18:00:00`); startsAt = d.toISOString(); }
    setEdit({
      id: newId(), eventId, title: t('meetings.defaultTitle'), startsAt, place: '', videoUrl: providerLink(video.provider), agenda: '', minutes: '',
      status: 'scheduled', attendeeIds: [], actions: [], createdBy: user?.uid, createdAt: new Date().toISOString(),
    });
  }

  async function save() {
    if (!edit) return;
    const clean = { ...edit, actions: edit.actions.filter((a) => a.text.trim()) };
    if (isNew) {
      await store.create('meetings', clean);
      await audit(eventId, user!.uid, 'add_meeting', clean.title);
    } else {
      const { id, eventId: _e, createdAt: _c, ...patch } = clean;
      await store.update('meetings', id, patch);
      await audit(eventId, user!.uid, 'edit_meeting', clean.title);
    }
    setEdit(null);
    fb.toast({ kind: 'success', text: t('meetings.saved') });
  }

  async function remove() {
    if (!edit) return;
    if (!await fb.confirm({ title: t('ui.deleteMeeting', { name: edit.title }), confirmLabel: t('meetings.delete'), destructive: true })) return;
    await store.remove('meetings', edit.id);
    await audit(eventId, user!.uid, 'delete_meeting', edit.title);
    setEdit(null);
    fb.toast({ kind: 'success', text: t('ui.deleted') });
  }

  async function toggleAction(m: MeetingDoc, actionId: string) {
    await store.update('meetings', m.id, { actions: m.actions.map((a) => (a.id === actionId ? { ...a, done: !a.done } : a)) });
  }

  function share(m: MeetingDoc) {
    const text = meetingShareText(m, event?.name ?? '', when(m.startsAt), { when: t('meetings.when'), where: t('meetings.where'), agenda: t('meetings.agenda'), join: t('meetings.join') });
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
  }

  const setAction = (id: string, patch: Partial<MeetingAction>) =>
    setEdit((e) => e && { ...e, actions: e.actions.map((a) => (a.id === id ? { ...a, ...patch } : a)) });

  const row = (m: MeetingDoc) => (
    <ListItemButton key={m.id} onClick={() => openMeeting(m)} divider sx={{ borderLeft: `4px solid ${COLORS[m.status].fg}` }}>
      <ListItemText
        primary={m.title}
        secondary={[when(m.startsAt), m.place].filter(Boolean).join(' · ')}
        slotProps={{ primary: { sx: { fontWeight: 600, textDecoration: m.status === 'cancelled' ? 'line-through' : undefined } } }}
      />
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', ml: 1, flexShrink: 0 }}>
        {m.videoUrl && m.status === 'scheduled' && (
          <Button size="small" variant="outlined" startIcon={<VideocamOutlined />} href={m.videoUrl} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
            {t('meetings.join')}
          </Button>
        )}
        {m.status === 'held' && m.attendeeIds.length > 0 && <Typography variant="caption" color="text.secondary">{t('meetings.present', { n: m.attendeeIds.length })}</Typography>}
        <Chip size="small" label={t(`meetings.status.${m.status}`)} color={m.status === 'held' ? 'success' : m.status === 'cancelled' ? 'default' : 'primary'} variant="outlined" />
      </Stack>
    </ListItemButton>
  );

  return (
    <>
      <PageHeader title={t('meetings.title')} subtitle={t('meetings.subtitle')} actions={<>
        <ToggleButtonGroup size="small" exclusive value={view} onChange={(_, v) => v && setView(v)}>
          <ToggleButton value="calendar" aria-label={t('meetings.month')} sx={{ gap: 0.5, px: 1.25 }}><CalendarMonthOutlined fontSize="small" />{!phone && t('meetings.month')}</ToggleButton>
          <ToggleButton value="list" aria-label={t('meetings.list')} sx={{ gap: 0.5, px: 1.25 }}><ViewListOutlined fontSize="small" />{!phone && t('meetings.list')}</ToggleButton>
        </ToggleButtonGroup>
        <Tooltip title={t('meetings.settings')}><IconButton aria-label={t('meetings.settings')} component={RouterLink} to={`/e/${eventId}/settings/video`}><SettingsOutlined /></IconButton></Tooltip>
        <NewButton what="meeting" onClick={() => startNew()} />
      </>} />

      <Stack direction={{ xs: 'column', md: 'row' }} spacing={3} sx={{ alignItems: 'flex-start' }}>
        <Box sx={{ flex: 2, width: '100%', minWidth: 0 }}>
          {view === 'calendar' && <MonthCalendar meetings={meetings} eventDate={event?.date} todos={todo} onOpen={openMeeting} onNew={(d) => startNew(d)} locale={locale} />}
          {view !== 'calendar' && <>
          <Typography variant="subtitle2" sx={{ mb: 1 }}>{t('meetings.upcoming')}</Typography>
          <Paper sx={{ mb: 3 }}>
            {upcoming.length ? <List disablePadding>{upcoming.map(row)}</List>
              : <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>{t('meetings.none')}</Typography>}
          </Paper>
          {past.length > 0 && (
            <>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>{t('meetings.past')}</Typography>
              <Paper><List disablePadding>{past.map(row)}</List></Paper>
            </>
          )}
          </>}
        </Box>
        <Box sx={{ flex: 1, width: '100%' }}>
          <Typography variant="subtitle2" sx={{ mb: 1 }}>{t('meetings.openActions')}</Typography>
          <Paper sx={{ p: todo.length ? 1 : 2 }}>
            {todo.length ? todo.map((a) => (
              <FormControlLabel key={`${a.meeting.id}-${a.id}`} sx={{ display: 'flex', alignItems: 'flex-start', mx: 0, my: 0.5 }}
                control={<Checkbox size="small" checked={false} onChange={() => toggleAction(a.meeting, a.id)} sx={{ pt: 0.25 }} />}
                label={
                  <Box>
                    <Typography variant="body2">{a.text}</Typography>
                    <Typography variant="caption" color="text.secondary">
                      {[a.ownerId ? memberName.get(a.ownerId) : null, a.due ? `${t('meetings.due')} ${formatDate(a.due)}` : null, a.meeting.title].filter(Boolean).join(' · ')}
                    </Typography>
                  </Box>
                } />
            )) : <Typography variant="body2" color="text.secondary">{t('meetings.noActions')}</Typography>}
          </Paper>
        </Box>
      </Stack>

      {/* A tap on the backdrop doesn't lose typing; Esc or Cancel with changes asks first. */}
      <Dialog open={!!edit} onClose={(_, why) => (!dirty ? closeEdit() : why !== 'backdropClick' && setAsking(true))} fullWidth maxWidth="sm" fullScreen={phone}>
        {edit && (
          <>
            <DialogTitle>{isNew ? t('meetings.add') : edit.title}</DialogTitle>
            <DialogContent>
              <Stack spacing={2} sx={{ mt: 1 }}>
                <TextField label={t('meetings.fTitle')} placeholder={t('meetings.fTitleHint')} value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                  <TextField label={t('meetings.fWhen')} type="datetime-local" value={toLocalInput(edit.startsAt)} sx={{ flex: 1 }}
                    onChange={(e) => e.target.value && setEdit({ ...edit, startsAt: fromLocalInput(e.target.value) })} slotProps={{ inputLabel: { shrink: true } }} />
                  {!isNew && (
                    <TextField select label={t('meetings.fStatus')} value={edit.status} sx={{ minWidth: 160 }} onChange={(e) => setEdit({ ...edit, status: e.target.value as MeetingStatus })}>
                      {STATUSES.map((s) => <MenuItem key={s} value={s}>{t(`meetings.status.${s}`)}</MenuItem>)}
                    </TextField>
                  )}
                </Stack>
                <TextField label={t('meetings.fPlace')} value={edit.place} onChange={(e) => setEdit({ ...edit, place: e.target.value })} />
                <Box>
                  <TextField label={t('meetings.fVideo')} value={edit.videoUrl ?? ''} placeholder="https://meet.google.com/…" type="url"
                    onChange={(e) => setEdit({ ...edit, videoUrl: e.target.value.trim() })}
                    error={!!edit.videoUrl && !isLink(edit.videoUrl)}
                    helperText={edit.videoUrl && !isLink(edit.videoUrl) ? t('meetings.badLink') : t('meetings.fVideoHint')}
                    slotProps={{ input: { startAdornment: <VideocamOutlined fontSize="small" sx={{ mr: 1, color: 'text.secondary' }} /> } }} />
                  <Stack direction="row" sx={{ gap: 1, mt: 1, flexWrap: 'wrap' }}>
                    {video.meetLink && edit.videoUrl !== video.meetLink && <Button size="small" variant="outlined" onClick={() => setEdit({ ...edit, videoUrl: video.meetLink })}>{t('meetings.useMine', { what: 'Google Meet' })}</Button>}
                    {video.zoomLink && edit.videoUrl !== video.zoomLink && <Button size="small" variant="outlined" onClick={() => setEdit({ ...edit, videoUrl: video.zoomLink })}>{t('meetings.useMine', { what: 'Zoom' })}</Button>}
                    <Button size="small" href="https://meet.google.com/new" target="_blank" rel="noopener noreferrer">{t('meetings.newMeet')} ↗</Button>
                    <Button size="small" href="https://zoom.us/meeting/schedule" target="_blank" rel="noopener noreferrer">{t('meetings.newZoom')} ↗</Button>
                    {edit.videoUrl && isLink(edit.videoUrl) && (
                      <Button size="small" variant="contained" startIcon={<VideocamOutlined />} href={edit.videoUrl} target="_blank" rel="noopener noreferrer" sx={{ ml: 'auto' }}>
                        {t('meetings.joinOn', { what: t(`meetings.providers.${videoKind(edit.videoUrl)}`) })}
                      </Button>
                    )}
                  </Stack>
                </Box>
                <TextField label={t('meetings.fAgenda')} multiline minRows={3} value={edit.agenda} onChange={(e) => setEdit({ ...edit, agenda: e.target.value })} />

                {!isNew && (
                  <>
                    <TextField label={t('meetings.fMinutes')} helperText={t('meetings.fMinutesHint')} multiline minRows={5} value={edit.minutes}
                      onChange={(e) => setEdit({ ...edit, minutes: e.target.value })} />
                    {members.length > 0 && (
                      <Box>
                        <Typography variant="subtitle2">{t('meetings.attendance')}</Typography>
                        <Stack direction="row" sx={{ flexWrap: 'wrap' }}>
                          {members.map((m) => (
                            <FormControlLabel key={m.id} label={m.name || m.email} control={
                              <Checkbox size="small" checked={edit.attendeeIds.includes(m.id)} onChange={(e) => setEdit({
                                ...edit, attendeeIds: e.target.checked ? [...edit.attendeeIds, m.id] : edit.attendeeIds.filter((x) => x !== m.id),
                              })} />
                            } />
                          ))}
                        </Stack>
                      </Box>
                    )}
                  </>
                )}

                <Box>
                  <Typography variant="subtitle2" sx={{ mb: 1 }}>{t('meetings.actions')}</Typography>
                  <Stack spacing={1.5}>
                    {edit.actions.map((a) => (
                      <Stack key={a.id} direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'center' } }}>
                        <Stack direction="row" sx={{ alignItems: 'center', flex: 2 }}>
                          <Checkbox size="small" checked={a.done} onChange={(e) => setAction(a.id, { done: e.target.checked })} />
                          <TextField size="small" fullWidth label={t('meetings.actionText')} value={a.text} onChange={(e) => setAction(a.id, { text: e.target.value })} />
                        </Stack>
                        <Stack direction="row" spacing={1} sx={{ flex: 2, pl: { xs: 5, sm: 0 } }}>
                          <TextField size="small" select label={t('meetings.owner')} value={a.ownerId ?? ''} sx={{ flex: 1 }} onChange={(e) => setAction(a.id, { ownerId: e.target.value || undefined })}>
                            <MenuItem value="">{t('meetings.nobody')}</MenuItem>
                            {members.map((m) => <MenuItem key={m.id} value={m.id}>{m.name || m.email}</MenuItem>)}
                          </TextField>
                          <DateField size="small" label={t('meetings.due')} value={a.due} sx={{ width: 190 }} onChange={(v) => setAction(a.id, { due: v })} />
                          <IconButton size="small" aria-label={t('common.delete')} onClick={() => setEdit({ ...edit, actions: edit.actions.filter((x) => x.id !== a.id) })}><DeleteOutline fontSize="small" /></IconButton>
                        </Stack>
                      </Stack>
                    ))}
                    <Button sx={{ alignSelf: 'flex-start' }} onClick={() => setEdit({ ...edit, actions: [...edit.actions, { id: newId(), text: '', done: false }] })}>
                      {t('meetings.addAction')}
                    </Button>
                  </Stack>
                </Box>
              </Stack>
            </DialogContent>
            <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
              {asking ? (
                <Stack direction="row" role="alert" sx={{ alignItems: 'center', gap: 1, width: '100%', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                  <Typography variant="body2" sx={{ mr: 'auto', fontWeight: 600 }}>{t('ui.discardAsk')}</Typography>
                  <Button autoFocus onClick={() => setAsking(false)}>{t('ui.keepEditing')}</Button>
                  <Button color="error" variant="contained" onClick={closeEdit}>{t('ui.discard')}</Button>
                </Stack>
              ) : <>
              {!isNew && <Button color="error" onClick={remove} sx={{ mr: 'auto' }}>{t('meetings.delete')}</Button>}
              {!isNew && <Button onClick={() => share(edit)}>{t('meetings.share')}</Button>}
              {!isNew && <Button onClick={() => download(`${edit.title.replace(/[^\w-]+/g, '-')}.ics`, meetingIcs(edit, event?.name ?? ''), 'text/calendar;charset=utf-8')}>{t('meetings.calendar')}</Button>}
              <Button onClick={() => (dirty ? setAsking(true) : closeEdit())}>{t('common.cancel')}</Button>
              <ActionButton kind="save" variant="contained" disabled={!edit.title.trim() || (!!edit.videoUrl && !isLink(edit.videoUrl))} run={save}>{t('common.save')}</ActionButton>
              </>}
            </DialogActions>
          </>
        )}
      </Dialog>
    </>
  );
}
