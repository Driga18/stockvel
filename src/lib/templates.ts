// Text of each WhatsApp template. Register these in Meta Business Manager with the same names;
// {{1}}, {{2}} … are filled from notification_outbox.params in order.
export const TEMPLATES: Record<string, string> = {
  payment_confirmed: 'StokvelHub: your payment of {{1}} for {{2}} has been confirmed and added to the shared ledger.',
  payment_rejected: 'StokvelHub: your payment of {{1}} could not be confirmed. Reason: {{2}}. Please check the app.',
  loan_approved: 'StokvelHub: your loan request of {{1}} was approved. The treasurer will pay it out shortly.',
  loan_rejected: 'StokvelHub: your loan request of {{1}} was not approved this time. Speak to the chairperson for details.',
  loan_disbursed: 'StokvelHub: {{1}} has been paid out to you. Repayment is due by {{2}}.',
  repayment_confirmed: 'StokvelHub: repayment of {{1}} received. Loan balance still owing: {{2}}.',
  ledger_checkpoint: 'StokvelHub ledger check: entry #{{1}}, fingerprint {{2}}…, balance {{3}}. Compare this with the app — if it ever differs, the books were changed.',
};
export const renderTemplate = (t: string, params: string[]) =>
  (TEMPLATES[t] ?? t).replace(/\{\{(\d+)\}\}/g, (_, i) => params[Number(i) - 1] ?? '');
