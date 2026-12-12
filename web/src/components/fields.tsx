// Shared input fields that behave the same everywhere: money with commas, phone numbers, passwords and dates.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  Autocomplete, Box, Button, ButtonBase, Chip, Drawer, IconButton, InputAdornment, Popover, Stack, TextField, Typography, useMediaQuery, type TextFieldProps,
} from '@mui/material';
import CalendarMonthOutlined from '@mui/icons-material/CalendarMonthOutlined';
import ChevronLeft from '@mui/icons-material/ChevronLeft';
import ChevronRight from '@mui/icons-material/ChevronRight';
import Visibility from '@mui/icons-material/VisibilityOutlined';
import VisibilityOff from '@mui/icons-material/VisibilityOffOutlined';
import { useTranslation } from 'react-i18next';
import { groupDigits, parseMoney } from '../domain/money';
import { addDays, formatDate, fromIso, monthGrid, parseTypedDate, toIso } from '../domain/dates';
import { PHONE_QUERY } from '../theme';
import { COUNTRIES, country, countryOfDigits, formatPhone, type Country } from '../domain/phone';
import { haystack, matches } from '../domain/search';
import { prefs } from './nav';
import type { ContactDoc } from '../domain/types';

type Base = Omit<TextFieldProps, 'value' | 'onChange' | 'type'>;

// ---- Money: thousands commas while typing, cursor stays put, pasted "TZS 1,500" reads as 1500 ----
export function MoneyField({ value, onChange, ...rest }: Base & { value: number | null | undefined; onChange(v: number | null): void }) {
  const ref = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);
  const text = groupDigits(value ?? null);

  useEffect(() => {
    const el = ref.current;
    if (caret.current == null || !el || document.activeElement !== el) return;
    // Put the caret after the same number of digits it was after before the commas moved.
    let digits = caret.current, pos = 0;
    while (pos < text.length && digits > 0) { if (/\d/.test(text[pos])) digits--; pos++; }
    el.setSelectionRange(pos, pos);
    caret.current = null;
  }, [text]);

  return (
    <TextField
      {...rest}
      inputRef={ref}
      value={text}
      onChange={(e) => {
        const raw = e.target.value;
        caret.current = raw.slice(0, e.target.selectionStart ?? raw.length).replace(/\D/g, '').length;
        onChange(parseMoney(raw));
      }}
      slotProps={{
        ...rest.slotProps,
        htmlInput: { inputMode: 'numeric', autoComplete: 'off', ...(rest.slotProps?.htmlInput as object) },
        input: { startAdornment: <InputAdornment position="start">TZS</InputAdornment>, ...(rest.slotProps?.input as object) },
      }}
    />
  );
}

// ---- Phone: country code in front (Tanzania unless picked), tel keyboard, 16px text, 44px tall ----
// Takes 0754…, 754…, 255754…, +255 754… or 00255…; a number typed with + or 00 picks its own country.
// The value handed back is what normalizePhone() reads: as typed for Tanzania, "+<code> <number>" for others.
function splitTyped(value: string, picked: Country): { c: Country; text: string } {
  const v = value.trimStart();
  if (/^(\+|00)/.test(v)) {
    const c = countryOfDigits(v.replace(/[^\d+]/g, '').replace(/^\+|^00/, ''));
    if (c) {
      const rest = v.replace(new RegExp(`^(\\+|00)\\s*${c.dial.split('').join('[\\s-]*')}[\\s-]*`), '');
      if (c.iso === 'TZ' && /^\d{9}$/.test(rest.replace(/\D/g, ''))) return { c, text: formatPhone(v) };
      return { c, text: rest };
    }
  }
  return { c: picked, text: value };
}

