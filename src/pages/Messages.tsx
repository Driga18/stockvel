import { useApp, useLoad } from '../context';
import { renderTemplate } from '../lib/templates';
import { dateTime } from '../lib/format';
import { Empty, Head, Pill } from '../components/ui';

export default function Messages() {
  const { api } = useApp();
  const [d] = useLoad(async a => ({ out: await a.notifications(), members: await a.members() }), null);
  if (!d) return <Empty>Loading…</Empty>;
  const to = (id: string | null) => id ? d.members.find(m => m.id === id)?.full_name ?? '—' : 'All members (opted in)';
  return (
    <div className="stack">
      <Head title="WhatsApp messages" sub="Every message the bot sends. Members only receive messages if they switched WhatsApp on in their profile." />
      <div className="grid g2">
        <div className="card">
          <div className="card-h"><h2>Latest messages</h2>{api.demo && <span className="small muted">Demo: shown as sent</span>}</div>
          <div style={{ maxHeight: 640, overflowY: 'auto', paddingRight: 6 }}>{d.out.slice(0, 40).map(o => (
            <div key={o.id} style={{ marginBottom: 10 }}>
              <div className="small" style={{ marginBottom: 4 }}><b>{to(o.member_id)}</b> · <span className="muted">{o.template}</span> <Pill s={o.status} /></div>
              <div className="wa">{renderTemplate(o.template, o.params)}<div className="meta"><span>{o.last_error}</span><span>{dateTime(o.created_at)}</span></div></div>
            </div>))}</div>
          {!d.out.length && <Empty>No messages yet.</Empty>}
        </div>
        <div className="card">
          <div className="card-h"><h2>Members can also ask the bot</h2></div>
          <p className="small">Members send these words to the stokvel’s WhatsApp number:</p>
          {[['BALANCE', 'Society balance, my savings this year and what I owe on my loan.'], ['LEDGER', 'The last 5 ledger entries and the latest fingerprint, to compare with the app.'],
            ['STATEMENT', 'My payments for the year.'], ['HELP', 'The list of commands.']].map(([k, v]) => (
            <div className="list-item" key={k}><span className="pill active mono">{k}</span><span className="grow small">{v}</span></div>))}
          <p className="small muted">The bot only answers numbers that belong to a registered member.</p>
        </div>
      </div>
    </div>
  );
}
