import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowDownLeft, ArrowUpRight, Download, HandCoins, Landmark, Percent, Printer, Wallet } from 'lucide-react';
import { useApp, useLoad } from '../context';
import { monthLabel, monthName, rands } from '../lib/format';
import { balanceOf, inMonth, loansOutstanding, sumBy } from '../lib/stats';
import { downloadCsv } from '../lib/csv';
import { Empty, Head, Stat } from '../components/ui';
import type { LedgerEntry } from '../lib/types';

export default function Reports() {
  const { session } = useApp();
  const [d] = useLoad(async a => ({ ledger: await a.ledger(), members: await a.members() }), null);
  const now = new Date();
  const [y, setY] = useState(now.getFullYear());
  const [m, setM] = useState(now.getMonth());
  if (!d) return <Empty>Loading…</Empty>;

  const years = [...new Set(d.ledger.map(e => new Date(e.posted_ms).getFullYear()).concat(now.getFullYear()))].sort();
  const month = d.ledger.filter(e => inMonth(e, y, m));
  const upTo = (yy: number, mm: number) => d.ledger.filter(e => e.posted_ms < new Date(yy, mm + 1, 1).getTime());
  const closing = balanceOf(upTo(y, m));
  const opening = balanceOf(upTo(y, m - 1));
  const series = Array.from({ length: 12 }, (_, i) => {
    const es = d.ledger.filter(e => inMonth(e, y, i));
    return { month: monthName(i).slice(0, 3), Subscriptions: sumBy(es, ['subscription']) / 100, Interest: sumBy(es, ['interest']) / 100, _n: es.length };
  });
  const ytd = d.ledger.filter(e => { const t = new Date(e.posted_ms); return t.getFullYear() === y && t.getMonth() <= m; });

  // Year-end projection: what the pot could be at share-out if the pattern so far continues.
  const active = d.members.filter(x => x.status === 'active').length || 1;
  const monthsWithData = series.filter((s, i) => s._n && i <= m).length || 1;
  const avgSubs = sumBy(ytd, ['subscription']) / monthsWithData;
  const avgInterest = sumBy(ytd, ['interest']) / monthsWithData;
  const left = 11 - m;
  const outNow = loansOutstanding(upTo(y, m));
  const projected = closing + outNow + Math.round(left * (avgSubs + avgInterest));

  const csv = () => downloadCsv(`stokvel-report-${y}-${String(m + 1).padStart(2, '0')}.csv`, [
    ['Report', `${session!.society.name} — ${monthName(m)} ${y}`], [],
    ['Opening balance', (opening / 100).toFixed(2)], ['Subscriptions', (sumBy(month, ['subscription']) / 100).toFixed(2)],
    ['Interest earned', (sumBy(month, ['interest']) / 100).toFixed(2)], ['Loan capital repaid', (sumBy(month, ['principal_repayment']) / 100).toFixed(2)],
    ['Loans paid out', (sumBy(month, ['loan_disbursement']) / 100).toFixed(2)], ['Expenses and payouts', (sumBy(month, ['expense', 'payout', 'adjustment']) / 100).toFixed(2)],
    ['Closing balance', (closing / 100).toFixed(2)], [],
    ['#', 'Date', 'Type', 'Direction', 'Member', 'Reference', 'Amount', 'Balance', 'Hash'],
    ...month.map((e: LedgerEntry) => [e.seq, new Date(e.posted_ms).toISOString().slice(0, 10), e.entry_type, e.direction, e.member_name, e.reference, (e.amount_cents / 100).toFixed(2), (e.balance_after_cents / 100).toFixed(2), e.hash]),
  ]);

  return (
    <div className="stack">
      <Head title="Reports" sub={`${session!.society.name} · ${monthName(m)} ${y} · built only from the shared ledger`}>
        <select className="inp" value={m} onChange={e => setM(Number(e.target.value))}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i}>{monthName(i)}</option>)}</select>
        <select className="inp" value={y} onChange={e => setY(Number(e.target.value))}>{years.map(x => <option key={x}>{x}</option>)}</select>
        <button className="btn" onClick={csv}><Download size={15} /> CSV</button>
        <button className="btn primary" onClick={() => window.print()}><Printer size={15} /> PDF</button>
      </Head>

      <div className="grid g5">
        <Stat tone="gold" icon={<Wallet size={15} />} label="Subscriptions" value={rands(sumBy(month, ['subscription']))} sub={`${month.filter(e => e.entry_type === 'subscription').length} of ${active} members paid`} />
        <Stat icon={<Percent size={15} />} label="Interest earned" value={rands(sumBy(month, ['interest']))} sub="From loan repayments" />
        <Stat icon={<ArrowUpRight size={15} />} label="Loans paid out" value={rands(sumBy(month, ['loan_disbursement']))} sub={`${month.filter(e => e.entry_type === 'loan_disbursement').length} loans`} />
        <Stat icon={<ArrowDownLeft size={15} />} label="Capital repaid" value={rands(sumBy(month, ['principal_repayment']))} sub={`Other out ${rands(sumBy(month, ['expense', 'payout', 'adjustment']))}`} />
        <Stat tone="dark" icon={<Landmark size={15} />} label="Month-end balance" value={rands(closing)} sub={`Opened at ${rands(opening)}`} />
      </div>

      <div className="grid g3">
        <div className="card span2">
          <div className="card-h"><h2>Subscriptions vs interest, {y}</h2>
            <span className="small muted">Year to date: {rands(sumBy(ytd, ['subscription']))} saved · {rands(sumBy(ytd, ['interest']))} interest</span></div>
          <div style={{ height: 290 }}>
            <ResponsiveContainer>
              <BarChart data={series} margin={{ top: 6, right: 6, left: 0, bottom: 0 }} barGap={2}>
                <CartesianGrid vertical={false} stroke="#ece8de" />
                <XAxis dataKey="month" tickLine={false} axisLine={false} fontSize={12} />
                <YAxis tickLine={false} axisLine={false} fontSize={12} width={64} tickFormatter={v => `R${(v / 1000).toLocaleString('en-ZA')}k`} />
                <Tooltip formatter={(v: number) => rands(v * 100)} cursor={{ fill: '#f4f1e8' }} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} formatter={v => <span style={{ color: '#1d2420' }}>{v}</span>} />
                <Bar dataKey="Subscriptions" fill="#15402f" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Interest" fill="#e9c46a" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="card">
          <div className="card-h"><h2>Year-end projection</h2></div>
          <div className="hero" style={{ padding: 18 }}>
            <div className="lbl">Projected pot at December share-out</div>
            <div className="big num" style={{ fontSize: 30 }}>{rands(projected)}</div>
            <div className="small" style={{ position: 'relative', zIndex: 1 }}>≈ <b className="num">{rands(Math.round(projected / active))}</b> per active member ({active})</div>
          </div>
          <div className="small" style={{ marginTop: 14, lineHeight: 1.7 }}>
            <Row k={`Balance end of ${monthName(m)}`} v={closing} />
            <Row k="Loans still out (to be repaid)" v={outNow} />
            <Row k={`${left} more months of subscriptions`} v={Math.round(left * avgSubs)} />
            <Row k="Interest at this year’s pace" v={Math.round(left * avgInterest)} />
          </div>
          <p className="small muted">An estimate, assuming members keep paying and all loans are repaid by year-end.</p>
        </div>
      </div>

      <div className="card">
        <div className="card-h"><h2>Month by month, {y}</h2><HandCoins size={18} className="muted" /></div>
        <div className="tbl-wrap"><table>
          <thead><tr><th>Month</th><th className="r">Subscriptions</th><th className="r">Interest</th><th className="r">Capital repaid</th><th className="r">Loans out</th><th className="r">Other out</th><th className="r">Month-end balance</th></tr></thead>
          <tbody>{series.map((s, i) => { const es = d.ledger.filter(e => inMonth(e, y, i)); if (!es.length) return null;
            return <tr key={i} style={i === m ? { background: 'var(--gold-100)' } : {}}><td>{monthLabel(new Date(y, i, 1))}</td>
              {[['subscription'], ['interest'], ['principal_repayment'], ['loan_disbursement'], ['expense', 'payout', 'adjustment']].map((t, j) => <td key={j} className="r num">{rands(sumBy(es, t))}</td>)}
              <td className="r num"><b>{rands(balanceOf(es))}</b></td></tr>; })}</tbody>
        </table></div>
      </div>
    </div>
  );
}

const Row = ({ k, v }: { k: string; v: number }) => <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}><span className="muted">{k}</span><b className="num">{rands(v)}</b></div>;
