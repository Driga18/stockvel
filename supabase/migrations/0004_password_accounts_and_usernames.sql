alter table public.members add column if not exists username text;

do $$
declare
  v_member record;
  v_base text;
  v_username text;
  v_suffix integer;
begin
  for v_member in
    select id, society_id, full_name
      from public.members
     order by society_id, id
  loop
    v_base := trim(both '_' from lower(regexp_replace(coalesce(v_member.full_name, ''), '[^a-z0-9]+', '_', 'g')));
    if length(v_base) < 3 then
      v_base := 'user_' || coalesce(nullif(v_base, ''), 'member');
    end if;

    v_username := left(v_base, 30);
    v_suffix := 1;
    while exists (
      select 1
        from public.members
       where society_id = v_member.society_id
         and username = v_username
         and id <> v_member.id
    ) loop
      v_suffix := v_suffix + 1;
      v_username := left(v_base, 30 - length(v_suffix::text) - 1) || '_' || v_suffix;
    end loop;

    update public.members set username = v_username where id = v_member.id;
  end loop;
end;
$$;

alter table public.members alter column username set not null;
alter table public.members
  add constraint members_username_format
  check (username ~ '^[a-z0-9_]{3,30}$');
create unique index if not exists members_society_username_key
  on public.members (society_id, lower(username));

drop function if exists public.join_society(text, text, text, text);

create function public.join_society(
  p_society_name text,
  p_username text,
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
  v_username text := lower(trim(coalesce(p_username, '')));
begin
  if v_auth_email = '' or v_auth_email <> v_email then
    raise exception 'Sign in with the e-mail address you used to join';
  end if;
  if v_username !~ '^[a-z0-9_]{3,30}$' then
    raise exception 'Use a username with 3-30 letters, numbers, or underscores';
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
     where society_id = v_society_id and lower(username) = v_username
  ) then
    raise exception 'That username is already taken in this stokvel';
  end if;
  if exists (
    select 1 from public.members
     where society_id = v_society_id and lower(email) = v_email
  ) then
    raise exception 'This e-mail is already registered. Use the sign-in tab instead';
  end if;

  insert into public.members (society_id, username, full_name, email, phone_e164, role, status)
  values (v_society_id, v_username, trim(p_full_name), v_email, trim(p_phone_e164), 'member', 'active');
exception
  when unique_violation then
    raise exception 'That username, e-mail, or phone number is already in use in this stokvel';
end;
$$;

revoke all on function public.join_society(text, text, text, text, text) from public, anon;
grant execute on function public.join_society(text, text, text, text, text) to authenticated;

create or replace function public.claim_membership()
returns setof public.members
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_username text := lower(trim(coalesce(auth.jwt() -> 'user_metadata' ->> 'username', '')));
begin
  if v_email = '' then
    return;
  end if;
  if v_username <> '' and v_username !~ '^[a-z0-9_]{3,30}$' then
    raise exception 'Use a username with 3-30 letters, numbers, or underscores';
  end if;
  if v_username <> '' and exists (
    select 1
      from public.members target
      join public.members taken
        on taken.society_id = target.society_id
       and lower(taken.username) = v_username
       and taken.id <> target.id
     where lower(target.email) = v_email
         and target.user_id is null
  ) then
    raise exception 'That username is already taken in this stokvel';
  end if;

  update public.members
     set user_id = auth.uid(),
         username = case when v_username = '' then username else v_username end
   where lower(email) = v_email
     and user_id is null;

  return query select * from public.members where user_id = auth.uid();
end;
$$;

create or replace function public.set_my_username(p_username text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_username text := lower(trim(coalesce(p_username, '')));
begin
  if auth.uid() is null then
    raise exception 'Sign in before updating your username';
  end if;
  if v_username !~ '^[a-z0-9_]{3,30}$' then
    raise exception 'Use a username with 3-30 letters, numbers, or underscores';
  end if;
  if exists (
    select 1
      from public.members mine
      join public.members taken
        on taken.society_id = mine.society_id
       and lower(taken.username) = v_username
       and taken.id <> mine.id
      where mine.user_id = auth.uid()
         or (mine.user_id is null and lower(mine.email) = lower(auth.jwt() ->> 'email'))
  ) then
    raise exception 'That username is already taken in this stokvel';
  end if;
  update public.members
      set username = v_username,
          user_id = auth.uid()
   where user_id = auth.uid()
       or (user_id is null and lower(email) = lower(auth.jwt() ->> 'email'));
  if not found then
    raise exception 'No member profile is linked to this account';
  end if;
end;
$$;

revoke all on function public.set_my_username(text) from public, anon;
grant execute on function public.set_my_username(text) to authenticated;
