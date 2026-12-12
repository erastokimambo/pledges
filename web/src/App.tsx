import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Box, Button, CssBaseline, Stack, ThemeProvider, Typography } from '@mui/material';
import { theme } from './theme';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { Layout } from './components/Layout';
import { FeedbackProvider } from './components/feedback';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AccountClosingGate } from './components/DataRights';
import Login from './pages/Login';
import Events from './pages/Events';
import Contacts from './pages/Contacts';
import Pledges from './pages/Pledges';
import Payments from './pages/Payments';
import Budget from './pages/Budget';
import Cards from './pages/Cards';
import Checkin from './pages/Checkin';
import ThankYous from './pages/ThankYous';
import Messages from './pages/Messages';
import Reports from './pages/Reports';
import Billing from './pages/Billing';
import Committee from './pages/Committee';
import Meetings from './pages/Meetings';
import Settings from './pages/Settings';
import Admin from './pages/Admin';
import GuestCard from './pages/GuestCard';
import VerifyEmail from './pages/VerifyEmail';
import Landing from './site/Landing';
import Legal from './site/Legal';
import { isNative } from './native/platform';
import { IS_ADMIN_HOST, adminBase } from './site/host';
import { isStaff } from './pages/adminSections';

function Private({ children, admin }: { children: ReactNode; admin?: boolean }) {
  const { user, ready } = useAuth();
  if (!ready) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (!user.verified) return <VerifyEmail />;
  if (admin && !isStaff(user)) return IS_ADMIN_HOST ? <NotAdmin /> : <Navigate to="/events" replace />;
  // A pending account deletion closes the account: only "keep my account", download and sign out show.
  return <AccountClosingGate>{children}</AccountClosingGate>;
}

// Signed in on the admin address without super admin rights.
function NotAdmin() {
  const { t } = useTranslation();
  const { logout } = useAuth();
  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 3 }}>
      <Stack spacing={2} sx={{ maxWidth: 420, textAlign: 'center', alignItems: 'center' }}>
        <Typography variant="h6">{t('adminHost.notAdmin')}</Typography>
        <Button variant="outlined" onClick={() => logout()}>{t('common.signOut')}</Button>
      </Stack>
    </Box>
  );
}

// On the customer address, /admin sends super admins to the separate admin address when there is one.
function ToAdmin() {
  const base = adminBase();
  const { pathname, search } = useLocation();
  if (!base) return <Private admin><Admin /></Private>;
  window.location.replace(base + pathname.replace(/^\/admin/, '') + search);
  return null;
}

// Public site at /. Signed-in users who open / go straight to their events;
// /home and /pricing always show the public site.
// / is the English page and /sw the Swahili one (each has its own address for search engines).
function Home({ lang }: { lang: 'en' | 'sw' }) {
  const { user, ready } = useAuth();
  // The Android app opens straight on sign-in; the marketing page is for the website.
  if (isNative) return <Navigate to="/login" replace />;
  if (ready && user) return <Navigate to="/events" replace />;
  // Someone who picked Swahili before lands on the Swahili page.
  if (lang === 'en' && savedLang() === 'sw') return <Navigate to="/sw" replace />;
  // Show the page while sign-in is checked, so the pre-built HTML is not replaced by a blank screen.
  return <Landing lang={lang} />;
}

function savedLang(): string | null {
  try { return localStorage.getItem('epp-lang'); } catch { return null; }
}

export default function App() {
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <FeedbackProvider>
      <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          {IS_ADMIN_HOST ? (
            // Admin address: only the super admin area, at /<section>.
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route element={<Private admin><Layout admin /></Private>}>
                <Route path="/:section" element={<Admin />} />
              </Route>
              <Route path="*" element={<Navigate to="/events" replace />} />
            </Routes>
          ) : (
            <Routes>
            <Route path="/" element={<Home lang="en" />} />
            <Route path="/sw" element={<Home lang="sw" />} />
            <Route path="/home" element={<Landing />} />
            <Route path="/pricing" element={<Landing />} />
            <Route path="/login" element={<Login />} />
            <Route path="/privacy" element={<Legal page="privacy" />} />
            <Route path="/terms" element={<Legal page="terms" />} />
            <Route path="/contact" element={<Legal page="contact" />} />
            <Route path="/c/:code" element={<GuestCard />} />
            <Route element={<Private><Layout /></Private>}>
              <Route path="/events" element={<Events />} />
              <Route path="/admin" element={<ToAdmin />} />
              <Route path="/admin/:section" element={<ToAdmin />} />
              <Route path="/e/:eventId">
                <Route index element={<Reports />} />
                <Route path="contacts" element={<Contacts />} />
                <Route path="pledges" element={<Pledges />} />
                <Route path="payments" element={<Payments />} />
                <Route path="budget" element={<Budget />} />
                <Route path="cards" element={<Cards />} />
                <Route path="checkin" element={<Checkin />} />
                <Route path="messages" element={<Messages />} />
                <Route path="thanks" element={<ThankYous />} />
                {/* Reports is now the Dashboard; old links still land there. */}
                <Route path="reports" element={<Navigate to=".." relative="path" replace />} />
                <Route path="committee" element={<Committee />} />
                <Route path="meetings" element={<Meetings />} />
                <Route path="billing" element={<Billing />} />
                <Route path="settings" element={<Settings />} />
                <Route path="settings/:section" element={<Settings />} />
              </Route>
            </Route>
            <Route path="*" element={<Navigate to="/events" replace />} />
          </Routes>
          )}
        </BrowserRouter>
      </AuthProvider>
      </ErrorBoundary>
      </FeedbackProvider>
    </ThemeProvider>
  );
}
