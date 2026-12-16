export type Role = 'member' | 'treasurer' | 'chair' | 'secretary';
export type EntryType = 'subscription' | 'interest' | 'principal_repayment' | 'loan_disbursement' | 'expense' | 'payout' | 'adjustment';

export interface Society { id: string; name: string; monthly_subscription_cents: number; loan_interest_pct: number; max_loan_cents: number; }
export interface Member {
  id: string; society_id: string; user_id: string | null; username: string; full_name: string; email: string | null;
  phone_e164: string | null; role: Role; status: 'active' | 'inactive'; whatsapp_opt_in: boolean; joined_on: string;
}
export interface Contribution {
  id: string; society_id: string; member_id: string; period: string; amount_cents: number;
  method: 'eft' | 'cash' | 'card' | 'debit_order'; reference: string | null; proof_path: string | null;
  status: 'pending' | 'confirmed' | 'rejected'; submitted_at: string; reviewed_by: string | null; review_note: string | null;
}
export interface Loan {
  id: string; society_id: string; member_id: string; principal_cents: number; interest_pct: number; term_months: number;
  purpose: string | null; status: 'requested' | 'approved' | 'rejected' | 'disbursed' | 'repaid' | 'defaulted';
  requested_at: string; approved_by: string | null; disbursed_by: string | null; disbursed_at: string | null; due_date: string | null;
}
export interface Repayment {
  id: string; society_id: string; loan_id: string; member_id: string; principal_cents: number; interest_cents: number;
  reference: string | null; status: 'pending' | 'confirmed' | 'rejected'; submitted_at: string;
}
export interface LedgerEntry {
  id: number; society_id: string; seq: number; entry_type: EntryType; direction: 'in' | 'out'; amount_cents: number;
  member_id: string | null; member_name: string | null; reference: string; posted_ms: number;
  balance_after_cents: number; payload: string; prev_hash: string; hash: string;
}
export interface Checkpoint { id: number; seq: number; hash: string; created_at: string; }
export interface TreasurerElection {
  id: string; society_id: string; started_by: string; runoff_of: string | null;
  status: 'open' | 'elected' | 'tied' | 'cancelled'; ends_at: string; winner_id: string | null; created_at: string;
}
export interface TreasurerCandidate { candidate_id: string; username: string; full_name: string; }
export interface TreasurerResult extends TreasurerCandidate { votes: number; }

export const OFFICIAL_ROLES: Role[] = ['treasurer', 'chair', 'secretary'];
export const isOfficial = (m?: Member | null) => !!m && OFFICIAL_ROLES.includes(m.role);
export interface OutboxMessage {
  id: number; member_id: string | null; template: string; params: string[];
  status: 'queued' | 'sent' | 'failed' | 'skipped'; created_at: string; last_error: string | null;
}
