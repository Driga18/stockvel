import { NavLink, Outlet } from 'react-router-dom';
import { BarChart3, BookLock, HandCoins, LayoutDashboard, LogOut, MessageCircle, Users, Wallet, UserRound, PiggyBank, FlaskConical } from 'lucide-react';
import { DEMO, useApp, useLoad } from '../context';
import type { Member } from '../lib/types';

const ROLE: Record<string, string> = { member: 'Member', treasurer: 'Treasurer', chair: 'Chairperson', secretary: 'Secretary' };
export const roleLabel = (r: string) => ROLE[r] ?? r;
export const initials = (n?: string | null) => (n ?? '?').split(' ').map(p => p[0]).slice(0, 2).join('').toUpperCase();

export default function Layout() {
  const { session, api, official, reloadSession } = useApp();
  const me = session!.member;
  const [queue] = useLoad(async a => {
    if (!official) return { pay: 0, loans: 0 };
    const [c, l, r] = await Promise.all([a.contributions(), a.loans(), a.repayments()]);
    return { pay: c.filter(x => x.status === 'pending').length + r.filter(x => x.status === 'pending').length,
      loans: l.filter(x => x.status === 'requested' || x.status === 'approved').length };
  }, { pay: 0, loans: 0 });
  const [members] = useLoad<Member[]>(a => (DEMO ? a.members() : Promise.resolve([])), []);

  const link = (to: string, icon: JSX.Element, label: string, badge?: number) => (
    <NavLink to={to} end={to === '/'}>{icon}{label}{badge ? <span className="badge">{badge}</span> : null}</NavLink>
  );
  return (
    <div className="shell">
      <aside className="side">
        <div className="brand">
          <div className="logo"><PiggyBank size={20} /></div>
          <div><b>StokvelHub</b><span>{session!.society.name}</span></div>
        </div>
        <nav className="nav">
          {link('/', <LayoutDashboard size={18} />, 'Overview')}
          {link('/payments', <Wallet size={18} />, 'Payments', queue.pay)}
          {link('/loans', <HandCoins size={18} />, 'Loans', queue.loans)}
          {link('/ledger', <BookLock size={18} />, 'Shared ledger')}
          {link('/reports', <BarChart3 size={18} />, 'Reports')}
          {link('/members', <Users size={18} />, 'Members')}
          {(me.role === 'chair' || me.role === 'secretary') && link('/messages', <MessageCircle size={18} />, 'WhatsApp')}
          {link('/profile', <UserRound size={18} />, 'My profile')}
        </nav>
        <div className="grow" />
        <div className="who">
          <b>{me.full_name}</b>{roleLabel(me.role)}
          {DEMO && api.actAs && (
            <>
              <div className="small" style={{ marginTop: 10, color: '#9fb8aa', display: 'flex', gap: 6, alignItems: 'center' }}><FlaskConical size={13} /> Demo: act as</div>
              <select value={me.id} onChange={e => { api.actAs!(e.target.value); reloadSession(); }}>
                {members.map(m => <option key={m.id} value={m.id}>{m.full_name} · {roleLabel(m.role)}</option>)}
              </select>
            </>
          )}
          <button className="out" onClick={async () => { await api.signOut(); reloadSession(); }}><LogOut size={14} /> Sign out</button>
        </div>
      </aside>
      <main className="main">
        {DEMO && <div className="demo-bar"><FlaskConical size={15} /> Demo mode — sample data in your browser only. Use “act as” in the sidebar to try the treasurer, chair and secretary views.</div>}
        <Outlet />
      </main>
    </div>
  );
}
