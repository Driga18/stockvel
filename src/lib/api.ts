import type { OutboxMessage, Checkpoint, Contribution, LedgerEntry, Loan, Member, Repayment, Role, Society, TreasurerCandidate, TreasurerElection, TreasurerResult } from './types';

export interface Session { member: Member; society: Society; }
export interface ServerVerify { ok: boolean; entries: number; first_bad_seq: number | null; head_hash: string; }

export interface Api {
  readonly demo: boolean;
  session(): Promise<Session | null>;
  onPasswordRecovery(cb: () => void): () => void;
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string, username: string): Promise<void>;
  sendPasswordReset(email: string): Promise<void>;
  updateAccount(password: string, username: string): Promise<void>;
  joinSociety(member: { society_name: string; username: string; full_name: string; email: string; phone_e164: string }): Promise<void>;
  signOut(): Promise<void>;

  members(): Promise<Member[]>;
  addMember(m: { username: string; full_name: string; email: string; phone_e164: string; role: Exclude<Role, 'treasurer'> }): Promise<void>;
  updateMember(id: string, role: Role, status: 'active' | 'inactive'): Promise<void>;
  updateMyProfile(p: { phone_e164: string; whatsapp_opt_in: boolean }): Promise<void>;
  treasurerElection(): Promise<TreasurerElection | null>;
  treasurerCandidates(electionId: string): Promise<TreasurerCandidate[]>;
  myTreasurerVote(electionId: string): Promise<string | null>;
  treasurerResults(electionId: string): Promise<TreasurerResult[]>;
  startTreasurerElection(): Promise<void>;
  nominateForTreasurer(electionId: string): Promise<void>;
  castTreasurerVote(electionId: string, candidateId: string): Promise<void>;
  closeTreasurerElection(electionId: string): Promise<void>;
  startTreasurerRunoff(electionId: string): Promise<void>;

  contributions(): Promise<Contribution[]>;
  submitContribution(c: { period: string; amount_cents: number; method: Contribution['method']; reference: string; file?: File | null }): Promise<void>;
  reviewContribution(id: string, approve: boolean, note?: string): Promise<void>;

  loans(): Promise<Loan[]>;
  requestLoan(l: { principal_cents: number; term_months: number; purpose: string }): Promise<void>;
  reviewLoan(id: string, approve: boolean): Promise<void>;
  disburseLoan(id: string): Promise<void>;

  repayments(): Promise<Repayment[]>;
  submitRepayment(r: { loan_id: string; principal_cents: number; interest_cents: number; reference: string; file?: File | null }): Promise<void>;
  reviewRepayment(id: string, approve: boolean): Promise<void>;

  ledger(): Promise<LedgerEntry[]>;
  verifyOnServer(): Promise<ServerVerify>;
  checkpoints(): Promise<Checkpoint[]>;
  publishCheckpoint(): Promise<Checkpoint>;
  recordOutflow(type: 'expense' | 'payout' | 'adjustment', amount_cents: number, member_id: string | null, reference: string): Promise<void>;
  proofUrl(path: string): Promise<string | null>;
  onLedgerChange(cb: () => void): () => void;

  notifications(): Promise<OutboxMessage[]>;

  // demo only
  actAs?(memberId: string): void;
  tamper?(seq: number): void;
}
