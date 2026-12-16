// South African format: R 9 000,00
export function rands(cents: number | null | undefined): string {
  const v = (cents ?? 0) / 100;
  const neg = v < 0;
  const [whole, dec] = Math.abs(v).toFixed(2).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${neg ? '-' : ''}R ${grouped},${dec}`;
}
export const toCents = (rand: string | number) => Math.round(parseFloat(String(rand).replace(/\s/g, '').replace(',', '.')) * 100);

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
export const monthName = (m: number) => MONTHS[m];
export const monthLabel = (d: Date) => `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
export const shortDate = (d: string | number | Date) =>
  new Date(d).toLocaleDateString('en-ZA', { day: '2-digit', month: 'short', year: 'numeric' });
export const dateTime = (d: string | number | Date) =>
  new Date(d).toLocaleString('en-ZA', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
export const firstOfMonth = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;

export const ENTRY_LABEL: Record<string, string> = {
  subscription: 'Subscription', interest: 'Loan interest', principal_repayment: 'Loan repayment',
  loan_disbursement: 'Loan paid out', expense: 'Expense', payout: 'Payout', adjustment: 'Adjustment',
};

// Loan maths: flat interest per month on the principal.
export function loanTotals(principal: number, pct: number, months: number) {
  const interest = Math.round(principal * (pct / 100) * months);
  return { interest, total: principal + interest, monthly: Math.ceil((principal + interest) / months) };
}
