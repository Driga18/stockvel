// WhatsApp webhook: Meta calls this when a member messages the stokvel number.
// Commands: BALANCE, LEDGER, STATEMENT, HELP.
// Deploy:  supabase functions deploy whatsapp-webhook --no-verify-jwt
// Meta → WhatsApp → Configuration → Callback URL: https://<project>.supabase.co/functions/v1/whatsapp-webhook
import { admin, env, rands, sendText } from '../_shared/whatsapp.ts';

const HELP = 'StokvelHub commands:\n• BALANCE – society balance, your savings and loan\n• LEDGER – last 5 ledger entries and the latest fingerprint\n• STATEMENT – your payments this year\n• HELP – this list';
const LABEL: Record<string, string> = { subscription: 'Subscription', interest: 'Loan interest', principal_repayment: 'Loan repayment',
  loan_disbursement: 'Loan paid out', expense: 'Expense', payout: 'Payout', adjustment: 'Adjustment' };

async function validSignature(raw: string, header: string | null) {
  if (!header?.startsWith('sha256=')) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env('WHATSAPP_APP_SECRET')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)));
  const hex = [...sig].map(b => b.toString(16).padStart(2, '0')).join('');
  const given = header.slice(7);
  if (given.length !== hex.length) return false;
  let diff = 0; for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ given.charCodeAt(i); // constant time
  return diff === 0;
}

async function answer(from: string, text: string) {
  const db = admin();
  const { data: member } = await db.from('members').select('*').eq('phone_e164', '+' + from).eq('status', 'active').maybeSingle();
  if (!member) return 'This number is not registered with a stokvel on StokvelHub. Ask your secretary to add you.';
  const { data: soc } = await db.from('societies').select('name').eq('id', member.society_id).single();
  const cmd = text.trim().toUpperCase().split(/\s+/)[0];
  const year = new Date().getFullYear();
  const yearStart = new Date(year, 0, 1).getTime();

  const { data: head } = await db.from('ledger_entries').select('seq, hash, balance_after_cents').eq('society_id', member.society_id)
    .order('seq', { ascending: false }).limit(1).maybeSingle();

  if (cmd === 'BALANCE') {
    const { data: subs } = await db.from('ledger_entries').select('amount_cents').eq('member_id', member.id).eq('entry_type', 'subscription').gte('posted_ms', yearStart);
    const saved = (subs ?? []).reduce((s, r) => s + Number(r.amount_cents), 0);
    const { data: loans } = await db.from('loans').select('id, principal_cents, interest_pct, term_months').eq('member_id', member.id).eq('status', 'disbursed');
    let owing = 0;
    for (const l of loans ?? []) {
      const { data: reps } = await db.from('loan_repayments').select('principal_cents, interest_cents').eq('loan_id', l.id).eq('status', 'confirmed');
      const interest = Math.round(Number(l.principal_cents) * Number(l.interest_pct) / 100 * l.term_months);
      const paid = (reps ?? []).reduce((s, r) => s + Number(r.principal_cents) + Number(r.interest_cents), 0);
      owing += Number(l.principal_cents) + interest - paid;
    }
    return `${soc?.name}\nSociety balance: ${rands(Number(head?.balance_after_cents ?? 0))}\nYour savings ${year}: ${rands(saved)}\nYour loan still owing: ${rands(owing)}`;
  }
  if (cmd === 'LEDGER') {
    const { data: rows } = await db.from('ledger_entries').select('seq, entry_type, direction, amount_cents, member_name, posted_ms')
      .eq('society_id', member.society_id).order('seq', { ascending: false }).limit(5);
    const lines = (rows ?? []).map(r => `#${r.seq} ${new Date(r.posted_ms).toISOString().slice(0, 10)} ${LABEL[r.entry_type]}${r.member_name ? ' – ' + r.member_name : ''} ${r.direction === 'in' ? '+' : '−'}${rands(Number(r.amount_cents))}`);
    return `${soc?.name} – latest ledger entries\n${lines.join('\n')}\n\nFingerprint #${head?.seq}: ${head?.hash.slice(0, 16)}…\nCompare it with the Shared ledger page in the app.`;
  }
  if (cmd === 'STATEMENT') {
    const { data: cons } = await db.from('contributions').select('period, amount_cents, status').eq('member_id', member.id).gte('period', `${year}-01-01`).order('period');
    const lines = (cons ?? []).map(c => `${c.period.slice(0, 7)}  ${rands(Number(c.amount_cents))}  ${c.status}`);
    return `${member.full_name} – payments ${year}\n${lines.join('\n') || 'No payments yet.'}`;
  }
  return HELP;
}

Deno.serve(async req => {
  const url = new URL(req.url);
  if (req.method === 'GET') { // Meta's one-time verification handshake
    const ok = url.searchParams.get('hub.mode') === 'subscribe' && url.searchParams.get('hub.verify_token') === env('WHATSAPP_VERIFY_TOKEN');
    return ok ? new Response(url.searchParams.get('hub.challenge')) : new Response('Forbidden', { status: 403 });
  }
  const raw = await req.text();
  if (!(await validSignature(raw, req.headers.get('x-hub-signature-256')))) return new Response('Bad signature', { status: 401 });

  const body = JSON.parse(raw);
  for (const entry of body.entry ?? []) for (const change of entry.changes ?? []) {
    for (const m of change.value?.messages ?? []) {
      if (m.type !== 'text') { await sendText(m.from, HELP).catch(console.error); continue; }
      try { await sendText(m.from, await answer(m.from, m.text.body)); }
      catch (e) { console.error('reply failed', e); }
    }
  }
  return new Response('ok'); // always 200 quickly, or Meta retries
});
