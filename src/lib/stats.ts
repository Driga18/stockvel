import type { LedgerEntry, Loan, Repayment } from './types';

export const sumBy = (xs: LedgerEntry[], types: string[]) => xs.filter(e => types.includes(e.entry_type)).reduce((s, e) => s + e.amount_cents, 0);
export const inMonth = (e: LedgerEntry, y: number, m: number) => { const d = new Date(e.posted_ms); return d.getFullYear() === y && d.getMonth() === m; };
export const balanceOf = (xs: LedgerEntry[]) => xs.length ? xs[xs.length - 1].balance_after_cents : 0;
/** Loan capital currently out with members — worked out from the public ledger alone. */
export const loansOutstanding = (xs: LedgerEntry[]) => sumBy(xs, ['loan_disbursement']) - sumBy(xs, ['principal_repayment']);

export function loanPosition(loan: Loan, reps: Repayment[]) {
  const mine = reps.filter(r => r.loan_id === loan.id && r.status === 'confirmed');
  const paidPrincipal = mine.reduce((s, r) => s + r.principal_cents, 0);
  const paidInterest = mine.reduce((s, r) => s + r.interest_cents, 0);
  const interest = Math.round(loan.principal_cents * (loan.interest_pct / 100) * loan.term_months);
  return { paidPrincipal, paidInterest, interest, owingPrincipal: loan.principal_cents - paidPrincipal, owingInterest: Math.max(interest - paidInterest, 0),
    pending: reps.filter(r => r.loan_id === loan.id && r.status === 'pending') };
}
