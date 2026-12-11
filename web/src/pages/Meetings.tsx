import { useMemo, useState } from 'react';
import {
  Alert, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton,
  List, ListItemButton, ListItemText, MenuItem, Paper, Stack, TextField, Typography, useMediaQuery, useTheme,
} from '@mui/material';
import DeleteOutline from '@mui/icons-material/DeleteOutlineOutlined';
import { useTranslation } from 'react-i18next';
import { useEventData, audit } from '../data/event';
import { useCollection } from '../data/hooks';
import { store } from '../data';
import { newId } from '../data/repo';
import { useAuth } from '../auth/AuthContext';
import { PageHeader } from '../components/ui';
import { meetingIcs, meetingShareText, openActions, splitMeetings } from '../domain/meetings';
import type { MeetingAction, MeetingDoc, MeetingStatus } from '../domain/types';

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
  const [note, setNote] = useState('');
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down('sm'));

  const locale = i18n.language === 'sw' ? 'sw-TZ' : 'en-GB';
  const when = (iso: string) => new Date(iso).toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const memberName = useMemo(() => new Map(members.map((m) => [m.id, m.name || m.email])), [members]);

  const { upcoming, past } = useMemo(() => splitMeetings(meetings), [meetings]);
  const todo = useMemo(() => openActions(meetings), [meetings]);

  function startNew() {
    setIsNew(true);
    setEdit({
      id: newId(), eventId, title: t('meetings.defaultTitle'), startsAt: nextEvening(), place: '', agenda: '', minutes: '',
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
    setNote(t('meetings.saved'));
  }

  async function remove() {
    if (!edit) return;
    await store.remove('meetings', edit.id);
    await audit(eventId, user!.uid, 'delete_meeting', edit.title);
    setEdit(null);
  }

  async function toggleAction(m: MeetingDoc, actionId: string) {
    await store.update('meetings', m.id, { actions: m.actions.map((a) => (a.id === actionId ? { ...a, done: !a.done } : a)) });
  }

  function share(m: MeetingDoc) {
    const text = meetingShareText(m, event?.name ?? '', when(m.startsAt), { when: t('meetings.when'), where: t('meetings.where'), agenda: t('meetings.agenda') });
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
  }

  const setAction = (id: string, patch: Partial<MeetingAction>) =>
    setEdit((e) => e && { ...e, actions: e.actions.map((a) => (a.id === id ? { ...a, ...patch } : a)) });

  const row = (m: MeetingDoc) => (
    <ListItemButton key={m.id} onClick={() => { setIsNew(false); setEdit(structuredClone(m)); }} divider>
      <ListItemText
        primary={m.title}
        secondary={[when(m.startsAt), m.place].filter(Boolean).join(' · ')}
        slotProps={{ primary: { sx: { fontWeight: 600, textDecoration: m.status === 'cancelled' ? 'line-through' : undefined } } }}
      />
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', ml: 1, flexShrink: 0 }}>
        {m.status === 'held' && m.attendeeIds.length > 0 && <Typography variant="caption" color="text.secondary">{t('meetings.present', { n: m.attendeeIds.length })}</Typography>}
        <Chip size="small" label={t(`meetings.status.${m.status}`)} color={m.status === 'held' ? 'success' : m.status === 'cancelled' ? 'default' : 'primary'} variant="outlined" />
      </Stack>
    </ListItemButton>
  );

  return (
    <>
      <PageHeader title={t('meetings.title')} subtitle={t('meetings.subtitle')} actions={<Button variant="contained" onClick={startNew}>{t('meetings.add')}</Button>} />
      {note && <Alert severity="success" onClose={() => setNote('')} sx={{ mb: 2 }}>{note}</Alert>}

      <Stack direction={{ xs: 'column', md: 'row' }} spacing={3} sx={{ alignItems: 'flex-start' }}>
        <Box sx={{ flex: 2, width: '100%' }}>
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
                      {[a.ownerId ? memberName.get(a.ownerId) : null, a.due ? `${t('meetings.due')} ${new Date(a.due).toLocaleDateString(locale, { day: 'numeric', month: 'short' })}` : null, a.meeting.title].filter(Boolean).join(' · ')}
                    </Typography>
                  </Box>
                } />
            )) : <Typography variant="body2" color="text.secondary">{t('meetings.noActions')}</Typography>}
          </Paper>
        </Box>
      </Stack>

      <Dialog open={!!edit} onClose={() => setEdit(null)} fullWidth maxWidth="sm" fullScreen={phone}>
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
                          <TextField size="small" type="date" label={t('meetings.due')} value={a.due ?? ''} sx={{ width: 150 }}
                            onChange={(e) => setAction(a.id, { due: e.target.value || undefined })} slotProps={{ inputLabel: { shrink: true } }} />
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
              {!isNew && <Button color="error" onClick={remove} sx={{ mr: 'auto' }}>{t('meetings.delete')}</Button>}
              {!isNew && <Button onClick={() => share(edit)}>{t('meetings.share')}</Button>}
              {!isNew && <Button onClick={() => download(`${edit.title.replace(/[^\w-]+/g, '-')}.ics`, meetingIcs(edit, event?.name ?? ''), 'text/calendar;charset=utf-8')}>{t('meetings.calendar')}</Button>}
              <Button onClick={() => setEdit(null)}>{t('common.cancel')}</Button>
              <Button variant="contained" disabled={!edit.title.trim()} onClick={save}>{t('common.save')}</Button>
            </DialogActions>
          </>
        )}
      </Dialog>
    </>
  );
}
