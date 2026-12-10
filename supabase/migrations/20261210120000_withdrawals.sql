-- Money taken out of the ticket revenue (e.g. a Bachs payout to a bank account, or cash taken),
-- logged from /admin/withdrawals so the admin can see what's been withdrawn and what's left.
-- account: 'main' is the revenue admins see; 'publicity' is the owner-only publicity fund.
create table if not exists public.withdrawals (
  id uuid primary key default gen_random_uuid(),
  amount_naira integer not null check (amount_naira > 0),
  account text not null default 'main' check (account in ('main', 'publicity')),
  -- The day the money left, in Lagos.
  withdrawn_on date not null,
  taken_by text not null check (char_length(taken_by) between 1 and 80),
  note text check (char_length(note) <= 200),
  logged_by text not null check (logged_by in ('owner', 'admin')),
  created_at timestamptz not null default now()
);

create index if not exists withdrawals_day_idx on public.withdrawals (withdrawn_on desc, created_at desc);

-- Same lock-down as the other tables: only the server's service role key gets in.
alter table public.withdrawals enable row level security;
