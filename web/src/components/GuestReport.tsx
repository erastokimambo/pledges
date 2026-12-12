// Report pieces for guests: the names behind the rings (came, opened, confirmed, maybe, won't attend,
// no answer, not opened) and the wishes guests left on their cards, which the owner and managers can hide or delete.
// Content only; the report puts each in its card. On paper every list prints, not just the one picked.

import { useMemo, useState } from 'react';
import { Box, Button, Chip, Link, Stack, Typography } from '@mui/material';
import VisibilityOffOutlined from '@mui/icons-material/VisibilityOffOutlined';
import VisibilityOutlined from '@mui/icons-material/VisibilityOutlined';
import DeleteOutline from '@mui/icons-material/DeleteOutlined';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { GUEST_LISTS, GUEST_LIST_FILTER, guestLists, type GuestListId } from '../domain/guests';
import { formatDate } from '../domain/dates';
import type { CardDoc, ContactDoc, WishDoc } from '../domain/types';
import { store } from '../data';
import { useFeedback } from './feedback';

const SHOW = 30;
const when = (iso?: string) => (iso ? formatDate(iso.slice(0, 10)) : '');

export function GuestLists({ eventId, cards, contactById }: { eventId: string; cards: CardDoc[]; contactById: Map<string, ContactDoc> }) {
  const { t } = useTranslation();
  const lists = useMemo(() => guestLists(cards, contactById), [cards, contactById]);
  const [pick, setPick] = useState<GuestListId>('attended');
  if (!cards.length) return <Typography variant="body2" color="text.secondary">{t('guests.noCards')}</Typography>;
  const shown = lists[pick];
  return (
    <>
      <Stack direction="row" role="tablist" aria-label={t('guestLists.title')} sx={{ gap: 0.75, flexWrap: 'wrap', mb: 1.5, displayPrint: 'none' }}>
        {GUEST_LISTS.map((k) => (
          <Chip key={k} role="tab" aria-selected={pick === k} clickable onClick={() => setPick(k)}
            color={pick === k ? 'primary' : 'default'} variant={pick === k ? 'filled' : 'outlined'}
            label={`${t(`guestLists.${k}`)} · ${lists[k].length}`} sx={{ minHeight: 36 }} />
        ))}
      </Stack>
      <Box role="tabpanel" sx={{ displayPrint: 'none' }}>
        {shown.length === 0 ? <Typography variant="body2" color="text.secondary">{t('guestLists.empty')}</Typography> : (
          <Box component="ol" sx={{ m: 0, p: 0, listStyle: 'none', columns: { sm: 2, lg: 3 }, columnGap: 3 }}>
            {shown.slice(0, SHOW).map((g) => (
              <Box component="li" key={g.cardId} sx={{ breakInside: 'avoid', display: 'flex', gap: 1, py: 0.5, borderBottom: '1px solid', borderColor: 'divider', fontSize: 14 }}>
                <Box sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.name}</Box>
                <Box sx={{ color: 'text.secondary', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{g.people}{g.at ? ` · ${when(g.at)}` : ''}</Box>
              </Box>
            ))}
          </Box>
        )}
        <Stack direction="row" sx={{ mt: 1, gap: 2, alignItems: 'center' }}>
          {shown.length > SHOW && <Typography variant="caption" color="text.secondary">{t('guestLists.more', { count: shown.length - SHOW })}</Typography>}
          {shown.length > 0 && <Link component={RouterLink} to={`/e/${eventId}/cards?${GUEST_LIST_FILTER[pick]}`} variant="body2">{t('guests.seeList')}</Link>}
        </Stack>
      </Box>
      {/* Paper: every list, names in a row. */}
      <Box sx={{ display: 'none', displayPrint: 'block' }}>
        {GUEST_LISTS.map((k) => (
          <Typography key={k} variant="body2" sx={{ mb: 0.75 }}>
            <b>{t(`guestLists.${k}`)} ({lists[k].length}):</b> {lists[k].map((g) => g.name).join(', ') || '—'}
          </Typography>
        ))}
      </Box>
    </>
  );
}

export function WishesList({ wishes, canModerate }: { wishes: WishDoc[]; canModerate: boolean }) {
  const { t } = useTranslation();
  const fb = useFeedback();
  const [showHidden, setShowHidden] = useState(false);
  const hidden = wishes.filter((w) => w.hidden).length;
  const list = wishes.filter((w) => showHidden || !w.hidden).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (!wishes.length) return <Typography variant="body2" color="text.secondary">{t('wishes.none')}</Typography>;
  return (
    <Stack spacing={1.25}>
      {list.map((w) => (
        <Box key={w.id} sx={{ borderLeft: 3, borderColor: w.hidden ? 'divider' : 'var(--pl-gold, #D4AF37)', pl: 1.5, opacity: w.hidden ? 0.6 : 1, breakInside: 'avoid', ...(w.hidden ? { displayPrint: 'none' } : {}) }}>
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', textWrap: 'pretty' }}>{w.body}</Typography>
          <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap', mt: 0.25 }}>
            <Typography variant="caption" color="text.secondary">{w.guestName || t('wishes.guest')} · {when(w.createdAt)}</Typography>
            {w.hidden && <Chip size="small" label={t('wishes.hidden')} />}
            {canModerate && (
              <Box sx={{ ml: 'auto', displayPrint: 'none' }}>
                <Button size="small" startIcon={w.hidden ? <VisibilityOutlined fontSize="small" /> : <VisibilityOffOutlined fontSize="small" />}
                  onClick={async () => { try { await store.update('wishes', w.id, { hidden: !w.hidden }); } catch (e) { fb.fail(e, t(w.hidden ? 'wishes.show' : 'wishes.hide')); } }}>
                  {t(w.hidden ? 'wishes.show' : 'wishes.hide')}
                </Button>
                <Button size="small" color="error" startIcon={<DeleteOutline fontSize="small" />} onClick={async () => {
                  if (!(await fb.confirm({ title: t('wishes.deleteTitle', { name: w.guestName || t('wishes.guest') }), body: w.body.slice(0, 160), confirmLabel: t('common.delete'), destructive: true }))) return;
                  try { await store.remove('wishes', w.id); } catch (e) { fb.fail(e, t('common.delete')); }
                }}>{t('common.delete')}</Button>
              </Box>
            )}
          </Stack>
        </Box>
      ))}
      {canModerate && hidden > 0 && (
        <Box sx={{ displayPrint: 'none' }}>
          <Button size="small" onClick={() => setShowHidden(!showHidden)}>{showHidden ? t('wishes.hide') : t('wishes.showHidden', { count: hidden })}</Button>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>{t('wishes.hiddenHelp')}</Typography>
        </Box>
      )}
    </Stack>
  );
}
