import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';
import type { LedgerEntry } from '../lib/types';
import { ENTRY_LABEL, dateTime, rands } from '../lib/format';

export const Pill = ({ s }: { s: string }) => <span className={`pill ${s}`}>{s.replace('_', ' ')}</span>;
export const Money = ({ c, dir }: { c: number; dir?: 'in' | 'out' }) =>
  <span className={`num ${dir === 'in' ? 'amt-in' : dir === 'out' ? 'amt-out' : ''}`}>{dir === 'out' ? '−' : dir === 'in' ? '+' : ''}{rands(c)}</span>;
export const Stat = ({ label, value, sub, icon, tone }: { label: string; value: ReactNode; sub?: ReactNode; icon?: ReactNode; tone?: 'gold' | 'dark' }) => (
  <div className={`stat ${tone ?? ''}`}><div className="lbl">{icon}{label}</div><div className="val num">{value}</div>{sub && <div className="sub">{sub}</div>}</div>
);
export const Empty = ({ children }: { children: ReactNode }) => <div className="empty">{children}</div>;
export const Head = ({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) => (
  <div className="head"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>{children && <div className="btns no-print">{children}</div>}</div>
);
export const LedgerRow = ({ e }: { e: LedgerEntry }) => (
  <div className="list-item">
    <div className={`icon-circle ${e.direction}`}>{e.direction === 'in' ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}</div>
    <div className="grow"><b>{ENTRY_LABEL[e.entry_type]}</b>{e.member_name && <span className="muted"> · {e.member_name}</span>}
      <div className="small muted">{dateTime(e.posted_ms)} · #{e.seq} <span className="hash">{e.hash.slice(0, 10)}…</span></div></div>
    <Money c={e.amount_cents} dir={e.direction} />
  </div>
);
