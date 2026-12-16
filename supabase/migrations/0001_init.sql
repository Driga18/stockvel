-- =====================================================================
-- StokvelHub – Supabase (Postgres) schema
-- Shared, append-only, hash-chained ledger visible to every member.
-- Amounts are stored in cents (bigint) to avoid rounding errors.
-- =====================================================================
create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Core tables
-- ---------------------------------------------------------------------
create table public.societies (
  id                         uuid primary key default gen_random_uuid(),
  name                       text not null,
  monthly_subscription_cents bigint not null default 100000,          -- R1 000
  loan_interest_pct          numeric(5,2) not null default 20.00,     -- % per month, flat on principal
  max_loan_cents             bigint not null default 1000000,         -- R10 000
  created_at                 timestamptz not null default now()
);

create table public.members (
  id              uuid primary key default gen_random_uuid(),
  society_id      uuid not null references public.societies(id) on delete cascade,
  user_id         uuid unique references auth.users(id) on delete set null,
  full_name       text not null,
  email           text,
  phone_e164      text,                                  -- e.g. +27813024826, used by WhatsApp
  role            text not null default 'member' check (role in ('member','treasurer','chair','secretary')),
  status          text not null default 'active' check (status in ('active','inactive')),
  whatsapp_opt_in boolean not null default false,        -- POPIA: explicit consent for WhatsApp messages
  joined_on       date not null default current_date,
  created_at      timestamptz not null default now(),
  unique (society_id, email),
  unique (society_id, phone_e164)
);

create table public.contributions (
  id            uuid primary key default gen_random_uuid(),
  society_id    uuid not null references public.societies(id) on delete cascade,
  member_id     uuid not null references public.members(id),
  period        date not null,                           -- first day of the month paid for
  amount_cents  bigint not null check (amount_cents > 0),
  method        text not null default 'eft' check (method in ('eft','cash','card','debit_order')),
  reference     text,
  proof_path    text,                                    -- path in storage bucket 'proofs'
  status        text not null default 'pending' check (status in ('pending','confirmed','rejected')),
  submitted_at  timestamptz not null default now(),
  reviewed_by   uuid references public.members(id),
  reviewed_at   timestamptz,
  review_note   text
);

create table public.loans (
  id                uuid primary key default gen_random_uuid(),
  society_id        uuid not null references public.societies(id) on delete cascade,
  member_id         uuid not null references public.members(id),
  principal_cents   bigint not null check (principal_cents > 0),
  interest_pct      numeric(5,2) not null,               -- % per month, copied from society at request time
  term_months       int not null check (term_months between 1 and 12),
  purpose           text,
  status            text not null default 'requested'
                    check (status in ('requested','approved','rejected','disbursed','repaid','defaulted')),
  requested_at      timestamptz not null default now(),
  approved_by       uuid references public.members(id),
  approved_at       timestamptz,
  disbursed_by      uuid references public.members(id),
  disbursed_at      timestamptz,
  due_date          date
);

create table public.loan_repayments (
  id               uuid primary key default gen_random_uuid(),
  society_id       uuid not null references public.societies(id) on delete cascade,
  loan_id          uuid not null references public.loans(id),
  member_id        uuid not null references public.members(id),
  principal_cents  bigint not null default 0 check (principal_cents >= 0),
  interest_cents   bigint not null default 0 check (interest_cents >= 0),
  reference        text,
  proof_path       text,
  status           text not null default 'pending' check (status in ('pending','confirmed','rejected')),
  submitted_at     timestamptz not null default now(),
  reviewed_by      uuid references public.members(id),
  reviewed_at      timestamptz
);

-- The shared ledger. Append-only; every row is chained to the previous one.
create table public.ledger_entries (
  id                  bigserial primary key,
  society_id          uuid not null references public.societies(id) on delete restrict,
  seq                 bigint not null,                    -- 1, 2, 3 … per society
  entry_type          text not null check (entry_type in
                        ('subscription','interest','principal_repayment','loan_disbursement','expense','payout','adjustment')),
  direction           text not null check (direction in ('in','out')),
  amount_cents        bigint not null check (amount_cents > 0),
  member_id           uuid references public.members(id),
  member_name         text,                               -- copied so the ledger reads on its own
  reference           text not null default '',
  source_table        text,
  source_id           uuid,
  posted_by           uuid references public.members(id),
  posted_ms           bigint not null,                    -- epoch milliseconds (part of the hash)
  balance_after_cents bigint not null,
  payload             text not null,                      -- exact text that was hashed
  prev_hash           text not null,
  hash                text not null,
  unique (society_id, seq)
);
create index on public.ledger_entries (society_id, posted_ms);

