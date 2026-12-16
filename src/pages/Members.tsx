import { useEffect, useState } from 'react';
import { MessageCircle, UserPlus, Vote } from 'lucide-react';
import { useApp, useLoad } from '../context';
import { initials, roleLabel } from '../components/Layout';
import { Empty, Head, Pill } from '../components/ui';
import { rands, shortDate } from '../lib/format';
import type { Role } from '../lib/types';

export default function Members() {
  const { session, api, run } = useApp();
  const me = session!.member;
  const admin = me.role === 'chair' || me.role === 'secretary';
  const [d, , loadError] = useLoad(async a => {
    const [members, ledger, election] = await Promise.all([a.members(), a.ledger(), a.treasurerElection()]);
    if (!election) return { members, ledger, election, candidates: [], vote: null, results: [] };
    const candidates = await a.treasurerCandidates(election.id);
    if (election.status === 'open') {
      const vote = await a.myTreasurerVote(election.id);
      return { members, ledger, election, candidates, vote, results: [] };
    }
    return { members, ledger, election, candidates, vote: null, results: await a.treasurerResults(election.id) };
  }, null);
  const [f, setF] = useState({ username: '', full_name: '', email: '', phone_e164: '+27', role: 'member' as Exclude<Role, 'treasurer'> });
  const [clock, setClock] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  if (!d) return <Empty>{loadError ? `Could not load members and elections: ${loadError.message}` : 'Loading…'}</Empty>;

  const y = new Date().getFullYear();
  const saved = (id: string) => d.ledger.filter(e => e.member_id === id && e.entry_type === 'subscription' && new Date(e.posted_ms).getFullYear() === y).reduce((s, e) => s + e.amount_cents, 0);

  return (
    <div className="stack">
      <Head title="Members" sub={`${d.members.filter(m => m.status === 'active').length} active members. Savings totals come straight from the shared ledger.`} />
      {loadError && <p className="small" role="alert">Could not refresh members and elections: {loadError.message}</p>}
      <section className="card stack">
        <div>
          <h2><Vote size={18} /> Treasurer election</h2>
          <p className="small muted">Every active member may cast one private vote. Active members who are not Chairperson or Secretary may nominate themselves. The election runs for seven days; a tie requires a runoff.</p>
        </div>
        {!d.election ? (
          <div>
            <p className="muted">No Treasurer election has been started. Ask the Chairperson or Secretary to open the seven-day vote.</p>
            {admin && <button className="btn primary" onClick={() => run(() => api.startTreasurerElection(), 'Seven-day Treasurer election started.')}>Start election</button>}
          </div>
        ) : (
          <div className="stack">
            <div className="row" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <b>{d.election.status === 'open' ? 'Voting is open' : d.election.status === 'elected' ? 'Election complete' : d.election.status === 'tied' ? 'Election tied' : 'Election closed with no votes'}</b>
                <div className="small muted">{d.election.runoff_of ? 'Runoff election' : 'Election'} · {d.election.status === 'open' ? `Closes ${new Date(d.election.ends_at).toLocaleString()}` : `Started ${shortDate(d.election.created_at)}`}</div>
              </div>
              {admin && d.election.status === 'open' && clock >= Date.parse(d.election.ends_at) &&
                <button className="btn primary" onClick={() => run(() => api.closeTreasurerElection(d.election!.id), 'Election closed and results finalized.')}>Close election</button>}
              {admin && d.election.status === 'tied' &&
                <button className="btn primary" onClick={() => run(() => api.startTreasurerRunoff(d.election!.id), 'Seven-day runoff started with the tied candidates.')}>Start runoff</button>}
              {admin && ['elected', 'cancelled'].includes(d.election.status) &&
                <button className="btn" onClick={() => run(() => api.startTreasurerElection(), 'Seven-day Treasurer election started.')}>Start new election</button>}
            </div>
            {d.election.status === 'open' && (
              <>
                {!d.election.runoff_of && me.status === 'active' && me.role === 'member' &&
                  <div><button className="btn" disabled={d.candidates.some(c => c.candidate_id === me.id) || clock >= Date.parse(d.election.ends_at)}
                    onClick={() => run(() => api.nominateForTreasurer(d.election!.id), 'You have nominated yourself.')}>Nominate yourself</button></div>}
                {d.candidates.length === 0 ? <p className="muted">No candidates yet. Eligible members can nominate themselves.</p> : (
                  <div className="tbl-wrap"><table>
                    <thead><tr><th>Candidate</th><th>Username</th><th></th></tr></thead>
                    <tbody>{d.candidates.map(c => <tr key={c.candidate_id}>
                      <td>{c.full_name}</td><td>@{c.username}</td>
                      <td className="r">{d.vote === c.candidate_id ? <span className="pill active">Your vote</span> :
                        d.vote ? <span className="small muted">Vote recorded</span> :
                        <button className="btn sm" disabled={me.status !== 'active' || clock >= Date.parse(d.election!.ends_at)}
                          onClick={() => run(() => api.castTreasurerVote(d.election!.id, c.candidate_id), 'Your private vote has been recorded.')}>Vote</button>}</td>
                    </tr>)}</tbody>
                  </table></div>
                )}
              </>
            )}
            {d.results.length > 0 && (
              <div className="tbl-wrap"><table>
                <thead><tr><th>Candidate</th><th>Username</th><th className="r">Votes</th></tr></thead>
                <tbody>{d.results.map(r => <tr key={r.candidate_id}><td>{r.full_name}{r.candidate_id === d.election!.winner_id ? ' · Elected Treasurer' : ''}</td><td>@{r.username}</td><td className="r num">{r.votes}</td></tr>)}</tbody>
              </table></div>
            )}
          </div>
        )}
      </section>
      <div className="card">
        <div className="tbl-wrap"><table>
          <thead><tr><th>Member</th><th>Role</th><th>Joined</th><th>WhatsApp</th><th className="r">Saved {y}</th>{admin && <th>Manage</th>}</tr></thead>
          <tbody>{d.members.map(m => (
            <tr key={m.id}>
              <td><div style={{ display: 'flex', gap: 10, alignItems: 'center' }}><div className="avatar">{initials(m.full_name)}</div><div><b>{m.full_name}</b>{m.id === me.id && <span className="muted"> (you)</span>}
                <div className="small muted">@{m.username}</div>
                {admin && <div className="small muted">{m.email} · {m.phone_e164}</div>}</div></div></td>
              <td>{roleLabel(m.role)}</td>
              <td className="small">{shortDate(m.joined_on)}</td>
              <td>{m.whatsapp_opt_in ? <span className="pill active"><MessageCircle size={11} /> On</span> : <span className="pill">Off</span>}</td>
              <td className="r num">{rands(saved(m.id))}</td>
              {admin && <td><div className="btns">
                {m.role === 'treasurer' ? <span className="small muted">Treasurer (election only)</span> :
                  <select className="inp" style={{ padding: '4px 8px' }} value={m.role} disabled={m.id === me.id} onChange={e => run(() => api.updateMember(m.id, e.target.value as Role, m.status), 'Role updated.')}>
                    {['member', 'chair', 'secretary'].map(r => <option key={r} value={r}>{roleLabel(r)}</option>)}</select>}
                <button className="btn sm" onClick={() => run(() => api.updateMember(m.id, m.role, m.status === 'active' ? 'inactive' : 'active'), 'Status updated.')}><Pill s={m.status} /></button>
              </div></td>}
            </tr>))}</tbody>
        </table></div>
      </div>
      {admin && (
        <form className="card form cols" onSubmit={e => { e.preventDefault(); run(() => api.addMember(f), `${f.full_name} added. They sign in with ${f.email}.`).then(ok => ok && setF({ username: '', full_name: '', email: '', phone_e164: '+27', role: 'member' })); }}>
          <h2 style={{ gridColumn: '1/-1' }}><UserPlus size={18} /> Add a member</h2>
          <div className="field"><label>Username</label><input required minLength={3} maxLength={30} pattern="[a-zA-Z0-9_]{3,30}" title="Use 3–30 letters, numbers, or underscores" autoCapitalize="none" spellCheck={false} value={f.username} onChange={e => setF({ ...f, username: e.target.value.toLowerCase() })} /></div>
          <div className="field"><label>Full name</label><input required value={f.full_name} onChange={e => setF({ ...f, full_name: e.target.value })} /></div>
          <div className="field"><label>E-mail (used to sign in)</label><input type="email" required value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></div>
          <div className="field"><label>WhatsApp number</label><input pattern="\+27\d{9}" title="+27 followed by 9 digits" value={f.phone_e164} onChange={e => setF({ ...f, phone_e164: e.target.value })} /></div>
          <div className="field"><label>Role</label><select value={f.role} onChange={e => setF({ ...f, role: e.target.value as Exclude<Role, 'treasurer'> })}>{['member', 'chair', 'secretary'].map(r => <option key={r} value={r}>{roleLabel(r)}</option>)}</select></div>
          <p className="small muted" style={{ gridColumn: '1/-1', margin: 0 }}>The member turns on WhatsApp messages themselves under “My profile” (POPIA consent).</p>
          <div><button className="btn primary">Add member</button></div>
        </form>
      )}
    </div>
  );
}