export function PhoneField(props: Base & { value: string; onChange(v: string): void }) {
  const { value, onChange, ...rest } = props;
  const { t } = useTranslation();
  const [picked, setPicked] = useState<Country>(() => splitTyped(value, country()).c);
  const { c, text } = splitTyped(value, picked);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const emit = (typed: string, to: Country) => {
    if (/^\s*(\+|00)/.test(typed) || to.iso === 'TZ' || !typed.trim()) onChange(typed);
    else onChange(`+${to.dial} ${typed}`);
  };
  if (c.iso !== picked.iso) setPicked(c); // a pasted +254… moves the picker to Kenya
  const choose = (to: Country | null) => {
    setAnchor(null);
    if (!to) return;
    setPicked(to); emit(text, to);
    setTimeout(() => inputRef.current?.focus(), 0);
  };
  return (
    <>
      <TextField
        {...rest}
        type="tel"
        value={text}
        inputRef={inputRef}
        onChange={(e) => emit(e.target.value, c)}
        placeholder={rest.placeholder ?? (c.iso === 'TZ' ? '0714 876 756' : '')}
        sx={{ '& input': { fontSize: 16, minHeight: 28 }, ...rest.sx }}
        slotProps={{
          ...rest.slotProps,
          htmlInput: { inputMode: 'tel', autoComplete: 'tel', ...(rest.slotProps?.htmlInput as object) },
          input: {
            startAdornment: (
              <InputAdornment position="start" sx={{ mr: 0.5 }}>
                <ButtonBase onClick={(e) => setAnchor(e.currentTarget)} aria-label={`${t('ui.country')}: ${c.name} +${c.dial}`}
                  aria-haspopup="listbox" disabled={rest.disabled}
                  sx={{ minHeight: 44, px: 0.75, ml: -0.75, borderRadius: 1, gap: 0.5, fontSize: 16, color: 'text.primary', '&:hover': { bgcolor: 'action.hover' } }}>
                  <span aria-hidden>{c.flag}</span><span>+{c.dial}</span><span aria-hidden style={{ fontSize: 10, opacity: 0.6 }}>▼</span>
                </ButtonBase>
              </InputAdornment>
            ),
            ...(rest.slotProps?.input as object),
          },
        }}
      />
      <Popover open={!!anchor} anchorEl={anchor} onClose={() => choose(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={{ paper: { sx: { width: 300, p: 1 } } }}>
        <Autocomplete
          open disablePortal autoHighlight options={COUNTRIES} value={c}
          onChange={(_, v) => choose(v)}
          isOptionEqualToValue={(a, b) => a.iso === b.iso}
          getOptionLabel={(o) => `${o.flag} ${o.name} +${o.dial}`}
          filterOptions={(opts, { inputValue }) => opts.filter((o) => matches(inputValue.replace(/^\+/, ''), haystack([o.name, o.iso, o.dial, '+' + o.dial])))}
          renderOption={({ key, ...p }, o) => (
            <Box component="li" key={key} {...p} sx={{ gap: 1, minHeight: 44 }}>
              <span aria-hidden>{o.flag}</span><Box sx={{ flex: 1 }}>{o.name}</Box><Typography variant="body2" color="text.secondary">+{o.dial}</Typography>
            </Box>
          )}
          slotProps={{ popper: { sx: { position: 'static !important', transform: 'none !important', width: '100% !important' } }, listbox: { sx: { maxHeight: 280 } } }}
          renderInput={(params) => <TextField {...params} autoFocus placeholder={t('ui.searchCountry')} size="small" sx={{ '& input': { fontSize: 16 } }} />}
        />
      </Popover>
    </>
  );
}

// ---- Password: eye inside the box, Caps Lock warning, the app's own error words ----
export function PasswordField({ value, onChange, helperText, ...rest }: Base & { value: string; onChange(v: string): void }) {
  const { t } = useTranslation();
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const check = (e: ReactKeyboardEvent) => setCaps(e.getModifierState?.('CapsLock') ?? false);
  return (
    <TextField
      {...rest}
      type={show ? 'text' : 'password'}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={check} onKeyUp={check} onBlur={() => setCaps(false)}
      helperText={caps ? <Box component="span" sx={{ color: 'warning.dark', fontWeight: 600 }}>{t('ui.capsLock')}</Box> : helperText}
      slotProps={{
        ...rest.slotProps,
        input: {
          endAdornment: (
            <InputAdornment position="end">
              <IconButton aria-label={show ? t('ui.hidePassword') : t('ui.showPassword')} onClick={() => setShow(!show)} edge="end">
                {show ? <VisibilityOff fontSize="small" /> : <Visibility fontSize="small" />}
              </IconButton>
            </InputAdornment>
          ),
        },
      }}
    />
  );
}

// ---- Dates: one calendar everywhere; typing works too; posts YYYY-MM-DD ----
interface DateFieldProps extends Omit<Base, 'onBlur'> {
  value: string | undefined | null;
  onChange(iso: string | undefined): void;
  min?: string;
  max?: string;
}

export function DateField({ value, onChange, min, max, label, helperText, error, required, ...rest }: DateFieldProps) {
  const { t } = useTranslation();
  const phone = useMediaQuery(PHONE_QUERY);
  const [text, setText] = useState(formatDate(value));
  const [err, setErr] = useState('');
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => { setText(formatDate(value)); setErr(''); }, [value]);

  const check = (iso: string): string => {
    if (min && iso < min) return t('ui.dateTooEarly', { min: formatDate(min) });
    if (max && iso > max) return t('ui.dateTooLate', { max: formatDate(max) });
    return '';
  };

  const commit = () => {
    if (text === formatDate(value)) return;
    const p = parseTypedDate(text);
    if (!p.ok) {
      if (p.reason === 'empty') { setErr(''); onChange(undefined); } else setErr(t('ui.dateInvalid'));
      return;
    }
    const bad = check(p.iso);
    if (bad) { setErr(bad); return; }
    setErr('');
    onChange(p.iso);
    setText(formatDate(p.iso));
  };

  const pick = (iso: string | undefined) => {
    setAnchor(null);
    if (iso) { const bad = check(iso); if (bad) { setErr(bad); return; } }
    setErr('');
    onChange(iso);
  };

  const calendar = anchor && (
    <Calendar value={value ?? undefined} min={min} max={max} onPick={pick} onClose={() => setAnchor(null)} />
  );

  return (
    <>
      <TextField
        {...rest}
        ref={boxRef}
        label={label}
        required={required}
        value={text}
        placeholder={t('ui.pickDate')}
        onChange={(e) => { setText(e.target.value); if (err) setErr(''); }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); commit(); }
          if (e.key === 'ArrowDown' && e.altKey) { e.preventDefault(); setAnchor(boxRef.current); }
        }}
        error={!!err || error}
        helperText={err || helperText}
        slotProps={{
          ...rest.slotProps,
          inputLabel: { shrink: true },
          htmlInput: { autoComplete: 'off', 'aria-invalid': !!err || error || undefined, ...(rest.slotProps?.htmlInput as object) },
          input: {
            endAdornment: (
              <InputAdornment position="end">
                <IconButton edge="end" aria-label={t('ui.openCalendar')} onClick={() => setAnchor(boxRef.current)}><CalendarMonthOutlined fontSize="small" /></IconButton>
              </InputAdornment>
            ),
          },
        }}
      />
      {/* Laptops: a pop-over above any dialog. Phones: a bottom sheet with 44px days, keyboard stays closed. */}
      {phone ? (
        <Drawer anchor="bottom" open={!!anchor} onClose={() => setAnchor(null)} slotProps={{ paper: { sx: { borderRadius: '12px 12px 0 0', pb: 'env(safe-area-inset-bottom)' } } }}>
          {calendar}
        </Drawer>
      ) : (
        <Popover open={!!anchor} anchorEl={anchor} onClose={() => setAnchor(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
          transformOrigin={{ vertical: 'top', horizontal: 'left' }}>
          {calendar}
        </Popover>
      )}
    </>
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function Calendar({ value, min, max, onPick, onClose }: { value?: string; min?: string; max?: string; onPick(iso: string | undefined): void; onClose(): void }) {
  const { t } = useTranslation();
  const phone = useMediaQuery(PHONE_QUERY);
  const today = toIso(new Date());
  const start = fromIso(value) ?? new Date();
  const [focus, setFocus] = useState<Date>(start);
  const [view, setView] = useState<'days' | 'months' | 'years'>('days');
  const gridRef = useRef<HTMLDivElement>(null);
  const weeks = useMemo(() => monthGrid(focus.getFullYear(), focus.getMonth()), [focus]);
  const size = phone ? 44 : 36;
  const out = (iso: string) => (!!min && iso < min) || (!!max && iso > max);

  useEffect(() => {
    if (view !== 'days') return;
    gridRef.current?.querySelector<HTMLElement>(`[data-iso="${toIso(focus)}"]`)?.focus();
  }, [focus, view]);

  const shiftMonth = (n: number) => {
    const d = new Date(focus.getFullYear(), focus.getMonth() + n, 1);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    setFocus(new Date(d.getFullYear(), d.getMonth(), Math.min(focus.getDate(), last)));
  };

  const onKey = (e: ReactKeyboardEvent) => {
    const k = e.key;
    const dow = (focus.getDay() + 6) % 7;
    const moves: Record<string, () => void> = {
      ArrowLeft: () => setFocus(addDays(focus, -1)),
      ArrowRight: () => setFocus(addDays(focus, 1)),
      ArrowUp: () => setFocus(addDays(focus, -7)),
      ArrowDown: () => setFocus(addDays(focus, 7)),
      PageUp: () => shiftMonth(e.shiftKey ? -12 : -1),
      PageDown: () => shiftMonth(e.shiftKey ? 12 : 1),
      Home: () => setFocus(addDays(focus, -dow)),
      End: () => setFocus(addDays(focus, 6 - dow)),
      Enter: () => { if (!out(toIso(focus))) onPick(toIso(focus)); },
      Escape: () => onClose(),
    };
    if (moves[k] && view === 'days') { e.preventDefault(); e.stopPropagation(); moves[k](); }
  };

  const yesterday = toIso(addDays(new Date(), -1));
  const year = focus.getFullYear();

  return (
    <Box sx={{ p: 1.5, width: phone ? '100%' : 300, boxSizing: 'border-box' }} onKeyDown={onKey}>
      <Stack direction="row" sx={{ alignItems: 'center', mb: 1 }}>
        <IconButton aria-label={t('ui.prevMonth')} onClick={() => shiftMonth(-1)}><ChevronLeft /></IconButton>
        <Stack direction="row" sx={{ flex: 1, justifyContent: 'center', gap: 0.5 }}>
          <Button size="small" onClick={() => setView(view === 'months' ? 'days' : 'months')}>{MONTHS[focus.getMonth()]}</Button>
          <Button size="small" onClick={() => setView(view === 'years' ? 'days' : 'years')}>{year}</Button>
        </Stack>
        <IconButton aria-label={t('ui.nextMonth')} onClick={() => shiftMonth(1)}><ChevronRight /></IconButton>
      </Stack>

      {view === 'months' && (
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 0.5 }}>
          {MONTHS.map((m, i) => (
            <Button key={m} variant={i === focus.getMonth() ? 'contained' : 'text'} sx={{ minHeight: 44 }}
              onClick={() => { setFocus(new Date(year, i, Math.min(focus.getDate(), new Date(year, i + 1, 0).getDate()))); setView('days'); }}>{m}</Button>
          ))}
        </Box>
      )}

      {view === 'years' && (
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 0.5, maxHeight: 240, overflowY: 'auto' }}>
          {Array.from({ length: 24 }, (_, i) => year - 12 + i).map((y) => (
            <Button key={y} variant={y === year ? 'contained' : 'text'} sx={{ minHeight: 44, minWidth: 0 }}
              onClick={() => { setFocus(new Date(y, focus.getMonth(), Math.min(focus.getDate(), new Date(y, focus.getMonth() + 1, 0).getDate()))); setView('days'); }}>{y}</Button>
          ))}
        </Box>
      )}

      {view === 'days' && (
        <Box ref={gridRef} role="grid" aria-label={`${MONTHS[focus.getMonth()]} ${year}`}>
          <Box role="row" sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', mb: 0.5 }}>
            {t('ui.weekdays').split(',').map((d, i) => (
              <Typography role="columnheader" key={i} variant="caption" color="text.secondary" sx={{ textAlign: 'center' }}>{d}</Typography>
            ))}
          </Box>
          {weeks.map((w, wi) => (
            <Box role="row" key={wi} sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', justifyItems: 'center' }}>
              {w.map((d, di) => {
                if (!d) return <Box key={di} sx={{ width: size, height: size }} />;
                const iso = toIso(d);
                const selected = iso === value;
                const disabled = out(iso);
                return (
                  <ButtonBase
                    key={di} role="gridcell" data-iso={iso} aria-selected={selected} aria-current={iso === today ? 'date' : undefined}
                    tabIndex={iso === toIso(focus) ? 0 : -1} disabled={disabled}
                    onClick={() => onPick(iso)}
                    sx={{
                      width: size, height: size, borderRadius: '50%', fontSize: 14, position: 'relative', fontVariantNumeric: 'tabular-nums',
                      bgcolor: selected ? 'primary.main' : 'transparent', color: selected ? 'primary.contrastText' : disabled ? 'text.disabled' : 'text.primary',
                      '&:hover': { bgcolor: selected ? 'primary.main' : 'action.hover' },
                      '&.Mui-focusVisible, &:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 1 },
                      // A dot marks today.
                      '&::after': iso === today ? { content: '""', position: 'absolute', bottom: 4, width: 4, height: 4, borderRadius: '50%', bgcolor: selected ? 'primary.contrastText' : 'primary.main' } : undefined,
                    }}
                  >{d.getDate()}</ButtonBase>
                );
              })}
            </Box>
          ))}
        </Box>
      )}

      <Stack direction="row" sx={{ mt: 1, gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
        <Chip label={t('ui.yesterday')} onClick={() => onPick(yesterday)} disabled={out(yesterday)} variant="outlined" />
        <Box sx={{ flex: 1 }} />
        <Button size="small" onClick={() => onPick(undefined)}>{t('ui.clear')}</Button>
        <Button size="small" variant="outlined" disabled={out(today)} onClick={() => onPick(today)}>{t('ui.today')}</Button>
      </Stack>
    </Box>
  );
}

