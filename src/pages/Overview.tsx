import { Link } from 'react-router-dom';
import { CalendarCheck, HandCoins, ShieldCheck, Users, Wallet } from 'lucide-react';
import { useApp, useLoad } from '../context';
import { firstOfMonth, monthLabel, rands } from '../lib/format';
import { balanceOf, inMonth, loanPosition, loansOutstanding, sumBy } from '../lib/stats';
import { Empty, Head, LedgerRow, Pill, Stat } from '../components/ui';

export default function Overview() {
  const { session, official } = useApp();
  const me = session!.member, soc = session!.society;
  const [d] = useLoad(async a => {
    const [ledger, members, contributions, loans, repayments] = await Promise.all([a.ledger(), a.members(), a.contributions(), a.loans(), a.repayments()]);
    return { ledger, members, contributions, loans, repayments };
  }, null);
  if (!d) return <Empty>Loading…</Empty>;

  const now = new Date(), y = now.getFullYear(), m = now.getMonth();
  const thisMonth = d.ledger.filter(e => inMonth(e, y, m));
  const active = d.members.filter(x => x.status === 'active').length;
  const myCons = d.contributions.filter(c => c.member_id === me.id);
  const myYear = myCons.filter(c => c.status === 'confirmed' && c.period.startsWith(String(y))).reduce((s, c) => s + c.amount_cents, 0);
  const current = myCons.find(c => c.period === firstOfMonth());
  const myLoan = d.loans.find(l => l.member_id === me.id && ['requested', 'approved', 'disbursed'].includes(l.status));
  const pos = myLoan && loanPosition(myLoan, d.repayments);
  const waiting = official ? {
    payments: d.contributions.filter(c => c.status === 'pending' && c.member_id !== me.id).length + d.repayments.filter(r => r.status === 'pending' && r.member_id !== me.id).length,
    approvals: d.loans.filter(l => l.status === 'requested').length,
    payouts: d.loans.filter(l => l.status === 'approved').length,
  } : null;

  return (
    <div className="stack">
      <Head title={`Sawubona, ${me.full_name.split(' ')[0]}`} sub={`${soc.name} · ${monthLabel(now)}`}>
        <Link to="/payments" className="btn primary"><Wallet size={16} /> Record a payment</Link>
        <Link to="/loans" className="btn"><HandCoins size={16} /> Apply for a loan</Link>
      </Head>

      <div className="grid g3">
        <div className="hero span2">
          <div className="lbl">Society balance (from the shared ledger)</div>
          <div className="big num">{rands(balanceOf(d.ledger))}</div>
          <div className="small" style={{ opacity: .75 }}>{d.ledger.length} entries · latest fingerprint <span className="mono">{d.ledger.at(-1)?.hash.slice(0, 16)}…</span></div>
          <div className="row">
            <div><b className="num">{rands(sumBy(thisMonth, ['subscription']))}</b><span>Collected this month</span></div>
            <div><b className="num">{rands(loansOutstanding(d.ledger))}</b><span>Loans out with members</span></div>
            <div><b className="num">{rands(sumBy(d.ledger.filter(e => new Date(e.posted_ms).getFullYear() === y), ['interest']))}</b><span>Interest earned {y}</span></div>
            <div><b>{active}</b><span>Active members</span></div>
          </div>
        </div>
        <Stat tone="dark" icon={<CalendarCheck size={15} />} label={`My ${monthLabel(now)} subscription`}
          value={current ? <Pill s={current.status} /> : <span style={{ color: 'var(--gold)' }}>Due</span>}
          sub={<>
            {current ? `${rands(current.amount_cents)} submitted` : `${rands(soc.monthly_subscription_cents)} — pay and upload your proof`}
            <div style={{ marginTop: 18, color: '#a9c2b5' }}>Last 6 months</div>
            <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>{Array.from({ length: 6 }, (_, i) => {
              const x = new Date(y, m - 5 + i, 1); const c = myCons.find(k => k.period === firstOfMonth(x));
              const bg = c?.status === 'confirmed' ? 'var(--gold)' : c?.status === 'pending' ? '#8a7a45' : 'var(--green-800)';
              return <div key={i} title={`${monthLabel(x)}: ${c?.status ?? 'not paid'}`} style={{ flex: 1, textAlign: 'center' }}>
                <div style={{ height: 28, borderRadius: 6, background: bg, border: '1px solid var(--green-700)' }} />
                <div style={{ fontSize: 11, marginTop: 4 }}>{monthLabel(x).slice(0, 3)}</div></div>; })}</div>
            {!current && <Link to="/payments" className="btn gold sm" style={{ marginTop: 14 }}>Pay now</Link>}
          </>} />
      </div>

      <div className="grid g3">
        <Stat icon={<Wallet size={15} />} label={`My savings ${y}`} value={rands(myYear)} sub={`${myCons.filter(c => c.status === 'confirmed' && c.period.startsWith(String(y))).length} confirmed payments`} />
        <Stat icon={<HandCoins size={15} />} label="My loan" value={pos ? rands(pos.owingPrincipal + pos.owingInterest) : 'None'}
          sub={myLoan ? <>Status <Pill s={myLoan.status} />{myLoan.due_date && <> · due {myLoan.due_date}</>}</> : `Borrow up to ${rands(soc.max_loan_cents)} at ${soc.loan_interest_pct}% a month`} />
        <Stat icon={<Users size={15} />} label="Year-end share (estimate)" value={rands(Math.round(balanceOf(d.ledger) / Math.max(active, 1)))} sub="Today’s balance split equally — see Reports for the projection" />
      </div>

      <div className="grid g3">
        <div className="card span2">
          <div className="card-h"><h2>Latest on the shared ledger</h2><Link to="/ledger" className="btn sm"><ShieldCheck size={14} /> Verify the chain</Link></div>
          {d.ledger.slice(-7).reverse().map(e => <LedgerRow key={e.seq} e={e} />)}
          {!d.ledger.length && <Empty>No entries yet.</Empty>}
        </div>
        {waiting ? (
          <div className="card">
            <div className="card-h"><h2>Waiting for officials</h2></div>
            <Waiting n={waiting.payments} label="Payments to confirm" to="/payments" />
            <Waiting n={waiting.approvals} label="Loans to approve (chair / secretary)" to="/loans" />
            <Waiting n={waiting.payouts} label="Approved loans to pay out (treasurer)" to="/loans" />
            <p className="small muted">Two-person rule: you can’t confirm your own payment, and the person who approves a loan can’t pay it out.</p>
          </div>
        ) : (
          <div className="card">
            <div className="card-h"><h2>How your money is protected</h2></div>
            <p className="small">Every payment, loan and payout lands on one ledger that every member can read. Each entry is sealed with a fingerprint of the entry before it, so nobody — not even an official — can quietly change history.</p>
            <p className="small">Once a month the latest fingerprint is posted to the WhatsApp group. If the app ever shows something different, the books were changed.</p>
            <Link to="/ledger" className="btn sm">Check it yourself</Link>
          </div>
        )}
      </div>
    </div>
  );
}

const Waiting = ({ n, label, to }: { n: number; label: string; to: string }) => (
  <Link to={to} className="list-item" style={{ textDecoration: 'none', color: 'inherit' }}>
    <div className="avatar" style={n ? { background: 'var(--gold)', color: 'var(--green-900)' } : {}}>{n}</div>
    <div className="grow">{label}</div>
  </Link>
);
