-- Group (combo) tickets and discount codes.
--
-- Group tickets: a tier can admit several people per ticket ("Group of 5"). Its price is for the
-- whole group and its quantity counts groups, so nothing about stock changes; only the number of
-- tickets (QR codes) issued per order does. Each sale keeps the group size it was sold with, so
-- editing a tier later never changes how many people an existing order admits.
--
-- Discount codes: a percentage off the order, checked and applied in the database when the order is
-- reserved, so the browser never decides the price. A code can optionally have a use limit, an
-- expiry, a list of tiers it works on, and a one-per-buyer rule. A 100% code makes a free order,
-- which is marked paid straight away instead of going to Bachs.
--
-- Safe to run before the matching app code is deployed: the existing app keeps working against it.

-- ---------- Group tickets ----------

alter table public.ticket_tiers
  add column if not exists group_size integer not null default 1 check (group_size between 1 and 20);

alter table public.ticket_sales
  add column if not exists group_size integer not null default 1 check (group_size between 1 and 20);

-- Keeps any single order to a sane number of people (e.g. 10 Groups of 10).
alter table public.ticket_sales drop constraint if exists ticket_sales_people_check;
alter table public.ticket_sales add constraint ticket_sales_people_check check (quantity * group_size <= 100);

-- ---------- Discount codes ----------

