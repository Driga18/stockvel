-- StokvelHub – starter data. Replace names, e-mails and phone numbers with your own.
-- Run once in the Supabase SQL editor after migrations 0001 and 0003–0006.
-- Each person signs in with the e-mail below; the app links them to their member row automatically.
with s as (
  insert into public.societies (name, monthly_subscription_cents, loan_interest_pct, max_loan_cents)
  values ('Thusanang Stokvel', 100000, 20.00, 1000000)
  returning id
)
insert into public.members (society_id, full_name, username, email, phone_e164, role, whatsapp_opt_in)
select s.id, m.full_name, m.username, m.email, m.phone, m.role, true
from s, (values
  ('Chairperson Name', 'chairperson', 'chair@example.com',     '+27820000001', 'chair'),
  ('Secretary Name',   'secretary',   'secretary@example.com', '+27820000003', 'secretary'),
  ('Denzel Fundikwa',  'denzel_fundikwa', 'denzeldriga@gmail.com', '+27813024826', 'member')
) as m(full_name, username, email, phone, role);
