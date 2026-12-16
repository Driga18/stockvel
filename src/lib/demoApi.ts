// In-browser demo backend. Same rules as the SQL (roles, two-person rule, append-only
// hash-chained ledger) so the app can be tried without a Supabase project.
import type { Api, Session } from './api';
import type { Checkpoint, Contribution, EntryType, LedgerEntry, Loan, Member, OutboxMessage, Repayment, Role, Society, TreasurerElection } from './types';
import { GENESIS, payloadOf, sha256Hex } from './hash';
import { rands, monthLabel, loanTotals } from './format';

const SOC: Society = { id: '5d0c1a2e-7b44-4f0e-9a61-3c2b8e7f1d90', name: 'Thusanang Stokvel', monthly_subscription_cents: 100000, loan_interest_pct: 20, max_loan_cents: 1000000 };

const PEOPLE: [string, Role, string][] = [
  ['Nomsa Dlamini', 'chair', '+27821110001'],
  ['Thabo Mokoena', 'treasurer', '+27821110002'],
  ['Lerato Khumalo', 'secretary', '+27821110003'],
  ['Sipho Ndlovu', 'member', '+27821110004'],
  ['Zanele Mthembu', 'member', '+27821110005'],
  ['Kagiso Molefe', 'member', '+27821110006'],
  ['Palesa Nkosi', 'member', '+27821110007'],
  ['Bongani Zulu', 'member', '+27821110008'],
  ['Refilwe Sithole', 'member', '+27821110009'],
  ['Mpho Radebe', 'member', '+27821110010'],
  ['Ayanda Cele', 'member', '+27821110011'],
  ['Lindiwe Mahlangu', 'member', '+27821110012'],
];