create table if not exists public.discount_codes (
  id uuid primary key default gen_random_uuid(),
  -- Stored upper-case; buyers can type it in any case.
  code text not null unique check (code ~ '^[A-Z0-9][A-Z0-9_-]{2,23}$'),
  percent_off integer not null check (percent_off between 1 and 100),
  -- Optional limits. null means no limit.
  max_uses integer check (max_uses is null or max_uses > 0),
  expires_at timestamptz,
  -- null means every tier.
  tier_ids uuid[] check (tier_ids is null or cardinality(tier_ids) > 0),
  one_per_email boolean not null default false,
  is_active boolean not null default true,
  note text check (char_length(note) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Same lock-down as the other tables: only the server's service role key gets in.
alter table public.discount_codes enable row level security;

-- What each order got off. The code text and percent are copied onto the order so its history
-- survives the code being edited or deleted later.
alter table public.ticket_sales
  add column if not exists discount_code_id uuid references public.discount_codes (id) on delete set null,
  add column if not exists discount_code text,
  add column if not exists discount_percent integer check (discount_percent between 1 and 100),
  add column if not exists discount_naira integer not null default 0 check (discount_naira >= 0);

create index if not exists ticket_sales_discount_idx on public.ticket_sales (discount_code_id)
  where discount_code_id is not null;

-- total_naira becomes "what was actually charged". It's a generated column, so it has to be rebuilt
-- with the discount taken off. Skipped if this migration has already run.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'ticket_sales' and column_name = 'total_naira'
      and generation_expression like '%discount_naira%'
  ) then
    alter table public.ticket_sales drop column if exists total_naira;
    alter table public.ticket_sales
      add column total_naira integer generated always as (quantity * unit_price_naira - discount_naira) stored;
  end if;
end $$;

alter table public.ticket_sales drop constraint if exists ticket_sales_discount_within_total;
alter table public.ticket_sales add constraint ticket_sales_discount_within_total
  check (discount_naira <= quantity * unit_price_naira);

-- Orders using a code right now: paid ones plus checkouts still inside their payment window.
-- With p_email, only that buyer's orders (for the one-per-email rule).
create or replace function public.discount_uses(p_code_id uuid, p_email text default null)
returns integer
language sql
stable
set search_path = ''
as $$
  select count(*)::integer
  from public.ticket_sales
  where discount_code_id = p_code_id
    and (p_email is null or buyer_email = lower(btrim(p_email)))
    and (status = 'paid' or (status = 'pending' and hold_expires_at > now()));
$$;

-- Returns the code if it can be used on this tier by this buyer, or raises a message for the buyer.
-- p_lock holds the code row until the order is saved, so two buyers can't both take its last use.
create or replace function public.check_discount_code(
  p_code text,
  p_tier_id uuid,
  p_buyer_email text default null,
  p_lock boolean default false
) returns public.discount_codes
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_code public.discount_codes;
  v_tier_name text;
begin
  if p_lock then
    select * into v_code from public.discount_codes where code = upper(btrim(p_code)) for update;
  else
    select * into v_code from public.discount_codes where code = upper(btrim(p_code));
  end if;
  -- A switched-off code looks the same as a made-up one.
  if not found or not v_code.is_active then
    raise exception 'That code isn''t valid.' using errcode = 'P0001';
  end if;
  if v_code.expires_at is not null and now() >= v_code.expires_at then
    raise exception 'That code has expired.' using errcode = 'P0001';
  end if;
  if v_code.tier_ids is not null and not (p_tier_id = any (v_code.tier_ids)) then
    select name into v_tier_name from public.ticket_tiers where id = p_tier_id;
    raise exception 'That code can''t be used on %.', coalesce(v_tier_name, 'this ticket') using errcode = 'P0001';
  end if;
  if v_code.max_uses is not null and public.discount_uses(v_code.id) >= v_code.max_uses then
    raise exception 'That code has been fully used.' using errcode = 'P0001';
  end if;
  if v_code.one_per_email and nullif(btrim(coalesce(p_buyer_email, '')), '') is not null
     and public.discount_uses(v_code.id, p_buyer_email) > 0 then
    raise exception 'You''ve already used that code.' using errcode = 'P0001';
  end if;
  return v_code;
end;
$$;

-- Per code: orders using it (paid + live holds) and naira given away on paid orders. For /admin.
create or replace function public.discount_code_stats()
returns table (code_id uuid, uses integer, discount_naira integer)
language sql
stable
set search_path = ''
as $$
  select c.id,
         public.discount_uses(c.id),
         coalesce((select sum(s.discount_naira)::integer from public.ticket_sales s
                   where s.discount_code_id = c.id and s.status = 'paid'), 0)
  from public.discount_codes c;
$$;

-- ---------- Ordering functions ----------

-- Online orders now take an optional discount code. The old five-argument version is replaced so
-- calls can't be ambiguous; existing callers keep working because the new argument defaults to null.
drop function if exists public.reserve_online_sale(uuid, text, text, integer, integer);

create or replace function public.reserve_online_sale(
  p_tier_id uuid,
  p_buyer_name text,
  p_buyer_email text,
  p_quantity integer,
  p_hold_minutes integer,
  p_discount_code text default null
) returns public.ticket_sales
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tier public.ticket_tiers;
  v_code public.discount_codes;
  v_sale public.ticket_sales;
  v_left integer;
  v_subtotal integer;
  v_discount integer := 0;
  v_free boolean;
begin
  select * into v_tier from public.ticket_tiers where id = p_tier_id for update;
  if not found or v_tier.is_hidden then
    raise exception 'That ticket isn''t available.' using errcode = 'P0002';
  end if;
  if now() < v_tier.sales_start then
    raise exception '% isn''t on sale yet.', v_tier.name using errcode = 'P0001';
  end if;
  if v_tier.sales_end is not null and now() >= v_tier.sales_end then
    raise exception 'Sales for % have closed.', v_tier.name using errcode = 'P0001';
  end if;

  if v_tier.quantity is not null then
    v_left := v_tier.quantity - public.tickets_taken(p_tier_id);
    if p_quantity > v_left then
      if v_left <= 0 then
        raise exception '% is sold out.', v_tier.name using errcode = 'P0001';
      end if;
      raise exception 'Only % % ticket(s) left.', v_left, v_tier.name using errcode = 'P0001';
    end if;
  end if;

  v_subtotal := p_quantity * v_tier.price_naira;
  if nullif(btrim(coalesce(p_discount_code, '')), '') is not null then
    v_code := public.check_discount_code(p_discount_code, p_tier_id, p_buyer_email, true);
    -- Rounded to the nearest naira.
    v_discount := least(v_subtotal, (v_subtotal * v_code.percent_off + 50) / 100);
  end if;
  -- Nothing to pay (a 100% code, or a free tier): confirmed now, no checkout needed.
  v_free := v_subtotal - v_discount = 0;

  insert into public.ticket_sales
    (tier_id, buyer_name, buyer_email, quantity, unit_price_naira, group_size, payment_method, source,
     status, hold_expires_at, paid_at, discount_code_id, discount_code, discount_percent, discount_naira)
  values
    (p_tier_id, p_buyer_name, lower(p_buyer_email), p_quantity, v_tier.price_naira, v_tier.group_size, 'online', 'online',
     case when v_free then 'paid' else 'pending' end,
     case when v_free then null else now() + make_interval(mins => p_hold_minutes) end,
     case when v_free then now() else null end,
     v_code.id, v_code.code, v_code.percent_off, v_discount)
  returning * into v_sale;
  return v_sale;
end;
$$;

-- Admin-recorded sales also remember the tier's group size.
create or replace function public.record_ticket_sale(
  p_tier_id uuid,
  p_buyer_name text,
  p_buyer_email text,
  p_quantity integer,
  p_payment_method text,
  p_note text
) returns public.ticket_sales
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tier public.ticket_tiers;
  v_sale public.ticket_sales;
begin
  select * into v_tier from public.ticket_tiers where id = p_tier_id for update;
  if not found then
    raise exception 'That ticket tier no longer exists.' using errcode = 'P0002';
  end if;

  if v_tier.quantity is not null and public.tickets_taken(p_tier_id) + p_quantity > v_tier.quantity then
    raise exception 'Only % % ticket(s) left.', greatest(v_tier.quantity - public.tickets_taken(p_tier_id), 0), v_tier.name
      using errcode = 'P0001';
  end if;

  insert into public.ticket_sales
    (tier_id, buyer_name, buyer_email, quantity, unit_price_naira, group_size, payment_method, note, paid_at)
  values
    (p_tier_id, p_buyer_name, lower(p_buyer_email), p_quantity, v_tier.price_naira, v_tier.group_size,
     p_payment_method, nullif(p_note, ''), now())
  returning * into v_sale;
  return v_sale;
end;
$$;

revoke all on function public.discount_uses(uuid, text) from public, anon, authenticated;
revoke all on function public.check_discount_code(text, uuid, text, boolean) from public, anon, authenticated;
revoke all on function public.discount_code_stats() from public, anon, authenticated;
revoke all on function public.reserve_online_sale(uuid, text, text, integer, integer, text) from public, anon, authenticated;
revoke all on function public.record_ticket_sale(uuid, text, text, integer, text, text) from public, anon, authenticated;
grant execute on function public.discount_uses(uuid, text) to service_role;
grant execute on function public.check_discount_code(text, uuid, text, boolean) to service_role;
grant execute on function public.discount_code_stats() to service_role;
grant execute on function public.reserve_online_sale(uuid, text, text, integer, integer, text) to service_role;
grant execute on function public.record_ticket_sale(uuid, text, text, integer, text, text) to service_role;
