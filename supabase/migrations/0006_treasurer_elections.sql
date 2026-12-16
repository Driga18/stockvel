-- Run after migrations 0001 and 0003–0005.
create table public.treasurer_elections (
  id uuid primary key default gen_random_uuid(),
  society_id uuid not null references public.societies(id) on delete cascade,
  started_by uuid not null references public.members(id),
  runoff_of uuid references public.treasurer_elections(id),
  status text not null default 'open' check (status in ('open', 'elected', 'tied', 'cancelled')),
  winner_id uuid references public.members(id),
  ends_at timestamptz not null default (now() + interval '7 days'),
  created_at timestamptz not null default now()
);

create unique index treasurer_elections_one_open_per_society
  on public.treasurer_elections (society_id) where status = 'open';
create unique index treasurer_elections_one_runoff_per_round
  on public.treasurer_elections (runoff_of) where runoff_of is not null;

create table public.treasurer_election_candidates (
  election_id uuid not null references public.treasurer_elections(id) on delete cascade,
  candidate_member_id uuid not null references public.members(id),
  nominated_at timestamptz not null default now(),
  primary key (election_id, candidate_member_id)
);

create table public.treasurer_election_votes (
  election_id uuid not null references public.treasurer_elections(id) on delete cascade,
  voter_member_id uuid not null references public.members(id),
  candidate_member_id uuid not null references public.members(id),
  cast_at timestamptz not null default now(),
  primary key (election_id, voter_member_id)
);
create index treasurer_election_votes_tally_idx
  on public.treasurer_election_votes (election_id, candidate_member_id);

alter table public.treasurer_elections enable row level security;
alter table public.treasurer_election_candidates enable row level security;
alter table public.treasurer_election_votes enable row level security;

create policy treasurer_elections_read on public.treasurer_elections
  for select to authenticated using (public.is_member(society_id));
create policy treasurer_candidates_read on public.treasurer_election_candidates
  for select to authenticated using (
    exists (
      select 1 from public.treasurer_elections e
       where e.id = election_id and public.is_member(e.society_id)
    )
  );

grant select on public.treasurer_elections, public.treasurer_election_candidates to authenticated;
revoke all on public.treasurer_election_votes from public, anon, authenticated;

