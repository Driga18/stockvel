import { useState } from 'react';
import { Check, FileText, Upload, X } from 'lucide-react';
import { useApp, useLoad } from '../context';
import { firstOfMonth, monthLabel, rands, shortDate, toCents } from '../lib/format';
import type { Contribution } from '../lib/types';
import { Empty, Head, Money, Pill } from '../components/ui';

export default function Payments() {
  const { session, official, api, run, toast } = useApp();
  const me = session!.member, soc = session!.society;
  const canReview = me.role === 'treasurer' || me.role === 'chair';
  const [d] = useLoad(async a => {
    const [contributions, repayments, members, loans] = await Promise.all([a.contributions(), a.repayments(), a.members(), a.loans()]);
    return { contributions, repayments, members, loans };
  }, null);

  const months = Array.from({ length: 6 }, (_, i) => { const x = new Date(); x.setDate(1); x.setMonth(x.getMonth() - 3 + i); return x; });
  const [period, setPeriod] = useState(firstOfMonth());
  const [amount, setAmount] = useState(String(soc.monthly_subscription_cents / 100));
  const [method, setMethod] = useState<Contribution['method']>('eft');
  const [reference, setReference] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [view, setView] = useState<'queue' | 'all'>('queue');

  if (!d) return <Empty>Loading…</Empty>;
  const name = (id: string) => d.members.find(m => m.id === id)?.full_name ?? '—';
  const mine = d.contributions.filter(c => c.member_id === me.id);
  const queue = d.contributions.filter(c => c.status === 'pending');
  const repQueue = d.repayments.filter(r => r.status === 'pending');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await run(() => api.submitContribution({ period, amount_cents: toCents(amount), method, reference, file }), 'Payment submitted — the treasurer will confirm it.');
    if (ok) { setReference(''); setFile(null); }
  }
  const proof = async (path: string | null) => {
    if (!path) return;
    const url = await api.proofUrl(path);
    if (url) window.open(url, '_blank'); else toast('Demo mode: proof files are not stored.');
  };

  return (
    <div className="stack">
      <Head title="Payments" sub={`Monthly subscription ${rands(soc.monthly_subscription_cents)}. Pay into the stokvel account, then record it here with your proof of payment.`} />

      {official && (
        <div className="card">
          <div className="card-h">
            <h2>{view === 'queue' ? `To confirm (${queue.length + repQueue.length})` : 'All payments'}</h2>
            <div className="tabs"><button className={view === 'queue' ? 'on' : ''} onClick={() => setView('queue')}>Waiting</button><button className={view === 'all' ? 'on' : ''} onClick={() => setView('all')}>All</button></div>
          </div>
          {!canReview && view === 'queue' && <p className="small muted">Only the treasurer or the chairperson can confirm payments.</p>}
          <div className="tbl-wrap"><table>
            <thead><tr><th>Member</th><th>For</th><th>Method / reference</th><th>Submitted</th><th className="r">Amount</th><th>{view === 'queue' ? 'Action' : 'Status'}</th></tr></thead>
            <tbody>
              {(view === 'queue' ? queue : d.contributions).map(c => (
                <tr key={c.id}>
                  <td><b>{name(c.member_id)}</b></td>
                  <td>Subscription {monthLabel(new Date(c.period + 'T00:00'))}</td>
                  <td className="small">{c.method.toUpperCase()} · {c.reference || '—'} {c.proof_path && <button className="btn sm" onClick={() => proof(c.proof_path)}><FileText size={13} /> Proof</button>}</td>
                  <td className="small muted">{shortDate(c.submitted_at)}</td>
                  <td className="r"><Money c={c.amount_cents} /></td>
                  <td>{view === 'all' ? <Pill s={c.status} /> : canReview && (
                    c.member_id === me.id ? <span className="small muted">Your own — another official confirms</span> :
                    <div className="btns">
                      <button className="btn sm primary" onClick={() => run(() => api.reviewContribution(c.id, true), `Confirmed and posted to the ledger. ${name(c.member_id)} gets a WhatsApp message.`)}><Check size={13} /> Confirm</button>
                      <input className="inp" style={{ padding: '4px 8px', width: 120 }} placeholder="Reject reason" value={notes[c.id] ?? ''} onChange={e => setNotes({ ...notes, [c.id]: e.target.value })} />
                      <button className="btn sm danger" onClick={() => run(() => api.reviewContribution(c.id, false, notes[c.id]), 'Payment rejected.')}><X size={13} /></button>
                    </div>)}
                  </td>
                </tr>
              ))}
              {view === 'queue' && repQueue.map(r => (
                <tr key={r.id}>
                  <td><b>{name(r.member_id)}</b></td>
                  <td>Loan repayment <span className="small muted">({rands(r.principal_cents)} capital + {rands(r.interest_cents)} interest)</span></td>
                  <td className="small">{r.reference || '—'}</td>
                  <td className="small muted">{shortDate(r.submitted_at)}</td>
                  <td className="r"><Money c={r.principal_cents + r.interest_cents} /></td>
                  <td>{canReview && (r.member_id === me.id ? <span className="small muted">Your own</span> :
                    <div className="btns">
                      <button className="btn sm primary" onClick={() => run(() => api.reviewRepayment(r.id, true), 'Repayment confirmed and posted.')}><Check size={13} /> Confirm</button>
                      <button className="btn sm danger" onClick={() => run(() => api.reviewRepayment(r.id, false), 'Repayment rejected.')}><X size={13} /></button>
                    </div>)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          {view === 'queue' && !queue.length && !repQueue.length && <Empty>Nothing waiting. 🎉</Empty>}
        </div>
      )}

      <div className="grid g3">
        <form className="card form" onSubmit={submit}>
          <h2>Record my payment</h2>
          <div className="field"><label>Month paid for</label>
            <select value={period} onChange={e => setPeriod(e.target.value)}>{months.map(x => <option key={firstOfMonth(x)} value={firstOfMonth(x)}>{monthLabel(x)}</option>)}</select></div>
          <div className="field"><label>Amount (R)</label><input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} required /></div>
          <div className="field"><label>How did you pay?</label>
            <select value={method} onChange={e => setMethod(e.target.value as Contribution['method'])}>
              <option value="eft">EFT / bank transfer</option><option value="cash">Cash deposit</option><option value="card">Card</option><option value="debit_order">Debit order</option></select></div>
          <div className="field"><label>Bank reference</label><input value={reference} onChange={e => setReference(e.target.value)} placeholder="e.g. SUB SIPHO DEC" /></div>
          <div className="field"><label>Proof of payment (PDF or photo)</label>
            <label className="btn" style={{ justifyContent: 'center' }}><Upload size={15} /> {file ? file.name : 'Choose file'}
              <input type="file" accept="image/*,.pdf" hidden onChange={e => setFile(e.target.files?.[0] ?? null)} /></label></div>
          <button className="btn primary">Submit for confirmation</button>
        </form>
        <div className="card span2">
          <div className="card-h"><h2>My payment history</h2></div>
          <div className="tbl-wrap"><table>
            <thead><tr><th>Month</th><th>Reference</th><th>Submitted</th><th className="r">Amount</th><th>Status</th></tr></thead>
            <tbody>{mine.map(c => (
              <tr key={c.id}><td>{monthLabel(new Date(c.period + 'T00:00'))}</td><td className="small">{c.reference || '—'}</td>
                <td className="small muted">{shortDate(c.submitted_at)}</td><td className="r"><Money c={c.amount_cents} /></td>
                <td><Pill s={c.status} />{c.review_note && <div className="small muted">{c.review_note}</div>}</td></tr>))}</tbody>
          </table></div>
          {!mine.length && <Empty>No payments recorded yet.</Empty>}
        </div>
      </div>
    </div>
  );
}