// ---- Contributor picker: search by any words or the last 9 digits of a phone, recent picks first ----
export function ContactPicker({ contacts, value, onChange, label, error, helperText, autoFocus }: {
  contacts: ContactDoc[]; value: ContactDoc | null; onChange(c: ContactDoc | null): void; label: string; error?: boolean; helperText?: string; autoFocus?: boolean;
}) {
  const { t } = useTranslation();
  const used = prefs.get<Record<string, number>>('picks-contacts', {});
  const sorted = useMemo(() => [...contacts].sort((a, b) => (used[b.id] ?? 0) - (used[a.id] ?? 0) || a.name.localeCompare(b.name)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [contacts]);
  return (
    <Autocomplete
      options={sorted}
      value={value}
      autoHighlight
      isOptionEqualToValue={(a, b) => a.id === b.id}
      getOptionLabel={(c) => `${c.name} · ${formatPhone(c.phone)}`}
      filterOptions={(opts, { inputValue }) => opts.filter((c) => matches(inputValue, haystack([c.name, c.phone, formatPhone(c.phone)]))).slice(0, 100)}
      onChange={(_, v) => {
        if (v) prefs.set('picks-contacts', { ...used, [v.id]: (used[v.id] ?? 0) + 1 });
        onChange(v);
      }}
      renderOption={({ key, ...props }, c) => (
        <Box component="li" key={key} {...props} sx={{ display: 'block !important', minHeight: 44 }}>
          <Typography variant="body2" sx={{ fontWeight: 500 }}>{c.name}</Typography>
          <Typography variant="caption" color="text.secondary">
            {formatPhone(c.phone)}{used[c.id] ? ` · ${t('ui.usedTimes', { count: used[c.id] })}` : ''}
          </Typography>
        </Box>
      )}
      renderInput={(p) => <TextField {...p} label={label} error={error} helperText={helperText} autoFocus={autoFocus} />}
    />
  );
}
