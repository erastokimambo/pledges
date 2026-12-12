import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { CssBaseline, ThemeProvider } from '@mui/material';
import { theme } from './theme';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { Layout } from './components/Layout';
import Login from './pages/Login';
import Events from './pages/Events';
import Dashboard from './pages/Dashboard';
import Contacts from './pages/Contacts';
import Pledges from './pages/Pledges';
import Payments from './pages/Payments';
import Budget from './pages/Budget';
import Cards from './pages/Cards';
import Checkin from './pages/Checkin';
import ThankYous from './pages/ThankYous';
import Messages from './pages/Messages';
import Reports from './pages/Reports';
import Committee from './pages/Committee';
import Meetings from './pages/Meetings';
import Admin from './pages/Admin';
import GuestCard from './pages/GuestCard';
import VerifyEmail from './pages/VerifyEmail';
import Landing from './site/Landing';
import { isNative } from './native/platform';

function Private({ children, admin }: { children: ReactNode; admin?: boolean }) {
  const { user, ready } = useAuth();
  if (!ready) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (!user.verified) return <VerifyEmail />;
  if (admin && !user.superAdmin) return <Navigate to="/events" replace />;
  return children;
}

// Public site at /. Signed-in users who open / go straight to their events;
// /home and /pricing always show the public site.
function Home() {
  const { user, ready } = useAuth();
  if (!ready) return null;
  if (user) return <Navigate to="/events" replace />;
  // The Android app opens straight on sign-in; the marketing page is for the website.
  if (isNative) return <Navigate to="/login" replace />;
  return <Landing />;
}

export default function App() {
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/home" element={<Landing />} />
            <Route path="/pricing" element={<Landing />} />
            <Route path="/login" element={<Login />} />
            <Route path="/c/:code" element={<GuestCard />} />
            <Route element={<Private><Layout /></Private>}>
              <Route path="/events" element={<Events />} />
              <Route path="/admin" element={<Private admin><Admin /></Private>} />
              <Route path="/admin/:section" element={<Private admin><Admin /></Private>} />
              <Route path="/e/:eventId">
                <Route index element={<Dashboard />} />
                <Route path="contacts" element={<Contacts />} />
                <Route path="pledges" element={<Pledges />} />
                <Route path="payments" element={<Payments />} />
                <Route path="budget" element={<Budget />} />
                <Route path="cards" element={<Cards />} />
                <Route path="checkin" element={<Checkin />} />
                <Route path="messages" element={<Messages />} />
                <Route path="thanks" element={<ThankYous />} />
                <Route path="reports" element={<Reports />} />
                <Route path="committee" element={<Committee />} />
                <Route path="meetings" element={<Meetings />} />
              </Route>
            </Route>
            <Route path="*" element={<Navigate to="/events" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}
