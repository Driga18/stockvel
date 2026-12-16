grant select on public.societies,
  public.members,
  public.contributions,
  public.loans,
  public.loan_repayments,
  public.ledger_entries,
  public.ledger_checkpoints,
  public.notification_outbox
to authenticated;

grant insert on public.members,
  public.contributions,
  public.loans,
  public.loan_repayments
to authenticated;
