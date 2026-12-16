-- Self-service membership is tied to a verified e-mail. The member joins as
-- an ordinary active member; the app never accepts a role from the browser.
create or replace function public.join_society(
  p_society_name text,
  p_full_name text,
  p_email text,
  p_phone_e164 text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_society_id uuid;
  v_society_count integer;
  v_auth_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_email text := lower(trim(coalesce(p_email, '')));
begin
  if v_auth_email = '' or v_auth_email <> v_email then
    raise exception 'Sign in with the e-mail address you used to join';
  end if;
  if length(trim(coalesce(p_full_name, ''))) < 3 then
    raise exception 'Enter your full name';
  end if;
  if trim(coalesce(p_phone_e164, '')) !~ '^\+27[0-9]{9}$' then
    raise exception 'Use a South African number in +27 format';
  end if;

  select count(*), (array_agg(id))[1] into v_society_count, v_society_id
    from public.societies
   where lower(trim(name)) = lower(trim(coalesce(p_society_name, '')));
  if v_society_count = 0 then
    raise exception 'We could not find a stokvel with that name';
  elsif v_society_count > 1 then
    raise exception 'More than one stokvel has that name. Ask your secretary for the exact joining details';
  end if;

  if exists (
    select 1 from public.members
     where society_id = v_society_id and lower(email) = v_email
  ) then
    raise exception 'This e-mail is already registered. Use the sign-in tab instead';
  end if;

  insert into public.members (society_id, full_name, email, phone_e164, role, status)
  values (v_society_id, trim(p_full_name), v_email, trim(p_phone_e164), 'member', 'active');
end;
$$;

revoke all on function public.join_society(text, text, text, text) from public, anon;
grant execute on function public.join_society(text, text, text, text) to authenticated;

-- Apply the requested rate to existing default-rate societies while preserving
-- societies that have already chosen a different rate.
update public.societies set loan_interest_pct = 20.00 where loan_interest_pct = 10.00;

-- A loan request must follow the two-month repayment schedule even when sent
-- directly to the database rather than through the web form.
drop policy if exists loan_request on public.loans;
create policy loan_request on public.loans for insert
  with check (
    member_id = my_member_id(society_id)
    and status = 'requested'
    and approved_by is null
    and disbursed_by is null
    and term_months = 2
  );
