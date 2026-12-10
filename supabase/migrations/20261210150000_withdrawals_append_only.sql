-- Withdrawals are a permanent record: once initiated they can't be edited or deleted, by the app or
-- by anyone with the service key. Only new rows can be added.
create or replace function public.withdrawals_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Withdrawals can''t be edited or deleted once initiated.' using errcode = 'P0001';
end;
$$;

drop trigger if exists withdrawals_no_update on public.withdrawals;
create trigger withdrawals_no_update
  before update or delete on public.withdrawals
  for each row execute function public.withdrawals_append_only();

-- TRUNCATE skips row triggers, so it's blocked separately.
drop trigger if exists withdrawals_no_truncate on public.withdrawals;
create trigger withdrawals_no_truncate
  before truncate on public.withdrawals
  for each statement execute function public.withdrawals_append_only();

revoke all on function public.withdrawals_append_only() from public, anon, authenticated;
