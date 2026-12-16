import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Api, Session } from './api';
import type { Society, TreasurerCandidate, TreasurerElection, TreasurerResult } from './types';

export function createSupabaseApi(url: string, key: string): Api {
  const sb: SupabaseClient = createClient(url, key);
  let current: Session | null = null;
  const passwordRecoveryListeners = new Set<() => void>();
  let passwordRecoveryDetected = false;

  sb.auth.onAuthStateChange(event => {
    if (event === 'PASSWORD_RECOVERY') {
      passwordRecoveryDetected = true;
      passwordRecoveryListeners.forEach(cb => cb());
    }
  });

  const must = <T,>(r: { data: T | null; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data as T; };
  const sid = () => { if (!current) throw new Error('Not signed in'); return current.society.id; };

  async function upload(file: File | null | undefined) {
    if (!file) return null;
    const { data: u } = await sb.auth.getUser();
    const path = `${u.user!.id}/${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`;
    must(await sb.storage.from('proofs').upload(path, file));
    return path;
  }

  return {
    demo: false,
    async session() {
      const { data } = await sb.auth.getSession();
      if (!data.session) return (current = null);
      const members = must(await sb.rpc('claim_membership')) as Session['member'][];
      const member = members.find(m => m.status === 'active') ?? members[0];
      if (!member) return (current = null);
      const society = must(await sb.from('societies').select('*').eq('id', member.society_id).single()) as Society;
      return (current = { member, society });
    },
    onPasswordRecovery(cb) {
      passwordRecoveryListeners.add(cb);
      if (passwordRecoveryDetected) cb();
      return () => { passwordRecoveryListeners.delete(cb); };
    },
    async signIn(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw new Error(error.message);
    },
    async signUp(email, password, username) {
      const result = await sb.auth.signUp({ email, password, options: {
        emailRedirectTo: location.origin + location.pathname,
        data: { username: username.trim().toLowerCase() },
      } });
      if (result.error?.message.toLowerCase().includes('already registered')) {
        throw new Error('An account already exists for this email. Sign in or use “Forgot password?” to set a password.');
      }
      if (result.data.user?.identities?.length === 0) {
        throw new Error('An account already exists for this email. Use “Forgot password?” to set your password.');
      }
      must(result);
    },
    async sendPasswordReset(email) {
      must(await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname }));
    },
    async updateAccount(password, username) {
      const { data, error: sessionError } = await sb.auth.getSession();
      if (sessionError) throw new Error(sessionError.message);
      if (!data.session) {
        throw new Error('This password-reset link is not active in this browser. Request a new link and open it directly in the app before saving a password.');
      }
      const { error } = await sb.auth.updateUser({ password, data: { username: username.trim().toLowerCase() } });
      if (error) throw new Error(error.message);
      must(await sb.rpc('set_my_username', { p_username: username.trim().toLowerCase() }));
    },
    async joinSociety(m) {
      const { data: userData, error } = await sb.auth.getUser();
      if (error) throw new Error(error.message);
      if (!userData.user?.email || userData.user.email.toLowerCase() !== m.email.trim().toLowerCase()) {
        throw new Error('Sign in with the e-mail address you used to join.');
      }
      must(await sb.rpc('join_society', {
        p_society_name: m.society_name.trim(),
        p_username: m.username.trim().toLowerCase(),
        p_full_name: m.full_name.trim(),
        p_email: m.email.trim().toLowerCase(),
        p_phone_e164: m.phone_e164.trim(),
      }));
    },
    async signOut() {
      const { error } = await sb.auth.signOut();
      if (error) throw new Error(error.message);
      current = null;
    },

    async members(): Promise<any> { return must(await sb.from('members').select('*').eq('society_id', sid()).order('full_name')); },
    async addMember(m) { must(await sb.from('members').insert({ ...m, username: m.username.trim().toLowerCase(), society_id: sid() })); },
    async updateMember(id, role, status) { must(await sb.rpc('admin_update_member', { p_id: id, p_role: role, p_status: status })); },
    async updateMyProfile(p) { must(await sb.from('members').update(p).eq('id', current!.member.id)); },
    async treasurerElection() {
      const elections = must(await sb.from('treasurer_elections').select('*').eq('society_id', sid()).order('created_at', { ascending: false }).limit(1)) as TreasurerElection[];
      return elections[0] ?? null;
    },
    async treasurerCandidates(electionId) {
      return must(await sb.rpc('treasurer_election_candidates', { p_election: electionId })) as TreasurerCandidate[];
    },
    async myTreasurerVote(electionId) {
      return must(await sb.rpc('my_treasurer_vote', { p_election: electionId })) as string | null;
    },
    async treasurerResults(electionId) {
      return must(await sb.rpc('treasurer_election_results', { p_election: electionId })) as TreasurerResult[];
    },
    async startTreasurerElection() {
      must(await sb.rpc('start_treasurer_election', { p_society: sid() }));
    },
    async nominateForTreasurer(electionId) {
      must(await sb.rpc('nominate_for_treasurer', { p_election: electionId }));
    },
    async castTreasurerVote(electionId, candidateId) {
      must(await sb.rpc('cast_treasurer_vote', { p_election: electionId, p_candidate: candidateId }));
    },
    async closeTreasurerElection(electionId) {
      must(await sb.rpc('close_treasurer_election', { p_election: electionId }));
    },
    async startTreasurerRunoff(electionId) {
      must(await sb.rpc('start_treasurer_runoff', { p_election: electionId }));
    },

    async contributions(): Promise<any> { return must(await sb.from('contributions').select('*').eq('society_id', sid()).order('submitted_at', { ascending: false })); },
    async submitContribution(c) {
      const proof_path = await upload(c.file);
      must(await sb.from('contributions').insert({ society_id: sid(), member_id: current!.member.id, period: c.period,
        amount_cents: c.amount_cents, method: c.method, reference: c.reference, proof_path }));
    },
    async reviewContribution(id, approve, note) { must(await sb.rpc('review_contribution', { p_id: id, p_approve: approve, p_note: note ?? null })); },

    async loans(): Promise<any> { return must(await sb.from('loans').select('*').eq('society_id', sid()).order('requested_at', { ascending: false })); },
    async requestLoan(l) {
      must(await sb.from('loans').insert({ society_id: sid(), member_id: current!.member.id, interest_pct: current!.society.loan_interest_pct, ...l }));
    },
    async reviewLoan(id, approve) { must(await sb.rpc('review_loan', { p_id: id, p_approve: approve })); },
    async disburseLoan(id) { must(await sb.rpc('disburse_loan', { p_id: id })); },

    async repayments(): Promise<any> { return must(await sb.from('loan_repayments').select('*').eq('society_id', sid()).order('submitted_at', { ascending: false })); },
    async submitRepayment(r) {
      const proof_path = await upload(r.file);
      must(await sb.from('loan_repayments').insert({ society_id: sid(), member_id: current!.member.id, loan_id: r.loan_id,
        principal_cents: r.principal_cents, interest_cents: r.interest_cents, reference: r.reference, proof_path }));
    },
    async reviewRepayment(id, approve) { must(await sb.rpc('review_repayment', { p_id: id, p_approve: approve })); },

    async ledger(): Promise<any> { return must(await sb.from('ledger_entries').select('*').eq('society_id', sid()).order('seq')); },
    async verifyOnServer() { return (must(await sb.rpc('verify_ledger', { p_society: sid() })) as any[])[0]; },
    async checkpoints(): Promise<any> { return must(await sb.from('ledger_checkpoints').select('*').eq('society_id', sid()).order('id', { ascending: false })); },
    async publishCheckpoint() { return must(await sb.rpc('publish_checkpoint', { p_society: sid() })); },
    async recordOutflow(type, amount, member, reference) {
      must(await sb.rpc('record_outflow', { p_society: sid(), p_type: type, p_amount: amount, p_member: member, p_reference: reference }));
    },
    async proofUrl(path) { const { data } = await sb.storage.from('proofs').createSignedUrl(path, 300); return data?.signedUrl ?? null; },
    async notifications(): Promise<any> { return must(await sb.from('notification_outbox').select('*').eq('society_id', sid()).order('id', { ascending: false }).limit(100)); },
    onLedgerChange(cb) {
      const ch = sb.channel('ledger').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'ledger_entries' }, () => cb()).subscribe();
      return () => { sb.removeChannel(ch); };
    },
  };
}
