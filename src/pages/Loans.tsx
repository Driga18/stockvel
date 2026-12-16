import { useState } from 'react';
import { Banknote, Check, X } from 'lucide-react';
import { useApp, useLoad } from '../context';
import { loanTotals, rands, shortDate, toCents } from '../lib/format';
import { loanPosition } from '../lib/stats';
import { Empty, Head, Money, Pill } from '../components/ui';
import type { Loan } from '../lib/types';

export default function Loans() {
  const { session, official, api, run } = useApp();
  const me = session!.member, soc = session!.society;
  const [d] = useLoad(async a => {
    const [loans, repayments, members] = await Promise.all([a.loans(), a.repayments(), a.members()]);
    return { loans, repayments, members };
  }, null);
  const [amount, setAmount] = useState('2000');
  const [purpose, setPurpose] = useState('');
  const [pay, setPay] = useState<Record<string, string>>({});
  const [refs, setRefs] = useState<Record<string, string>>({});
  if (!d) return <Empty>Loading…</Empty>;

  const name = (id: string | null) => d.members.find(m => m.id === id)?.full_name ?? '—';
  const mine = d.loans.filter(l => l.member_id === me.id);
  const open = mine.find(l => ['requested', 'approved', 'disbursed'].includes(l.status));
  const principal = toCents(amount || '0');
  const monthlyInterest = Math.round(principal * soc.loan_interest_pct / 100);
  const calc = loanTotals(principal, soc.loan_interest_pct, 2);
  const toApprove = d.loans.filter(l => l.status === 'requested');
  const toPay = d.loans.filter(l => l.status === 'approved');
  const book = d.loans.filter(l => l.status === 'disbursed');

  async function apply(e: React.FormEvent) {
    e.preventDefault();
    await run(() => api.requestLoan({ principal_cents: principal, term_months: 2, purpose }), 'Loan request sent to the chairperson.');
  }
  async function repay(l: Loan) {
    const p = loanPosition(l, d!.repayments);
    const total = toCents(pay[l.id] || '0');
    if (!(total > 0)) return;
    const interest = Math.min(total, p.owingInterest);          // interest first, then capital
    const principal = Math.min(total - interest, p.owingPrincipal);
    await run(() => api.submitRepayment({ loan_id: l.id, principal_cents: principal, interest_cents: interest, reference: refs[l.id] ?? '' }), 'Repayment submitted for confirmation.');
  }

  return (
    <div className="stack">
      <Head title="Loans" sub={`Members may borrow up to ${rands(soc.max_loan_cents)} at ${soc.loan_interest_pct}% interest a month (flat). Interest goes back into the pot and is shared at year-end.`} />

      {official && (
        <div className="grid g2">
          <div className="card">
            <div className="card-h"><h2>Requests to approve</h2><span className="small muted">Chair or secretary</span></div>
            {toApprove.map(l => (
              <div className="list-item" key={l.id}>
                <div className="grow"><b>{name(l.member_id)}</b> · <Money c={l.principal_cents} /> over {l.term_months} months
                  <div className="small muted">{l.purpose || 'No reason given'} · asked {shortDate(l.requested_at)}</div></div>
                {l.member_id === me.id ? <span className="small muted">Your own</span> : (me.role === 'chair' || me.role === 'secretary') && <div className="btns">
                  <button className="btn sm primary" onClick={() => run(() => api.reviewLoan(l.id, true), 'Loan approved. The treasurer can now pay it out.')}><Check size={13} /> Approve</button>
                  <button className="btn sm danger" onClick={() => run(() => api.reviewLoan(l.id, false), 'Loan declined.')}><X size={13} /></button></div>}
              </div>))}
            {!toApprove.length && <Empty>No requests waiting.</Empty>}
          </div>
          <div className="card">
            <div className="card-h"><h2>Approved — ready to pay out</h2><span className="small muted">Treasurer</span></div>
            {toPay.map(l => (
              <div className="list-item" key={l.id}>
                <div className="grow"><b>{name(l.member_id)}</b> · <Money c={l.principal_cents} /><div className="small muted">Approved by {name(l.approved_by)}</div></div>
                {me.role === 'treasurer' && (l.approved_by === me.id || l.member_id === me.id ? <span className="small muted">Needs another official</span> :
                  <button className="btn sm gold" onClick={() => run(() => api.disburseLoan(l.id), 'Paid out and posted to the ledger.')}><Banknote size={13} /> Mark as paid out</button>)}
              </div>))}
            {!toPay.length && <Empty>Nothing to pay out.</Empty>}
          </div>
        </div>
      )}

      <div className="grid g3">
        <form className="card form" onSubmit={apply}>
          <h2>Apply for a loan</h2>
          {open ? <p className="small muted">You already have an open loan ({open.status}). Settle it before applying again.</p> : <>
            <div className="field"><label>Amount (R)</label><input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} required /></div>
            <div className="field"><label>Repayment term</label><input value="2 months" readOnly /></div>
            <div className="field"><label>What is it for?</label><input value={purpose} onChange={e => setPurpose(e.target.value)} placeholder="e.g. School fees" /></div>
            <div className="wa" style={{ background: 'var(--gold-100)', borderColor: '#f0dfaa' }}>
                Month 1: interest only <b className="num">{rands(monthlyInterest)}</b><br />
                Month 2: principal + interest <b className="num">{rands(principal + monthlyInterest)}</b><br />
                Total interest <b className="num">{rands(calc.interest)}</b> · total repayment <b className="num">{rands(calc.total)}</b>
            </div>
            <button className="btn primary">Send request</button></>}
        </form>

        <div className="card span2">
          <div className="card-h"><h2>My loans</h2></div>
          {mine.map(l => {
            const p = loanPosition(l, d.repayments);
            const owed = p.owingPrincipal + p.owingInterest;
            return (
              <div key={l.id} className="list-item" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
                <div className="grow" style={{ minWidth: 260 }}>
                  <b className="num">{rands(l.principal_cents)}</b> · {l.purpose || 'Loan'} <Pill s={l.status} />
                  <div className="small muted">{l.term_months} months at {l.interest_pct}% · interest {rands(p.interest)}{l.due_date && <> · due {shortDate(l.due_date)}</>}</div>
                  {l.status === 'disbursed' && <>
                    <div className="progress" style={{ margin: '10px 0 4px' }}><div style={{ width: `${Math.min(100, ((p.paidPrincipal + p.paidInterest) / (l.principal_cents + p.interest)) * 100)}%` }} /></div>
                    <div className="small">Paid {rands(p.paidPrincipal + p.paidInterest)} · still owing <b>{rands(owed)}</b> ({rands(p.owingInterest)} interest, {rands(p.owingPrincipal)} capital){p.pending.length > 0 && <> · <span className="muted">{p.pending.length} repayment waiting for confirmation</span></>}</div>
                  </>}
                </div>
                {l.status === 'disbursed' && owed > 0 && (
                  <div className="btns">
                    <input className="inp" style={{ width: 110 }} placeholder="Amount R" value={pay[l.id] ?? ''} onChange={e => setPay({ ...pay, [l.id]: e.target.value })} />
                    <input className="inp" style={{ width: 120 }} placeholder="Reference" value={refs[l.id] ?? ''} onChange={e => setRefs({ ...refs, [l.id]: e.target.value })} />
                    <button className="btn sm primary" onClick={() => repay(l)}>Record repayment</button>
                  </div>)}
              </div>);
          })}
          {!mine.length && <Empty>You have not taken a loan yet.</Empty>}
        </div>
      </div>

      {official && (
        <div className="card">
          <div className="card-h"><h2>Loan book — money out with members</h2><span className="small muted">{book.length} active loans</span></div>
          <div className="tbl-wrap"><table>
            <thead><tr><th>Member</th><th>Purpose</th><th>Paid out</th><th>Due</th><th className="r">Capital owing</th><th className="r">Interest owing</th></tr></thead>
            <tbody>{book.map(l => { const p = loanPosition(l, d.repayments); const late = l.due_date && new Date(l.due_date) < new Date();
              return <tr key={l.id} className={late ? 'bad' : ''}><td><b>{name(l.member_id)}</b></td><td>{l.purpose}</td><td className="small">{l.disbursed_at && shortDate(l.disbursed_at)}</td>
                <td className="small">{l.due_date}{late && ' · overdue'}</td><td className="r"><Money c={p.owingPrincipal} /></td><td className="r"><Money c={p.owingInterest} /></td></tr>; })}</tbody>
          </table></div>
          {!book.length && <Empty>No loans out.</Empty>}
        </div>
      )}
    </div>
  );
}
