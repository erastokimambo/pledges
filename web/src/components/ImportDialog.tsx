import { useEffect, useState } from 'react';
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, Step, StepLabel, Stepper,
  Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography, Chip,
} from '@mui/material';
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
    const text = await f.text();
    let parsed: ParsedFile;
    if (/\.vcf$/i.test(f.name)) parsed = parseVcf(text);
    else if (/\.xlsx?$/i.test(f.name)) { setErr('Save the Excel sheet as CSV first (File → Save As → CSV), then upload it.'); return; }
    else parsed = parseCsvText(text);
    if (!parsed.rows.length) { setErr('No rows found in that file.'); return; }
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
          {['Upload', 'Match columns', 'Preview', 'Done'].map((l) => <Step key={l}><StepLabel>{l}</StepLabel></Step>)}
        </Stepper>
        {err && <Alert severity="warning" sx={{ mb: 2 }}>{err}</Alert>}

        {step === 0 && (
          <Stack spacing={2}>
            <Button variant="outlined" component="label" sx={{ py: 4, borderStyle: 'dashed' }}>
              Choose a CSV or vCard (.vcf) file
              <input hidden type="file" accept=".csv,.vcf,.txt,.xlsx,.xls" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
            </Button>
            <Typography variant="body2" color="text.secondary">
              Not sure of the columns?{' '}
              <Button size="small" onClick={() => downloadText(templateName, toCsv([], fields.map((f) => f.label)))}>Download the template</Button>
            </Typography>
          </Stack>
        )}

        {step === 1 && file && (
          <Stack spacing={1.5}>
            <Typography variant="body2" color="text.secondary">{file.rows.length} rows found. Check which column goes where.</Typography>
            {fields.map((f) => (
              <Stack key={f.key} direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                <Typography variant="body2" sx={{ width: 160, flexShrink: 0 }}>{f.label}{f.required && ' *'}</Typography>
                <TextField select value={mapping[f.key] ?? ''} onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value })}>
                  <MenuItem value=""><em>Not in file</em></MenuItem>
                  {file.headers.map((h) => <MenuItem key={h} value={h}>{h}</MenuItem>)}
                </TextField>
              </Stack>
            ))}
          </Stack>
        )}

        {step === 2 && (
          <>
            <Stack direction="row" spacing={1} sx={{ mb: 1.5 }}>
              <Chip color="success" variant="outlined" label={`${good.length} ready`} />
              <Chip color="warning" variant="outlined" label={`${preview.filter((r) => r.duplicate).length} duplicates (skipped)`} />
              <Chip color="error" variant="outlined" label={`${preview.filter((r) => r.errors.length).length} with errors (skipped)`} />
            </Stack>
            <Box sx={{ maxHeight: 360, overflow: 'auto', border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
              <Table size="small" stickyHeader>
                <TableHead><TableRow><TableCell>#</TableCell>{fields.map((f) => <TableCell key={f.key}>{f.label}</TableCell>)}<TableCell>Check</TableCell></TableRow></TableHead>
                <TableBody>
                  {preview.map((r) => (
                    <TableRow key={r.index} sx={{ opacity: r.errors.length || r.duplicate ? 0.6 : 1 }}>
                      <TableCell>{r.index + 1}</TableCell>
                      {fields.map((f) => <TableCell key={f.key}>{String(r.values[f.key] ?? '')}</TableCell>)}
                      <TableCell sx={{ color: r.errors.length ? 'error.main' : r.duplicate ? 'warning.main' : 'success.main' }}>
                        {r.errors.join('; ') || (r.duplicate ? 'Duplicate phone' : 'OK')}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Box>
          </>
        )}

        {step === 3 && <Alert severity="success">Import finished. You can undo the whole import from the list page.</Alert>}
      </DialogContent>
      <DialogActions>
        <Button onClick={close}>{step === 3 ? 'Close' : 'Cancel'}</Button>
        {step === 1 && (
          <Button variant="contained" disabled={fields.some((f) => f.required && !mapping[f.key])}
            onClick={() => { setPreview(buildPreview(file!, mapping, fields, existingPhones)); setStep(2); }}>
            Preview
          </Button>
        )}
        {step === 2 && (
          <Button variant="contained" disabled={!good.length || busy}
            onClick={async () => { setBusy(true); try { await onCommit(good); setStep(3); } catch (e) { setErr(String(e)); } finally { setBusy(false); } }}>
            Import {good.length} rows
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
