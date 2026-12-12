import { TABLE_DENSE } from './ui';
import { useEffect, useState } from 'react';
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, Step, StepLabel, Stepper,
  Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography, Chip,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { XLSX_MIME, downloadBytes, parseXlsx, writeXlsx } from '../domain/xlsx';
import { buildPreview, parseCsvText, parseVcf, suggestMapping, type FieldDef, type ParsedFile, type PreviewRow, toCsv, downloadText } from '../domain/csv';

/** One import flow for every list: upload → match columns → preview → confirm. */
export function ImportDialog({
  open, onClose, title, fields, existingPhones, onCommit, templateName, initialFile,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  fields: FieldDef[];
  existingPhones?: Set<string>;
  onCommit: (rows: PreviewRow[]) => Promise<number>;
  templateName: string;
  /** Rows already read (e.g. from the phone's contacts): skip the upload step. */
  initialFile?: ParsedFile | null;
}) {
  const { t } = useTranslation();
  const fieldLabel = (f: FieldDef) => t(`importer.fields.${f.key}`, { defaultValue: f.label });
  // Row checks come from domain/csv.ts in English; show them in the chosen language.
  const errText = (e: string) => {
    const miss = fields.find((f) => e === `${f.label} missing`);
    if (miss) return t('importer.missing', { field: fieldLabel(miss) });
    const m = /^Invalid (phone|number) "(.*)"$/.exec(e);
    if (m) return t(m[1] === 'phone' ? 'importer.badPhone' : 'importer.badNumber', { value: m[2] });
    return e;
  };
  const [step, setStep] = useState(0);
  const [file, setFile] = useState<ParsedFile | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<PreviewRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open || !initialFile) return;
    setFile(initialFile);
    setMapping(suggestMapping(initialFile.headers, fields) as Record<string, string>);
    setStep(1);
  }, [open, initialFile, fields]);

  const reset = () => { setStep(0); setFile(null); setPreview([]); setErr(''); };
  const close = () => { reset(); onClose(); };

  async function onFile(f: File) {
    setErr('');
    let parsed: ParsedFile;
    if (/\.xls$/i.test(f.name)) { setErr(t('importer.xls')); return; }
    if (/\.xlsx$/i.test(f.name)) {
      try { parsed = parseXlsx(new Uint8Array(await f.arrayBuffer())); } catch { setErr(t('importer.xlsxBad')); return; }
    } else {
      const text = await f.text();
      parsed = /\.vcf$/i.test(f.name) ? parseVcf(text) : parseCsvText(text);
    }
    if (!parsed.rows.length) { setErr(t('importer.noRows')); return; }
    setFile(parsed);
    setMapping(suggestMapping(parsed.headers, fields) as Record<string, string>);
    setStep(1);
  }

  const good = preview.filter((r) => !r.errors.length && !r.duplicate);

  return (
    <Dialog open={open} onClose={close} fullWidth maxWidth="md">
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Stepper activeStep={step} sx={{ mb: 3, mt: 1 }}>
          {(['upload', 'match', 'preview', 'done'] as const).map((l) => <Step key={l}><StepLabel>{t(`importer.steps.${l}`)}</StepLabel></Step>)}
        </Stepper>
        {err && <Alert severity="warning" sx={{ mb: 2 }}>{err}</Alert>}

        {step === 0 && (
          <Stack spacing={2}>
            <Button variant="outlined" component="label" sx={{ py: 4, borderStyle: 'dashed' }}>
              {t('importer.choose')}
              <input hidden type="file" accept=".csv,.vcf,.txt,.xlsx,.xls" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
            </Button>
            <Typography variant="body2" color="text.secondary">{t('importer.firstSheet')}</Typography>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
              <Typography variant="body2" color="text.secondary">{t('importer.notSure')}</Typography>
              <Button size="small" onClick={() => downloadBytes(templateName.replace(/\.csv$/i, '') + '.xlsx', writeXlsx([{ name: 'Import', rows: [fields.map((f) => f.label)] }]), XLSX_MIME)}>
                {t('importer.templateXlsx')}
              </Button>
              <Button size="small" onClick={() => downloadText(templateName, toCsv([], fields.map((f) => f.label)))}>{t('importer.templateCsv')}</Button>
            </Stack>
          </Stack>
        )}

        {step === 1 && file && (
          <Stack spacing={1.5}>
            <Typography variant="body2" color="text.secondary">{t('importer.rowsFound', { count: file.rows.length })}</Typography>
            {fields.map((f) => (
              <Stack key={f.key} direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                <Typography variant="body2" sx={{ width: 160, flexShrink: 0 }}>{fieldLabel(f)}{f.required && ' *'}</Typography>
                <TextField select value={mapping[f.key] ?? ''} onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value })}>
                  <MenuItem value=""><em>{t('importer.notInFile')}</em></MenuItem>
                  {file.headers.map((h) => <MenuItem key={h} value={h}>{h}</MenuItem>)}
                </TextField>
              </Stack>
            ))}
          </Stack>
        )}

        {step === 2 && (
          <>
            <Stack direction="row" spacing={1} sx={{ mb: 1.5 }}>
              <Chip color="success" variant="outlined" label={t('importer.ready', { count: good.length })} />
              <Chip color="warning" variant="outlined" label={t('importer.dups', { count: preview.filter((r) => r.duplicate).length })} />
              <Chip color="error" variant="outlined" label={t('importer.withErrors', { count: preview.filter((r) => r.errors.length).length })} />
            </Stack>
            <Box sx={{ maxHeight: 360, overflow: 'auto', border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
              <Table size="small" stickyHeader sx={TABLE_DENSE}>
                <TableHead><TableRow><TableCell>#</TableCell>{fields.map((f) => <TableCell key={f.key}>{fieldLabel(f)}</TableCell>)}<TableCell>{t('importer.check')}</TableCell></TableRow></TableHead>
                <TableBody>
                  {preview.map((r) => (
                    <TableRow key={r.index} sx={{ opacity: r.errors.length || r.duplicate ? 0.6 : 1 }}>
                      <TableCell>{r.index + 1}</TableCell>
                      {fields.map((f) => <TableCell key={f.key}>{String(r.values[f.key] ?? '')}</TableCell>)}
                      <TableCell sx={{ color: r.errors.length ? 'error.main' : r.duplicate ? 'warning.main' : 'success.main' }}>
                        {r.errors.map(errText).join('; ') || (r.duplicate ? t('importer.dupPhone') : t('importer.ok'))}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Box>
          </>
        )}

        {step === 3 && <Alert severity="success">{t('importer.finished')}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button onClick={close}>{step === 3 ? t('common.close') : t('common.cancel')}</Button>
        {step === 1 && (
          <Button variant="contained" disabled={fields.some((f) => f.required && !mapping[f.key])}
            onClick={() => { setPreview(buildPreview(file!, mapping, fields, existingPhones)); setStep(2); }}>
            {t('more.preview')}
          </Button>
        )}
        {step === 2 && (
          <Button variant="contained" disabled={!good.length || busy}
            onClick={async () => { setBusy(true); try { await onCommit(good); setStep(3); } catch (e) { setErr(String(e)); } finally { setBusy(false); } }}>
            {t('importer.importRows', { count: good.length })}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
