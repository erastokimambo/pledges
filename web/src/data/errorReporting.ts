// Connects the error reporter (domain/errorReport.ts) to Supabase: errors go to public.report_error, which files them
// under Super admin → Errors. In demo mode they only go to the console.
import { configureReporting, installGlobalHandlers, setSignedIn } from '../domain/errorReport';
import { isNative } from '../native/platform';
import { supabase } from './index';

export function startErrorReporting() {
  const sb = supabase;
  configureReporting({
    native: isNative,
    send: sb ? async (body) => { await sb.rpc('report_error', { p: body }); } : null,
  });
  // Signed-in people are known from their session; nothing they type is sent then.
  sb?.auth.onAuthStateChange((_event, session) => setSignedIn(!!session));
  installGlobalHandlers();
}