create or replace function public.start_treasurer_election(p_society uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_started_by uuid;
  v_election_id uuid;
begin
  if not public.has_role(p_society, array['chair', 'secretary']) then
    raise exception 'Only the Chairperson or Secretary can start a Treasurer election';
  end if;
  v_started_by := public.my_member_id(p_society);

  perform 1 from public.societies where id = p_society for update;
  if exists (select 1 from public.treasurer_elections where society_id = p_society and status = 'open') then
    raise exception 'A Treasurer election is already open';
  end if;

  insert into public.treasurer_elections (society_id, started_by)
  values (p_society, v_started_by)
  returning id into v_election_id;
  return v_election_id;
exception
  when unique_violation then
    raise exception 'A Treasurer election is already open';
end;
$$;

create or replace function public.nominate_for_treasurer(p_election uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_society uuid;
  v_runoff_of uuid;
  v_member_id uuid;
begin
  select society_id, runoff_of into v_society, v_runoff_of
    from public.treasurer_elections
   where id = p_election and status = 'open' and ends_at > now();
  if not found then
    raise exception 'This Treasurer election is not accepting nominations';
  end if;
  if v_runoff_of is not null then
    raise exception 'Runoff candidates are already set';
  end if;

  select id into v_member_id
    from public.members
   where society_id = v_society and user_id = auth.uid()
     and status = 'active' and role = 'member';
  if v_member_id is null then
    raise exception 'Only active members can stand as Treasurer candidates';
  end if;

  insert into public.treasurer_election_candidates (election_id, candidate_member_id)
  values (p_election, v_member_id)
  on conflict do nothing;
end;
$$;

create or replace function public.cast_treasurer_vote(p_election uuid, p_candidate uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_society uuid;
  v_voter uuid;
begin
  select society_id into v_society
    from public.treasurer_elections
   where id = p_election and status = 'open' and ends_at > now();
  if not found then
    raise exception 'This Treasurer election is closed';
  end if;

  select id into v_voter
    from public.members
   where society_id = v_society and user_id = auth.uid() and status = 'active';
  if v_voter is null then
    raise exception 'Only active members can vote';
  end if;
  if not exists (
    select 1 from public.treasurer_election_candidates c
    join public.members m on m.id = c.candidate_member_id
     where c.election_id = p_election and c.candidate_member_id = p_candidate
       and m.society_id = v_society and m.status = 'active' and m.role = 'member'
  ) then
    raise exception 'Choose an active nominated candidate';
  end if;

  insert into public.treasurer_election_votes (election_id, voter_member_id, candidate_member_id)
  values (p_election, v_voter, p_candidate);
exception
  when unique_violation then
    raise exception 'You have already voted in this election';
end;
$$;

create or replace function public.my_treasurer_vote(p_election uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_society uuid;
  v_voter uuid;
  v_candidate uuid;
begin
  select society_id into v_society from public.treasurer_elections where id = p_election;
  if v_society is null or not public.is_member(v_society) then
    raise exception 'You are not a member of this election';
  end if;
  v_voter := public.my_member_id(v_society);
  select candidate_member_id into v_candidate
    from public.treasurer_election_votes
   where election_id = p_election and voter_member_id = v_voter;
  return v_candidate;
end;
$$;

create or replace function public.treasurer_election_candidates(p_election uuid)
returns table(candidate_id uuid, username text, full_name text)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_society uuid;
begin
  select society_id into v_society from public.treasurer_elections where id = p_election;
  if v_society is null or not public.is_member(v_society) then
    raise exception 'You are not a member of this election';
  end if;
  return query
    select m.id, m.username, m.full_name
      from public.treasurer_election_candidates c
      join public.members m on m.id = c.candidate_member_id
     where c.election_id = p_election
       and m.status = 'active' and m.role = 'member'
     order by m.full_name;
end;
$$;

create or replace function public.treasurer_election_results(p_election uuid)
returns table(candidate_id uuid, username text, full_name text, votes bigint)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_society uuid;
  v_status text;
begin
  select society_id, status into v_society, v_status
    from public.treasurer_elections where id = p_election;
  if v_society is null or not public.is_member(v_society) then
    raise exception 'You are not a member of this election';
  end if;
  if v_status not in ('elected', 'tied', 'cancelled') then
    raise exception 'Results are available after the election closes';
  end if;
  return query
    select m.id, m.username, m.full_name, count(v.voter_member_id)
      from public.treasurer_election_candidates c
      join public.members m on m.id = c.candidate_member_id
      left join public.treasurer_election_votes v
        on v.election_id = c.election_id and v.candidate_member_id = c.candidate_member_id
     where c.election_id = p_election
     group by m.id, m.username, m.full_name
     order by count(v.voter_member_id) desc, m.full_name;
end;
$$;

create or replace function public.close_treasurer_election(p_election uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_election public.treasurer_elections;
  v_top_votes bigint;
  v_top_count integer;
  v_winner uuid;
begin
  select * into v_election from public.treasurer_elections where id = p_election for update;
  if not found or v_election.status <> 'open' then
    raise exception 'This Treasurer election is not open';
  end if;
  if not public.has_role(v_election.society_id, array['chair', 'secretary']) then
    raise exception 'Only the Chairperson or Secretary can close an election';
  end if;
  if now() < v_election.ends_at then
    raise exception 'The election cannot close before its seven-day voting period ends';
  end if;
  perform 1 from public.societies where id = v_election.society_id for update;

  select max(score.vote_count) into v_top_votes
    from (
      select c.candidate_member_id, count(v.voter_member_id) as vote_count
        from public.treasurer_election_candidates c
        join public.members m on m.id = c.candidate_member_id
        left join public.treasurer_election_votes v
          on v.election_id = c.election_id and v.candidate_member_id = c.candidate_member_id
       where c.election_id = p_election and m.status = 'active' and m.role = 'member'
       group by c.candidate_member_id
    ) score;

  if coalesce(v_top_votes, 0) = 0 then
    update public.treasurer_elections set status = 'cancelled' where id = p_election;
    return 'cancelled';
  end if;

  select count(*) into v_top_count
    from (
      select c.candidate_member_id, count(v.voter_member_id) as vote_count
        from public.treasurer_election_candidates c
        join public.members m on m.id = c.candidate_member_id
        left join public.treasurer_election_votes v
          on v.election_id = c.election_id and v.candidate_member_id = c.candidate_member_id
       where c.election_id = p_election and m.status = 'active' and m.role = 'member'
       group by c.candidate_member_id
    ) score
   where score.vote_count = v_top_votes;

  if v_top_count > 1 then
    update public.treasurer_elections set status = 'tied' where id = p_election;
    return 'tied';
  end if;

  select score.candidate_member_id into v_winner
    from (
      select c.candidate_member_id, count(v.voter_member_id) as vote_count
        from public.treasurer_election_candidates c
        join public.members m on m.id = c.candidate_member_id
        left join public.treasurer_election_votes v
          on v.election_id = c.election_id and v.candidate_member_id = c.candidate_member_id
       where c.election_id = p_election and m.status = 'active' and m.role = 'member'
       group by c.candidate_member_id
    ) score
   where score.vote_count = v_top_votes
   limit 1;

  update public.members set role = 'member'
   where society_id = v_election.society_id and role = 'treasurer' and id <> v_winner;
  update public.members set role = 'treasurer' where id = v_winner;
  update public.treasurer_elections
     set status = 'elected', winner_id = v_winner
   where id = p_election;
  return 'elected';
end;
$$;

create or replace function public.start_treasurer_runoff(p_election uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_previous public.treasurer_elections;
  v_started_by uuid;
  v_runoff_id uuid;
  v_candidate_count integer;
begin
  select * into v_previous from public.treasurer_elections where id = p_election for update;
  if not found or v_previous.status <> 'tied' then
    raise exception 'A runoff can only follow a tied Treasurer election';
  end if;
  if not public.has_role(v_previous.society_id, array['chair', 'secretary']) then
    raise exception 'Only the Chairperson or Secretary can start a runoff';
  end if;
  v_started_by := public.my_member_id(v_previous.society_id);

  insert into public.treasurer_elections (society_id, started_by, runoff_of)
  values (v_previous.society_id, v_started_by, p_election)
  returning id into v_runoff_id;

  insert into public.treasurer_election_candidates (election_id, candidate_member_id)
  select v_runoff_id, score.candidate_member_id
    from (
      select c.candidate_member_id, count(v.voter_member_id) as vote_count
        from public.treasurer_election_candidates c
        join public.members m on m.id = c.candidate_member_id
        left join public.treasurer_election_votes v
          on v.election_id = c.election_id and v.candidate_member_id = c.candidate_member_id
       where c.election_id = p_election and m.status = 'active' and m.role = 'member'
       group by c.candidate_member_id
    ) score
   where score.vote_count > 0
     and score.vote_count = (
       select max(tally.vote_count)
         from (
           select count(v.voter_member_id) as vote_count
             from public.treasurer_election_candidates c
             join public.members m on m.id = c.candidate_member_id
             left join public.treasurer_election_votes v
               on v.election_id = c.election_id and v.candidate_member_id = c.candidate_member_id
            where c.election_id = p_election and m.status = 'active' and m.role = 'member'
            group by c.candidate_member_id
         ) tally
     );
  get diagnostics v_candidate_count = row_count;
  if v_candidate_count < 2 then
    raise exception 'A tied election must have at least two eligible candidates for a runoff';
  end if;
  return v_runoff_id;
exception
  when unique_violation then
    raise exception 'A runoff election is already open or has already started';
end;
$$;

revoke all on function public.start_treasurer_election(uuid) from public, anon;
revoke all on function public.nominate_for_treasurer(uuid) from public, anon;
revoke all on function public.cast_treasurer_vote(uuid, uuid) from public, anon;
revoke all on function public.my_treasurer_vote(uuid) from public, anon;
revoke all on function public.treasurer_election_candidates(uuid) from public, anon;
revoke all on function public.treasurer_election_results(uuid) from public, anon;
revoke all on function public.close_treasurer_election(uuid) from public, anon;
revoke all on function public.start_treasurer_runoff(uuid) from public, anon;
grant execute on function public.start_treasurer_election(uuid) to authenticated;
grant execute on function public.nominate_for_treasurer(uuid) to authenticated;
grant execute on function public.cast_treasurer_vote(uuid, uuid) to authenticated;
grant execute on function public.my_treasurer_vote(uuid) to authenticated;
grant execute on function public.treasurer_election_candidates(uuid) to authenticated;
grant execute on function public.treasurer_election_results(uuid) to authenticated;
grant execute on function public.close_treasurer_election(uuid) to authenticated;
grant execute on function public.start_treasurer_runoff(uuid) to authenticated;

create or replace function public.admin_update_member(p_id uuid, p_role text, p_status text)
returns public.members
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  m public.members;
begin
  select * into m from public.members where id = p_id for update;
  if not public.has_role(m.society_id, array['chair','secretary']) then
    raise exception 'Only the chair or secretary can manage members';
  end if;
  if m.id = public.my_member_id(m.society_id) and p_role is distinct from m.role then
    raise exception 'You cannot change your own role';
  end if;
  if (m.role = 'treasurer' and p_role is not null and p_role <> 'treasurer')
     or (p_role = 'treasurer' and m.role <> 'treasurer') then
    raise exception 'The Treasurer role can only be changed by a member election';
  end if;
  update public.members
     set role = coalesce(p_role, role), status = coalesce(p_status, status)
   where id = p_id returning * into m;
  return m;
end;
$$;

revoke all on function public.admin_update_member(uuid, text, text) from public, anon;
grant execute on function public.admin_update_member(uuid, text, text) to authenticated;

drop policy if exists mem_admin_write on public.members;
create policy mem_admin_insert on public.members for insert
  with check (
    public.has_role(society_id, array['chair','secretary'])
    and role <> 'treasurer'
  );
create policy mem_admin_update on public.members for update
  using (public.has_role(society_id, array['chair','secretary']))
  with check (public.has_role(society_id, array['chair','secretary']));
