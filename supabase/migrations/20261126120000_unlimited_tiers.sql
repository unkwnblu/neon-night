-- Unlimited tiers: a null quantity means there's no cap on how many can be sold.
alter table public.ticket_tiers alter column quantity drop not null;
alter table public.ticket_tiers drop constraint if exists ticket_tiers_quantity_check;
alter table public.ticket_tiers add constraint ticket_tiers_quantity_check check (quantity is null or quantity > 0);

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

  insert into public.ticket_sales (tier_id, buyer_name, buyer_email, quantity, unit_price_naira, payment_method, note, paid_at)
  values (p_tier_id, p_buyer_name, lower(p_buyer_email), p_quantity, v_tier.price_naira, p_payment_method, nullif(p_note, ''), now())
  returning * into v_sale;
  return v_sale;
end;
$$;

create or replace function public.reserve_online_sale(
  p_tier_id uuid,
  p_buyer_name text,
  p_buyer_email text,
  p_quantity integer,
  p_hold_minutes integer
) returns public.ticket_sales
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tier public.ticket_tiers;
  v_sale public.ticket_sales;
  v_left integer;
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

  insert into public.ticket_sales
    (tier_id, buyer_name, buyer_email, quantity, unit_price_naira, payment_method, source, status, hold_expires_at)
  values
    (p_tier_id, p_buyer_name, lower(p_buyer_email), p_quantity, v_tier.price_naira, 'online', 'online', 'pending',
     now() + make_interval(mins => p_hold_minutes))
  returning * into v_sale;
  return v_sale;
end;
$$;

create or replace function public.mark_online_sale_paid(p_checkout_id text)
returns public.ticket_sales
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_sale public.ticket_sales;
  v_tier public.ticket_tiers;
begin
  select * into v_sale from public.ticket_sales where checkout_id = p_checkout_id for update;
  if not found or v_sale.status in ('paid', 'refunded') then
    return v_sale;
  end if;

  select * into v_tier from public.ticket_tiers where id = v_sale.tier_id for update;
  update public.ticket_sales
  set status = 'paid',
      paid_at = now(),
      -- An unlimited tier can't be oversold.
      oversold = v_tier.quantity is not null
                 and public.tickets_taken(v_sale.tier_id, v_sale.id) + v_sale.quantity > v_tier.quantity
  where id = v_sale.id
  returning * into v_sale;
  return v_sale;
end;
$$;
