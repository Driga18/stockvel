import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider, useApp } from './context';
import Layout from './components/Layout';
import Login from './pages/Login';
import Overview from './pages/Overview';
import Payments from './pages/Payments';
import Loans from './pages/Loans';
import Ledger from './pages/Ledger';
import Reports from './pages/Reports';
import Members from './pages/Members';
import Messages from './pages/Messages';
import Profile from './pages/Profile';

function Routed() {
  const { session, loading, passwordRecovery } = useApp();
  if (loading) return <div className="empty" style={{ paddingTop: 120 }}>Loading StokvelHub…</div>;
  if (passwordRecovery) return <Login />;
  if (!session) return <Login />;
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Overview />} />
        <Route path="payments" element={<Payments />} />
        <Route path="loans" element={<Loans />} />
        <Route path="ledger" element={<Ledger />} />
        <Route path="reports" element={<Reports />} />
        <Route path="members" element={<Members />} />
        <Route path="messages" element={<Messages />} />
        <Route path="profile" element={<Profile />} />
        <Route path="*" element={<Navigate to="/" />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return <HashRouter><AppProvider><Routed /></AppProvider></HashRouter>;
}
