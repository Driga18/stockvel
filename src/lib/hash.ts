import type { LedgerEntry } from './types';

export const GENESIS = '0'.repeat(64);

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Must match post_ledger_entry() in the SQL migration exactly.
export function payloadOf(e: Pick<LedgerEntry, 'seq' | 'society_id' | 'entry_type' | 'direction' | 'amount_cents' | 'member_id' | 'reference' | 'posted_ms' | 'balance_after_cents'>) {
  return [e.seq, e.society_id, e.entry_type, e.direction, e.amount_cents, e.member_id ?? '', e.reference ?? '', e.posted_ms, e.balance_after_cents].join('|');
}

export interface VerifyResult { ok: boolean; checked: number; firstBadSeq: number | null; reason?: string; headHash: string; }

/** Recompute every hash in the browser. Anyone can run this — no trust in the server needed. */
export async function verifyChain(entries: LedgerEntry[]): Promise<VerifyResult> {
  const rows = [...entries].sort((a, b) => a.seq - b.seq);
  let prev = GENESIS, balance = 0;
  for (let i = 0; i < rows.length; i++) {
    const e = rows[i];
    const fail = (reason: string): VerifyResult => ({ ok: false, checked: i + 1, firstBadSeq: e.seq, reason, headHash: prev });
    if (e.seq !== i + 1) return fail('Missing or re-ordered entry');
    if (e.prev_hash !== prev) return fail('Link to previous entry is broken');
    const payload = payloadOf(e);
    if (payload !== e.payload) return fail('Entry details were changed after posting');
    if ((await sha256Hex(prev + payload)) !== e.hash) return fail('Its fingerprint no longer matches its contents');
    balance += e.direction === 'in' ? e.amount_cents : -e.amount_cents;
    if (balance !== e.balance_after_cents) return fail('Running balance does not add up');
    prev = e.hash;
  }
  return { ok: true, checked: rows.length, firstBadSeq: null, headHash: prev };
}
