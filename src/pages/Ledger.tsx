import { useState } from 'react';
import { AlertTriangle, Download, Link2, Megaphone, ShieldCheck, ShieldQuestion, Skull } from 'lucide-react';
import { DEMO, useApp, useLoad } from '../context';
import { ENTRY_LABEL, dateTime, rands, shortDate, toCents } from '../lib/format';
import { verifyChain, type VerifyResult } from '../lib/hash';
import { downloadCsv } from '../lib/csv';
import { Empty, Head, Money, Pill } from '../components/ui';

export default function Ledger() {
  const { session, official, api, run } = useApp();
  const me = session!.member;
  const [d] = useLoad(async a => ({ ledger: await a.ledger(), checkpoints: await a.checkpoints(), members: await a.members() }), null);
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [out, setOut] = useState({ type: 'expense', amount: '', member: '', reference: '' });
  if (!d) return <Empty>Loading…</Empty>;

  const rows = d.ledger.filter(e => (filter === 'all' || e.direction === filter) &&
    (!q || `${e.member_name} ${e.reference} ${ENTRY_LABEL[e.entry_type]} ${e.seq}`.toLowerCase().includes(q.toLowerCase()))).slice().reverse();
  const head = d.ledger.at(-1);
  const cp = d.checkpoints[0];

  async function verify() {
    setChecking(true);
    const [r] = await Promise.all([verifyChain(d!.ledger), new Promise(res => setTimeout(res, 450))]);
    setResult(r); setChecking(false);
    if (!r.ok) setTimeout(() => document.getElementById(`seq-${r.firstBadSeq}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
  }
  const shareText = head ? `StokvelHub ledger check (${session!.society.name}): entry #${head.seq}, fingerprint ${head.hash.slice(0, 16)}…, balance ${rands(head.balance_after_cents)}. Compare this with the app.` : '';

  return (
    <div className="stack">
      <Head title="Shared ledger" sub="Every rand in and out, visible to every member. Entries can only be added — never edited or deleted.">
        <button className="btn" onClick={() => downloadCsv('stokvel-ledger.csv', [['#', 'Date', 'Type', 'In/Out', 'Member', 'Reference', 'Amount (R)', 'Balance (R)', 'Previous hash', 'Hash'],
          ...d.ledger.map(e => [e.seq, new Date(e.posted_ms).toISOString(), ENTRY_LABEL[e.entry_type], e.direction, e.member_name, e.reference, (e.amount_cents / 100).toFixed(2), (e.balance_after_cents / 100).toFixed(2), e.prev_hash, e.hash])])}><Download size={15} /> Export CSV</button>
        <button className="btn primary" onClick={verify} disabled={checking}><ShieldCheck size={15} /> {checking ? 'Checking…' : 'Verify the whole chain'}</button>
      </Head>

      <div className="grid g3">
        <div className={`verify span2 ${!result ? 'idle' : result.ok ? 'ok' : 'bad'}`}>
          {!result ? <ShieldQuestion size={26} /> : result.ok ? <ShieldCheck size={26} /> : <AlertTriangle size={26} />}
          <div>
            {!result && <><b>Not checked yet</b>Your browser can recompute every fingerprint itself — you don’t have to trust the server or the officials.</>}
            {result?.ok && <><b>All {result.checked} entries check out</b>Every fingerprint matches and the running balance adds up. Latest fingerprint <span className="mono">{result.headHash.slice(0, 24)}…</span>
              {cp && <div className="small" style={{ marginTop: 4 }}>{cp.hash === d.ledger.find(e => e.seq === cp.seq)?.hash ? '✓' : '✗'} Matches the checkpoint shared on WhatsApp on {shortDate(cp.created_at)} (entry #{cp.seq}).</div>}</>}
            {result && !result.ok && <><b>Problem at entry #{result.firstBadSeq}</b>{result.reason}. This entry or one before it was changed after it was posted. Raise it with the committee and compare with the last WhatsApp checkpoint.</>}
          </div>
        </div>
        <div className="card">
          <div className="card-h"><h3>WhatsApp checkpoint</h3></div>
          {cp ? <p className="small" style={{ marginTop: 0 }}>Last shared {shortDate(cp.created_at)} · entry #{cp.seq}<br /><span className="mono">{cp.hash.slice(0, 32)}…</span></p> : <p className="small muted">None shared yet.</p>}
          <div className="btns">
            <a className="btn sm" href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noreferrer"><Link2 size={13} /> Share now</a>
            {official && <button className="btn sm gold" onClick={() => run(() => api.publishCheckpoint(), 'Checkpoint saved and queued to all members on WhatsApp.')}><Megaphone size={13} /> Send to all members</button>}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-h">
          <h2>{d.ledger.length} entries · balance {rands(head?.balance_after_cents ?? 0)}</h2>
          <div className="btns">
            <input className="inp" placeholder="Search name or reference" value={q} onChange={e => setQ(e.target.value)} />
            <div className="tabs">{['all', 'in', 'out'].map(f => <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{f === 'all' ? 'All' : f === 'in' ? 'Money in' : 'Money out'}</button>)}</div>
          </div>
        </div>
        <div className="tbl-wrap"><table>
          <thead><tr><th>#</th><th>Date</th><th>Entry</th><th>Member</th><th className="r">Amount</th><th className="r">Balance</th><th>Fingerprint (links to previous)</th>{DEMO && <th />}</tr></thead>
          <tbody>{rows.slice(0, 300).map(e => (
            <tr key={e.seq} id={`seq-${e.seq}`} className={result && !result.ok && result.firstBadSeq === e.seq ? 'bad' : ''}>
              <td className="num muted">{e.seq}</td>
              <td className="small">{dateTime(e.posted_ms)}</td>
              <td><Pill s={e.direction} /> {ENTRY_LABEL[e.entry_type]}<div className="small muted">{e.reference}</div></td>
              <td>{e.member_name ?? <span className="muted">Society</span>}</td>
              <td className="r"><Money c={e.amount_cents} dir={e.direction} /></td>
              <td className="r num">{rands(e.balance_after_cents)}</td>
              <td><span className="hash link-chain" title={`hash ${e.hash}\nprevious ${e.prev_hash}`}>{e.hash.slice(0, 10)} ← {e.prev_hash.slice(0, 6)}</span></td>
              {DEMO && <td><button className="btn sm danger" title="Demo: change this amount directly in the database, as a dishonest insider might" onClick={() => { api.tamper!(e.seq); setResult(null); }}><Skull size={12} /></button></td>}
            </tr>))}</tbody>
        </table></div>
        {DEMO && <p className="small muted" style={{ marginTop: 24 }}><Skull size={12} /> Demo only: the skull button secretly adds R500 to an entry, the way someone with database access might. Then press “Verify the whole chain” and watch it get caught. (On the real system the database refuses edits outright.)</p>}
      </div>

      {me.role === 'treasurer' && (
        <form className="card form cols" onSubmit={e => { e.preventDefault(); run(() => api.recordOutflow(out.type as 'expense', toCents(out.amount), out.member || null, out.reference), 'Posted to the ledger.').then(ok => ok && setOut({ ...out, amount: '', reference: '' })); }}>
          <h2 style={{ gridColumn: '1/-1' }}>Record money going out (treasurer)</h2>
          <div className="field"><label>Type</label><select value={out.type} onChange={e => setOut({ ...out, type: e.target.value })}><option value="expense">Expense (bank charges, meeting costs)</option><option value="payout">Payout to a member (e.g. year-end share)</option><option value="adjustment">Correction of an earlier entry</option></select></div>
          <div className="field"><label>Amount (R)</label><input required value={out.amount} onChange={e => setOut({ ...out, amount: e.target.value })} /></div>
          <div className="field"><label>Member (if any)</label><select value={out.member} onChange={e => setOut({ ...out, member: e.target.value })}><option value="">— Society —</option>{d.members.map(m => <option key={m.id} value={m.id}>{m.full_name}</option>)}</select></div>
          <div className="field"><label>Description (everyone will see this)</label><input required value={out.reference} onChange={e => setOut({ ...out, reference: e.target.value })} /></div>
          <div><button className="btn primary">Post entry</button></div>
        </form>
      )}
    </div>
  );
}