let n = 0;
const uid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
function rng(seed: number) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const iso = (ms: number) => new Date(ms).toISOString();
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function createDemoApi(): Api {
  const members: Member[] = [];
  const contributions: Contribution[] = [];
  const loans: Loan[] = [];
  const repayments: Repayment[] = [];
  const ledger: LedgerEntry[] = [];
  const checkpoints: Checkpoint[] = [];
  const outbox: OutboxMessage[] = [];
  const elections: TreasurerElection[] = [];
  const electionCandidates: { election_id: string; candidate_id: string }[] = [];
  const electionVotes: { election_id: string; voter_id: string; candidate_id: string }[] = [];
  const listeners = new Set<() => void>();
  let me: Member;
  let signedIn = true;
  let clock = 0; // ms used for seed postings; 0 = real time

  const byId = (id: string | null) => members.find(m => m.id === id);
  const has = (roles: Role[]) => roles.includes(me.role);
  const fail = (msg: string): never => { throw new Error(msg); };
  const notify = () => listeners.forEach(l => l());

  function queue(member_id: string | null, template: string, params: string[]) {
    const skip = member_id && !byId(member_id)?.whatsapp_opt_in;
    outbox.unshift({ id: outbox.length + 1, member_id, template, params, status: skip ? 'skipped' : 'sent', created_at: iso(clock || Date.now()), last_error: skip ? 'Member has not opted in to WhatsApp' : null });
  }

  async function post(type: EntryType, direction: 'in' | 'out', amount: number, member: string | null, reference: string) {
    const last = ledger[ledger.length - 1];
    const balance = (last?.balance_after_cents ?? 0) + (direction === 'in' ? amount : -amount);
    if (balance < 0) fail('Insufficient society funds for this entry');
    const e = { id: ledger.length + 1, society_id: SOC.id, seq: (last?.seq ?? 0) + 1, entry_type: type, direction, amount_cents: amount,
      member_id: member, member_name: byId(member)?.full_name ?? null, reference, posted_ms: clock || Date.now(),
      balance_after_cents: balance, prev_hash: last?.hash ?? GENESIS } as LedgerEntry;
    e.payload = payloadOf(e);
    e.hash = await sha256Hex(e.prev_hash + e.payload);
    ledger.push(e);
    return e;
  }

  // ---------- seed: the last 12 months of a working stokvel ----------
  const ready = (async () => {
    PEOPLE.forEach(([full_name, role, phone], i) => members.push({
      id: uid(), society_id: SOC.id, user_id: null,
      username: full_name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''),
      full_name, role, phone_e164: phone, status: 'active',
      email: full_name.toLowerCase().replace(' ', '.') + '@example.co.za', whatsapp_opt_in: i !== 6, joined_on: '2025-01-15',
    }));
    const [chair, treasurer] = members;
    const r = rng(7);
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth() - 11, 1);
    const open: { loan: Loan; owing: number; interestOwing: number }[] = [];

    for (let k = 0; k < 12; k++) {
      const m0 = new Date(start.getFullYear(), start.getMonth() + k, 1);
      const isCurrent = k === 11;
      const at = (day: number, h = 10) => new Date(m0.getFullYear(), m0.getMonth(), Math.min(day, isCurrent ? Math.max(now.getDate() - 1, 1) : 28), h, Math.floor(r() * 59)).getTime();
      const period = ymd(m0);

      // subscriptions
      for (const m of members) {
        const late = r() < 0.06;
        const pending = isCurrent && r() < 0.3;
        if (late && !isCurrent) continue;
        clock = at(1 + Math.floor(r() * 6));
        const c: Contribution = { id: uid(), society_id: SOC.id, member_id: m.id, period, amount_cents: SOC.monthly_subscription_cents,
          method: r() < 0.8 ? 'eft' : 'cash', reference: `SUB ${m.full_name.split(' ')[0].toUpperCase()} ${monthLabel(m0).slice(0, 3).toUpperCase()}`,
          proof_path: 'demo/proof.pdf', status: pending ? 'pending' : 'confirmed', submitted_at: iso(clock),
          reviewed_by: pending ? null : (m.id === treasurer.id ? chair.id : treasurer.id), review_note: null };
        contributions.push(c);
        if (!pending) {
          clock += 3_600_000;
          await post('subscription', 'in', c.amount_cents, m.id, `Subscription ${monthLabel(m0)}`);
          queue(m.id, 'payment_confirmed', [rands(c.amount_cents), monthLabel(m0)]);
        }
      }

      // repayments on open loans (interest first, then principal)
      for (const o of [...open]) {
        if (isCurrent && r() < 0.5) continue;
        const interest = o.interestOwing;                                   // interest is paid first
        const principal = Math.min(o.owing, Math.ceil(o.loan.principal_cents / 2 / 100) * 100);
        clock = at(20 + Math.floor(r() * 5), 14);
        const rp: Repayment = { id: uid(), society_id: SOC.id, loan_id: o.loan.id, member_id: o.loan.member_id, principal_cents: principal,
          interest_cents: interest, reference: `LOAN ${o.loan.id.slice(-4)}`, status: isCurrent ? 'pending' : 'confirmed', submitted_at: iso(clock) };
        repayments.push(rp);
        if (isCurrent) continue;
        clock += 3_600_000;
        if (principal) await post('principal_repayment', 'in', principal, o.loan.member_id, `Loan repayment (capital)`);
        if (interest) await post('interest', 'in', interest, o.loan.member_id, `Loan interest`);
        o.owing -= principal; o.interestOwing -= interest;
        queue(o.loan.member_id, 'repayment_confirmed', [rands(principal + interest), rands(o.owing)]);
        if (o.owing === 0 && o.interestOwing === 0) { o.loan.status = 'repaid'; open.splice(open.indexOf(o), 1); }
      }

      // new loans
      const nLoans = isCurrent ? 2 : 1 + Math.floor(r() * 2);
      for (let j = 0; j < nLoans; j++) {
        const borrower = members[3 + Math.floor(r() * 9)];
        if (open.some(o => o.loan.member_id === borrower.id)) continue;
        const principal = (2 + Math.floor(r() * 5)) * 100000;
        clock = at(8 + Math.floor(r() * 6), 9);
        const loan: Loan = { id: uid(), society_id: SOC.id, member_id: borrower.id, principal_cents: principal, interest_pct: SOC.loan_interest_pct,
          term_months: 2, purpose: ['School fees', 'Car repairs', 'Funeral costs', 'Stock for spaza shop', 'Medical bills'][Math.floor(r() * 5)],
          status: 'requested', requested_at: iso(clock), approved_by: null, disbursed_by: null, disbursed_at: null, due_date: null };
        loans.push(loan);
        if (isCurrent && j === 0) continue; // left waiting for the chair
        loan.status = 'approved'; loan.approved_by = chair.id;
        queue(borrower.id, 'loan_approved', [rands(principal)]);
        if (isCurrent) continue; // approved, waiting for the treasurer to pay out
        clock += 86_400_000;
        const due = new Date(clock); due.setMonth(due.getMonth() + loan.term_months);
        loan.status = 'disbursed'; loan.disbursed_by = treasurer.id; loan.disbursed_at = iso(clock); loan.due_date = ymd(due);
        await post('loan_disbursement', 'out', principal, borrower.id, `Loan paid out (${loan.purpose})`);
        queue(borrower.id, 'loan_disbursed', [rands(principal), due.toLocaleDateString('en-ZA', { day: '2-digit', month: 'short', year: 'numeric' })]);
        open.push({ loan, owing: principal, interestOwing: loanTotals(principal, loan.interest_pct, loan.term_months).interest });
      }

      if (k === 5) { clock = at(27, 16); await post('expense', 'out', 45000, null, 'Bank charges and year-planning meeting refreshments'); }
      if (!isCurrent) {
        clock = at(28, 18);
        const head = ledger[ledger.length - 1];
        checkpoints.unshift({ id: checkpoints.length + 1, seq: head.seq, hash: head.hash, created_at: iso(clock) });
        queue(null, 'ledger_checkpoint', [String(head.seq), head.hash.slice(0, 16), rands(head.balance_after_cents)]);
      }
    }
    clock = 0;
    me = members[3]; // start as an ordinary member
  })();

  const sorted = <T,>(xs: T[], key: (x: T) => string) => [...xs].sort((a, b) => key(b).localeCompare(key(a)));
  const mine = <T extends { member_id: string },>(xs: T[]) => has(['treasurer', 'chair', 'secretary']) ? xs : xs.filter(x => x.member_id === me.id);
  const wrap = async <T,>(f: () => T | Promise<T>) => { await ready; const v = await f(); return v; };

  return {
    demo: true,
    session: () => wrap(() => signedIn ? ({ member: me, society: SOC } as Session) : null),
    onPasswordRecovery: () => () => {},
    signIn: async email => {
      signedIn = true;
      me = members.find(m => m.email?.toLowerCase() === email.toLowerCase()) ?? members[3];
    },
    signUp: async () => { fail('Demo mode does not create Supabase accounts'); },
    sendPasswordReset: async () => { fail('Demo mode does not use password reset'); },
    updateAccount: async () => { fail('Demo mode does not manage Supabase accounts'); },
    joinSociety: m => wrap(() => {
      if (SOC.name.toLowerCase() !== m.society_name.trim().toLowerCase()) fail('We could not find a stokvel with that name');
      if (members.some(x => x.email?.toLowerCase() === m.email.trim().toLowerCase())) fail('This e-mail is already registered with the stokvel');
      if (members.some(x => x.username.toLowerCase() === m.username.trim().toLowerCase())) fail('That username is already taken in this stokvel');
      members.push({ ...m, username: m.username.trim().toLowerCase(), email: m.email.trim().toLowerCase(), full_name: m.full_name.trim(), id: uid(), society_id: SOC.id,
        user_id: null, role: 'member', status: 'active', whatsapp_opt_in: false, joined_on: ymd(new Date()) });
    }),
    signOut: async () => { signedIn = false; },
    actAs(id) { me = byId(id)!; },
    tamper(seq) {
      const e = ledger.find(x => x.seq === seq);
      if (e) { e.amount_cents += 50000; e.payload = payloadOf(e); notify(); } // someone "edits" an amount directly in the database
    },

    members: () => wrap(() => [...members].sort((a, b) => a.full_name.localeCompare(b.full_name))),
    addMember: m => wrap(() => {
      if (!has(['chair', 'secretary'])) fail('Only the chair or secretary can add members');
      if (members.some(x => x.username.toLowerCase() === m.username.trim().toLowerCase())) fail('That username is already taken in this stokvel');
      members.push({ ...m, username: m.username.trim().toLowerCase(), id: uid(), society_id: SOC.id, user_id: null, status: 'active', whatsapp_opt_in: false, joined_on: ymd(new Date()) });
    }),
    updateMember: (id, role, status) => wrap(() => {
      if (!has(['chair', 'secretary'])) fail('Only the chair or secretary can manage members');
      const m = byId(id)!; if (m.id === me.id && role !== m.role) fail('You cannot change your own role');
      m.role = role; m.status = status;
    }),
    updateMyProfile: p => wrap(() => { Object.assign(me, p); }),

    treasurerElection: () => wrap(() => [...elections].sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null),
    treasurerCandidates: id => wrap(() => {
      const election = elections.find(e => e.id === id);
      if (!election) fail('Election not found');
      return electionCandidates.filter(c => c.election_id === id).map(c => byId(c.candidate_id)).filter((m): m is Member => !!m && m.status === 'active' && m.role === 'member')
        .map(m => ({ candidate_id: m.id, username: m.username, full_name: m.full_name }));
    }),
    myTreasurerVote: id => wrap(() => electionVotes.find(v => v.election_id === id && v.voter_id === me.id)?.candidate_id ?? null),
    treasurerResults: id => wrap(() => {
      const election = elections.find(e => e.id === id);
      if (!election) return fail('Election not found');
      if (election.status === 'open') fail('Results are available after the election closes');
      return electionCandidates.filter(c => c.election_id === id).map(c => byId(c.candidate_id)).filter((m): m is Member => !!m).map(m => ({
        candidate_id: m.id, username: m.username, full_name: m.full_name,
        votes: electionVotes.filter(v => v.election_id === id && v.candidate_id === m.id).length,
      })).sort((a, b) => b.votes - a.votes || a.full_name.localeCompare(b.full_name));
    }),
    startTreasurerElection: () => wrap(() => {
      if (!has(['chair', 'secretary'])) fail('Only the chair or secretary can start an election');
      if (elections.some(e => e.status === 'open')) fail('A Treasurer election is already open');
      const now = Date.now();
      elections.push({ id: uid(), society_id: SOC.id, started_by: me.id, runoff_of: null, status: 'open', ends_at: iso(now + 7 * 86400000), winner_id: null, created_at: iso(now) });
    }),
    nominateForTreasurer: id => wrap(() => {
      const election = elections.find(e => e.id === id);
      if (!election) return fail('This Treasurer election is not accepting nominations');
      if (election.status !== 'open' || Date.now() >= Date.parse(election.ends_at)) fail('This Treasurer election is not accepting nominations');
      if (election.runoff_of) fail('Runoff candidates are already set');
      if (me.status !== 'active' || me.role !== 'member') fail('Only active members can stand as Treasurer candidates');
      if (!electionCandidates.some(c => c.election_id === id && c.candidate_id === me.id)) electionCandidates.push({ election_id: id, candidate_id: me.id });
    }),
    castTreasurerVote: (id, candidateId) => wrap(() => {
      const election = elections.find(e => e.id === id);
      if (!election) return fail('This Treasurer election is closed');
      if (election.status !== 'open' || Date.now() >= Date.parse(election.ends_at)) fail('This Treasurer election is closed');
      if (me.status !== 'active') fail('Only active members can vote');
      if (!electionCandidates.some(c => c.election_id === id && c.candidate_id === candidateId && byId(candidateId)?.status === 'active' && byId(candidateId)?.role === 'member')) fail('Choose an active nominated candidate');
      if (electionVotes.some(v => v.election_id === id && v.voter_id === me.id)) fail('You have already voted in this election');
      electionVotes.push({ election_id: id, voter_id: me.id, candidate_id: candidateId });
    }),
    closeTreasurerElection: id => wrap(() => {
      const election = elections.find(e => e.id === id);
      if (!election) return fail('This Treasurer election is not open');
      if (election.status !== 'open') fail('This Treasurer election is not open');
      if (!has(['chair', 'secretary'])) fail('Only the chair or secretary can close an election');
      if (Date.now() < Date.parse(election.ends_at)) fail('The election cannot close before its seven-day voting period ends');
      const eligible = electionCandidates.filter(c => c.election_id === id && byId(c.candidate_id)?.status === 'active' && byId(c.candidate_id)?.role === 'member');
      const tallies = eligible.map(c => ({ id: c.candidate_id, votes: electionVotes.filter(v => v.election_id === id && v.candidate_id === c.candidate_id).length }));
      const top = Math.max(0, ...tallies.map(t => t.votes));
      const winners = tallies.filter(t => t.votes === top && top > 0);
      if (!winners.length) { election.status = 'cancelled'; return; }
      if (winners.length > 1) { election.status = 'tied'; return; }
      election.status = 'elected';
      election.winner_id = winners[0].id;
      members.filter(m => m.society_id === SOC.id && m.role === 'treasurer' && m.id !== election.winner_id).forEach(m => { m.role = 'member'; });
      byId(election.winner_id)!.role = 'treasurer';
    }),
    startTreasurerRunoff: id => wrap(() => {
      const previous = elections.find(e => e.id === id);
      if (!previous) return fail('A runoff can only follow a tied Treasurer election');
      if (previous.status !== 'tied') fail('A runoff can only follow a tied Treasurer election');
      if (!has(['chair', 'secretary'])) fail('Only the chair or secretary can start a runoff');
      if (elections.some(e => e.status === 'open')) fail('A Treasurer election is already open');
      const results = electionCandidates.filter(c => c.election_id === id && byId(c.candidate_id)?.status === 'active' && byId(c.candidate_id)?.role === 'member')
        .map(c => ({ candidate_id: c.candidate_id, votes: electionVotes.filter(v => v.election_id === id && v.candidate_id === c.candidate_id).length }));
      const top = Math.max(0, ...results.map(r => r.votes));
      const tied = results.filter(r => r.votes === top && top > 0);
      if (tied.length < 2) fail('A tied election must have at least two eligible candidates for a runoff');
      const now = Date.now();
      const runoff: TreasurerElection = { id: uid(), society_id: SOC.id, started_by: me.id, runoff_of: id, status: 'open', ends_at: iso(now + 7 * 86400000), winner_id: null, created_at: iso(now) };
      elections.push(runoff);
      tied.forEach(c => electionCandidates.push({ election_id: runoff.id, candidate_id: c.candidate_id }));
    }),

    contributions: () => wrap(() => sorted(mine(contributions), c => c.submitted_at)),
    submitContribution: c => wrap(() => {
      contributions.push({ id: uid(), society_id: SOC.id, member_id: me.id, period: c.period, amount_cents: c.amount_cents, method: c.method,
        reference: c.reference, proof_path: c.file ? `demo/${c.file.name}` : null, status: 'pending', submitted_at: iso(Date.now()), reviewed_by: null, review_note: null });
    }),
    reviewContribution: (id, approve, note) => wrap(async () => {
      const c = contributions.find(x => x.id === id)!;
      if (c.status !== 'pending') fail('Already reviewed');
      if (!has(['treasurer', 'chair'])) fail('Only the treasurer or chair can review payments');
      if (c.member_id === me.id) fail('You cannot confirm your own payment (two-person rule)');
      c.status = approve ? 'confirmed' : 'rejected'; c.reviewed_by = me.id; c.review_note = note ?? null;
      const p = new Date(c.period + 'T00:00:00');
      if (approve) { await post('subscription', 'in', c.amount_cents, c.member_id, `Subscription ${monthLabel(p)}`); queue(c.member_id, 'payment_confirmed', [rands(c.amount_cents), monthLabel(p)]); notify(); }
      else queue(c.member_id, 'payment_rejected', [rands(c.amount_cents), note || 'see the app']);
    }),

    loans: () => wrap(() => sorted(mine(loans), l => l.requested_at)),
    requestLoan: l => wrap(() => {
      if (l.principal_cents <= 0) fail('Enter a loan amount greater than zero');
      if (l.term_months !== 2) fail('Loans must be repaid over two months');
      if (l.principal_cents > SOC.max_loan_cents) fail(`The maximum loan is ${rands(SOC.max_loan_cents)}`);
      if (loans.some(x => x.member_id === me.id && ['requested', 'approved', 'disbursed'].includes(x.status))) fail('You already have an open loan');
      loans.push({ id: uid(), society_id: SOC.id, member_id: me.id, interest_pct: SOC.loan_interest_pct, ...l, status: 'requested',
        requested_at: iso(Date.now()), approved_by: null, disbursed_by: null, disbursed_at: null, due_date: null });
    }),
    reviewLoan: (id, approve) => wrap(() => {
      const l = loans.find(x => x.id === id)!;
      if (l.status !== 'requested') fail('Loan is not waiting for approval');
      if (!has(['chair', 'secretary'])) fail('Only the chair or secretary can approve loans');
      if (l.member_id === me.id) fail('You cannot approve your own loan');
      l.status = approve ? 'approved' : 'rejected'; l.approved_by = me.id;
      queue(l.member_id, approve ? 'loan_approved' : 'loan_rejected', [rands(l.principal_cents)]);
    }),
    disburseLoan: id => wrap(async () => {
      const l = loans.find(x => x.id === id)!;
      if (l.status !== 'approved') fail('Loan is not approved');
      if (me.role !== 'treasurer') fail('Only the treasurer can pay out loans');
      if (l.member_id === me.id || l.approved_by === me.id) fail('Payout must be done by someone other than the borrower and the approver');
      await post('loan_disbursement', 'out', l.principal_cents, l.member_id, `Loan paid out (${l.purpose ?? 'loan'})`);
      const due = new Date(); due.setMonth(due.getMonth() + l.term_months);
      l.status = 'disbursed'; l.disbursed_by = me.id; l.disbursed_at = iso(Date.now()); l.due_date = ymd(due);
      queue(l.member_id, 'loan_disbursed', [rands(l.principal_cents), due.toLocaleDateString('en-ZA', { day: '2-digit', month: 'short', year: 'numeric' })]);
      notify();
    }),

    repayments: () => wrap(() => sorted(mine(repayments), x => x.submitted_at)),
    submitRepayment: rp => wrap(() => {
      const l = loans.find(x => x.id === rp.loan_id);
      if (!l || l.member_id !== me.id || l.status !== 'disbursed') fail('This loan cannot take repayments');
      repayments.push({ id: uid(), society_id: SOC.id, member_id: me.id, loan_id: rp.loan_id, principal_cents: rp.principal_cents,
        interest_cents: rp.interest_cents, reference: rp.reference, status: 'pending', submitted_at: iso(Date.now()) });
    }),
    reviewRepayment: (id, approve) => wrap(async () => {
      const rp = repayments.find(x => x.id === id)!;
      if (rp.status !== 'pending') fail('Already reviewed');
      if (!has(['treasurer', 'chair'])) fail('Only the treasurer or chair can confirm repayments');
      if (rp.member_id === me.id) fail('You cannot confirm your own repayment');
      rp.status = approve ? 'confirmed' : 'rejected';
      if (!approve) return;
      const l = loans.find(x => x.id === rp.loan_id)!;
      if (rp.principal_cents) await post('principal_repayment', 'in', rp.principal_cents, rp.member_id, 'Loan repayment (capital)');
      if (rp.interest_cents) await post('interest', 'in', rp.interest_cents, rp.member_id, 'Loan interest');
      const paid = repayments.filter(x => x.loan_id === l.id && x.status === 'confirmed').reduce((s, x) => s + x.principal_cents, 0);
      if (paid >= l.principal_cents) l.status = 'repaid';
      queue(rp.member_id, 'repayment_confirmed', [rands(rp.principal_cents + rp.interest_cents), rands(Math.max(l.principal_cents - paid, 0))]);
      notify();
    }),

    ledger: () => wrap(() => ledger.map(e => ({ ...e }))),
    verifyOnServer: () => wrap(async () => {
      let prev = GENESIS;
      for (const e of ledger) {
        if (e.prev_hash !== prev || e.payload !== payloadOf(e) || e.hash !== await sha256Hex(prev + payloadOf(e)))
          return { ok: false, entries: e.seq, first_bad_seq: e.seq, head_hash: e.hash };
        prev = e.hash;
      }
      return { ok: true, entries: ledger.length, first_bad_seq: null, head_hash: prev };
    }),
    checkpoints: () => wrap(() => [...checkpoints]),
    publishCheckpoint: () => wrap(() => {
      if (!has(['treasurer', 'chair', 'secretary'])) fail('Officials only');
      const head = ledger[ledger.length - 1];
      const cp = { id: checkpoints.length + 1, seq: head.seq, hash: head.hash, created_at: iso(Date.now()) };
      checkpoints.unshift(cp);
      queue(null, 'ledger_checkpoint', [String(head.seq), head.hash.slice(0, 16), rands(head.balance_after_cents)]);
      return cp;
    }),
    recordOutflow: (type, amount, member, reference) => wrap(async () => {
      if (me.role !== 'treasurer') fail('Only the treasurer can record outflows');
      await post(type, 'out', amount, member, reference); notify();
    }),
    proofUrl: async () => null,
    notifications: () => wrap(() => [...outbox].slice(0, 100)),
    onLedgerChange(cb) { listeners.add(cb); return () => listeners.delete(cb); },
  };
}