-- Published checkpoints of the chain head (e.g. shared to the WhatsApp group).
create table public.ledger_checkpoints (
  id          bigserial primary key,
  society_id  uuid not null references public.societies(id) on delete cascade,
  seq         bigint not null,
  hash        text not null,
  created_at  timestamptz not null default now(),
  shared_via  text not null default 'whatsapp'
);

-- Messages waiting to be sent by the whatsapp-notify edge function.
create table public.notification_outbox (
  id          bigserial primary key,
  society_id  uuid not null references public.societies(id) on delete cascade,
  member_id   uuid references public.members(id),      -- null = whole society (all opted-in members)
  template    text not null,                           -- WhatsApp template name
  params      jsonb not null default '[]'::jsonb,      -- template body parameters, in order
  status      text not null default 'queued' check (status in ('queued','sent','failed','skipped')),
  attempts    int not null default 0,
  last_error  text,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz
);

-- ---------------------------------------------------------------------
-- Helper functions (security definer so RLS policies can call them)
-- ---------------------------------------------------------------------
create or replace function public.my_member_id(p_society uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select id from members where society_id = p_society and user_id = auth.uid() and status = 'active' limit 1
$$;

create or replace function public.is_member(p_society uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where society_id = p_society and user_id = auth.uid() and status = 'active')
$$;

create or replace function public.has_role(p_society uuid, p_roles text[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where society_id = p_society and user_id = auth.uid()
                 and status = 'active' and role = any(p_roles))
$$;

-- Link the signed-in user to the member row(s) an official created with their e-mail.
create or replace function public.claim_membership()
returns setof public.members language plpgsql security definer set search_path = public as $$
begin
  update members set user_id = auth.uid()
   where user_id is null and lower(email) = lower(auth.jwt() ->> 'email');
  return query select * from members where user_id = auth.uid();
end $$;

create or replace function public.rands(c bigint) returns text language sql immutable as $$
  select 'R' || replace(replace(to_char(c / 100.0, 'FM999,999,990.00'), ',', ' '), '.', ',')   -- R1 000,00
$$;

-- ---------------------------------------------------------------------
-- Ledger posting: the ONLY way rows enter ledger_entries
-- payload = seq|society_id|entry_type|direction|amount_cents|member_id|reference|posted_ms|balance_after_cents
-- hash    = sha256( prev_hash || payload )   (hex)
-- The browser recomputes exactly this to verify the chain.
-- ---------------------------------------------------------------------
create or replace function public.post_ledger_entry(
  p_society uuid, p_type text, p_direction text, p_amount bigint,
  p_member uuid, p_reference text, p_source_table text, p_source_id uuid, p_posted_by uuid)
returns public.ledger_entries language plpgsql security definer set search_path = public as $$
declare
  v_last    ledger_entries;
  v_seq     bigint;
  v_prev    text;
  v_balance bigint;
  v_ms      bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
  v_payload text;
  v_row     ledger_entries;
  v_name    text;
begin
  -- serialise postings per society
  perform 1 from societies where id = p_society for update;

  select * into v_last from ledger_entries where society_id = p_society order by seq desc limit 1;
  v_seq     := coalesce(v_last.seq, 0) + 1;
  v_prev    := coalesce(v_last.hash, repeat('0', 64));
  v_balance := coalesce(v_last.balance_after_cents, 0) + case when p_direction = 'in' then p_amount else -p_amount end;
  if v_balance < 0 then raise exception 'Insufficient society funds for this entry'; end if;
  select full_name into v_name from members where id = p_member;

  v_payload := concat_ws('|', v_seq, p_society, p_type, p_direction, p_amount,
                         coalesce(p_member::text, ''), coalesce(p_reference, ''), v_ms, v_balance);

  insert into ledger_entries (society_id, seq, entry_type, direction, amount_cents, member_id, member_name, reference,
                              source_table, source_id, posted_by, posted_ms, balance_after_cents, payload, prev_hash, hash)
  values (p_society, v_seq, p_type, p_direction, p_amount, p_member, v_name, coalesce(p_reference, ''),
          p_source_table, p_source_id, p_posted_by, v_ms, v_balance, v_payload, v_prev,
          encode(digest(v_prev || v_payload, 'sha256'), 'hex'))
  returning * into v_row;
  return v_row;
end $$;
revoke all on function public.post_ledger_entry(uuid,text,text,bigint,uuid,text,text,uuid,uuid) from public, anon, authenticated;

-- Block any change to posted ledger rows (corrections are new 'adjustment' entries).
create or replace function public.ledger_is_append_only()
returns trigger language plpgsql as $$
begin
  raise exception 'The ledger is append-only. Post an adjustment entry instead.';
end $$;
create trigger ledger_no_update before update or delete on public.ledger_entries
  for each row execute function public.ledger_is_append_only();
create trigger ledger_no_truncate before truncate on public.ledger_entries
  for each statement execute function public.ledger_is_append_only();

-- Server-side verification of the whole chain.
create or replace function public.verify_ledger(p_society uuid)
returns table (ok boolean, entries bigint, first_bad_seq bigint, head_hash text)
language plpgsql stable security definer set search_path = public as $$
declare r ledger_entries; v_prev text := repeat('0', 64); v_n bigint := 0; v_payload text;
begin
  if not is_member(p_society) then raise exception 'Not a member of this society'; end if;
  for r in select * from ledger_entries where society_id = p_society order by seq loop
    v_n := v_n + 1;
    v_payload := concat_ws('|', r.seq, r.society_id, r.entry_type, r.direction, r.amount_cents,
                           coalesce(r.member_id::text, ''), r.reference, r.posted_ms, r.balance_after_cents);
    if r.seq <> v_n or r.prev_hash <> v_prev or r.payload <> v_payload
       or r.hash <> encode(digest(r.prev_hash || v_payload, 'sha256'), 'hex') then
      return query select false, v_n, r.seq, r.hash; return;
    end if;
    v_prev := r.hash;
  end loop;
  return query select true, v_n, null::bigint, v_prev;
end $$;

create or replace function public.publish_checkpoint(p_society uuid)
returns public.ledger_checkpoints language plpgsql security definer set search_path = public as $$
declare v_head ledger_entries; v_cp ledger_checkpoints;
begin
  if not has_role(p_society, array['treasurer','chair','secretary']) then raise exception 'Officials only'; end if;
  select * into v_head from ledger_entries where society_id = p_society order by seq desc limit 1;
  insert into ledger_checkpoints (society_id, seq, hash) values (p_society, v_head.seq, v_head.hash) returning * into v_cp;
  insert into notification_outbox (society_id, member_id, template, params)
  values (p_society, null, 'ledger_checkpoint', jsonb_build_array(v_head.seq::text, left(v_head.hash, 16), rands(v_head.balance_after_cents)));
  return v_cp;
end $$;

-- ---------------------------------------------------------------------
-- Workflow RPCs (called from the app). Each enforces roles and the
-- two-person rule, posts to the ledger and queues WhatsApp messages.
-- ---------------------------------------------------------------------
create or replace function public.review_contribution(p_id uuid, p_approve boolean, p_note text default null)
returns public.contributions language plpgsql security definer set search_path = public as $$
declare c contributions; v_me uuid;
begin
  select * into c from contributions where id = p_id for update;
  if c.status <> 'pending' then raise exception 'Already reviewed'; end if;
  if not has_role(c.society_id, array['treasurer','chair']) then raise exception 'Only the treasurer or chair can review payments'; end if;
  v_me := my_member_id(c.society_id);
  if v_me = c.member_id then raise exception 'You cannot confirm your own payment'; end if;

  update contributions set status = case when p_approve then 'confirmed' else 'rejected' end,
         reviewed_by = v_me, reviewed_at = now(), review_note = p_note
   where id = p_id returning * into c;

  if p_approve then
    perform post_ledger_entry(c.society_id, 'subscription', 'in', c.amount_cents, c.member_id,
            'Subscription ' || to_char(c.period, 'Mon YYYY'), 'contributions', c.id, v_me);
    insert into notification_outbox (society_id, member_id, template, params)
    values (c.society_id, c.member_id, 'payment_confirmed', jsonb_build_array(rands(c.amount_cents), to_char(c.period, 'FMMonth YYYY')));
  else
    insert into notification_outbox (society_id, member_id, template, params)
    values (c.society_id, c.member_id, 'payment_rejected', jsonb_build_array(rands(c.amount_cents), coalesce(p_note, 'see the app')));
  end if;
  return c;
end $$;

create or replace function public.review_loan(p_id uuid, p_approve boolean)
returns public.loans language plpgsql security definer set search_path = public as $$
declare l loans; v_me uuid;
begin
  select * into l from loans where id = p_id for update;
  if l.status <> 'requested' then raise exception 'Loan is not awaiting approval'; end if;
  if not has_role(l.society_id, array['chair','secretary']) then raise exception 'Only the chair or secretary can approve loans'; end if;
  v_me := my_member_id(l.society_id);
  if v_me = l.member_id then raise exception 'You cannot approve your own loan'; end if;
  update loans set status = case when p_approve then 'approved' else 'rejected' end, approved_by = v_me, approved_at = now()
   where id = p_id returning * into l;
  insert into notification_outbox (society_id, member_id, template, params)
  values (l.society_id, l.member_id, case when p_approve then 'loan_approved' else 'loan_rejected' end, jsonb_build_array(rands(l.principal_cents)));
  return l;
end $$;

create or replace function public.disburse_loan(p_id uuid)
returns public.loans language plpgsql security definer set search_path = public as $$
declare l loans; v_me uuid;
begin
  select * into l from loans where id = p_id for update;
  if l.status <> 'approved' then raise exception 'Loan must be approved first'; end if;
  if not has_role(l.society_id, array['treasurer']) then raise exception 'Only the treasurer can pay out loans'; end if;
  v_me := my_member_id(l.society_id);
  if v_me = l.approved_by or v_me = l.member_id then raise exception 'Two-person rule: approver/borrower cannot also pay out'; end if;
  perform post_ledger_entry(l.society_id, 'loan_disbursement', 'out', l.principal_cents, l.member_id,
          'Loan payout', 'loans', l.id, v_me);
  update loans set status = 'disbursed', disbursed_by = v_me, disbursed_at = now(),
         due_date = (current_date + make_interval(months => l.term_months))::date
   where id = p_id returning * into l;
  insert into notification_outbox (society_id, member_id, template, params)
  values (l.society_id, l.member_id, 'loan_disbursed', jsonb_build_array(rands(l.principal_cents), to_char(l.due_date, 'DD Mon YYYY')));
  return l;
end $$;

create or replace function public.review_repayment(p_id uuid, p_approve boolean)
returns public.loan_repayments language plpgsql security definer set search_path = public as $$
declare r loan_repayments; l loans; v_me uuid; v_paid bigint;
begin
  select * into r from loan_repayments where id = p_id for update;
  if r.status <> 'pending' then raise exception 'Already reviewed'; end if;
  if not has_role(r.society_id, array['treasurer','chair']) then raise exception 'Only the treasurer or chair can review repayments'; end if;
  v_me := my_member_id(r.society_id);
  if v_me = r.member_id then raise exception 'You cannot confirm your own repayment'; end if;
  update loan_repayments set status = case when p_approve then 'confirmed' else 'rejected' end, reviewed_by = v_me, reviewed_at = now()
   where id = p_id returning * into r;
  if p_approve then
    if r.principal_cents > 0 then
      perform post_ledger_entry(r.society_id, 'principal_repayment', 'in', r.principal_cents, r.member_id, 'Loan repayment', 'loan_repayments', r.id, v_me);
    end if;
    if r.interest_cents > 0 then
      perform post_ledger_entry(r.society_id, 'interest', 'in', r.interest_cents, r.member_id, 'Loan interest', 'loan_repayments', r.id, v_me);
    end if;
    select * into l from loans where id = r.loan_id;
    select coalesce(sum(principal_cents), 0) into v_paid from loan_repayments where loan_id = l.id and status = 'confirmed';
    if v_paid >= l.principal_cents then update loans set status = 'repaid' where id = l.id; end if;
    insert into notification_outbox (society_id, member_id, template, params)
    values (r.society_id, r.member_id, 'repayment_confirmed', jsonb_build_array(rands(r.principal_cents + r.interest_cents), rands(greatest(l.principal_cents - v_paid, 0))));
  end if;
  return r;
end $$;

-- Officials can record expenses or payouts (e.g. year-end share-out).
create or replace function public.record_outflow(p_society uuid, p_type text, p_amount bigint, p_member uuid, p_reference text)
returns public.ledger_entries language plpgsql security definer set search_path = public as $$
begin
  if p_type not in ('expense','payout','adjustment') then raise exception 'Invalid type'; end if;
  if not has_role(p_society, array['treasurer']) then raise exception 'Only the treasurer can record outflows'; end if;
  return post_ledger_entry(p_society, p_type, 'out', p_amount, p_member, p_reference, null, null, my_member_id(p_society));
end $$;

-- Chair/secretary change a member's role or status (column grants stop direct updates).
create or replace function public.admin_update_member(p_id uuid, p_role text, p_status text)
returns public.members language plpgsql security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where id = p_id for update;
  if not has_role(m.society_id, array['chair','secretary']) then raise exception 'Only the chair or secretary can manage members'; end if;
  if m.id = my_member_id(m.society_id) and p_role <> m.role then raise exception 'You cannot change your own role'; end if;
  update members set role = coalesce(p_role, role), status = coalesce(p_status, status) where id = p_id returning * into m;
  return m;
end $$;

-- ---------------------------------------------------------------------
-- Reports
-- ---------------------------------------------------------------------
create or replace view public.v_monthly_report with (security_invoker = true) as
select society_id,
       date_trunc('month', to_timestamp(posted_ms / 1000.0))::date as month,
       sum(amount_cents) filter (where entry_type = 'subscription')          as subscriptions_cents,
       sum(amount_cents) filter (where entry_type = 'interest')              as interest_cents,
       sum(amount_cents) filter (where entry_type = 'principal_repayment')   as principal_repaid_cents,
       sum(amount_cents) filter (where entry_type = 'loan_disbursement')     as loans_paid_out_cents,
       sum(amount_cents) filter (where entry_type in ('expense','payout'))   as other_out_cents,
       (array_agg(balance_after_cents order by seq desc))[1]                 as month_end_balance_cents
from public.ledger_entries
group by society_id, date_trunc('month', to_timestamp(posted_ms / 1000.0));

-- ---------------------------------------------------------------------
-- Row-level security
-- Everyone in a society sees the whole ledger (transparency).
-- Personal records (payments, loans) are visible to the member and officials.
-- No direct INSERT/UPDATE/DELETE on money tables except member submissions.
-- ---------------------------------------------------------------------
alter table public.societies           enable row level security;
alter table public.members             enable row level security;
alter table public.contributions       enable row level security;
alter table public.loans               enable row level security;
alter table public.loan_repayments     enable row level security;
alter table public.ledger_entries      enable row level security;
alter table public.ledger_checkpoints  enable row level security;
alter table public.notification_outbox enable row level security;

create policy soc_read on public.societies for select using (is_member(id));

create policy mem_read on public.members for select using (is_member(society_id));
create policy mem_self_update on public.members for update using (user_id = auth.uid())
  with check (user_id = auth.uid());
create policy mem_admin_write on public.members for all
  using (has_role(society_id, array['chair','secretary'])) with check (has_role(society_id, array['chair','secretary']));

create policy con_read on public.contributions for select
  using (member_id = my_member_id(society_id) or has_role(society_id, array['treasurer','chair','secretary']));
create policy con_submit on public.contributions for insert
  with check (member_id = my_member_id(society_id) and status = 'pending' and reviewed_by is null);

create policy loan_read on public.loans for select
  using (member_id = my_member_id(society_id) or has_role(society_id, array['treasurer','chair','secretary']));
create policy loan_request on public.loans for insert
  with check (member_id = my_member_id(society_id) and status = 'requested' and approved_by is null and disbursed_by is null);

create policy rep_read on public.loan_repayments for select
  using (member_id = my_member_id(society_id) or has_role(society_id, array['treasurer','chair','secretary']));
create policy rep_submit on public.loan_repayments for insert
  with check (member_id = my_member_id(society_id) and status = 'pending' and reviewed_by is null);

create policy ledger_read on public.ledger_entries for select using (is_member(society_id));
create policy cp_read on public.ledger_checkpoints for select using (is_member(society_id));
create policy outbox_read on public.notification_outbox for select using (has_role(society_id, array['chair','secretary']));

-- Members cannot change protected columns on their own row.
revoke update on public.members from authenticated;
grant update (full_name, phone_e164, whatsapp_opt_in) on public.members to authenticated;

-- Live updates for the shared ledger in the app
alter publication supabase_realtime add table public.ledger_entries;

-- Storage bucket for proof of payment (private; members upload to their own folder)
insert into storage.buckets (id, name, public) values ('proofs', 'proofs', false) on conflict do nothing;
create policy proofs_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'proofs' and (storage.foldername(name))[1] = auth.uid()::text);
create policy proofs_read on storage.objects for select to authenticated
  using (bucket_id = 'proofs' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or exists (select 1 from public.members o join public.members m on m.society_id = o.society_id
               where o.user_id = auth.uid() and o.status = 'active' and o.role in ('treasurer','chair')
                 and m.user_id::text = (storage.foldername(name))[1])));
