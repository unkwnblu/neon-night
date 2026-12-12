-- Complimentary (promo) tickets: recorded from /admin like a sale, but free. The tickets work at the
-- door and take a place in the tier like any other, but the order is never counted as a paid order
-- or as revenue. Marked by payment_method = 'complimentary'; its price is saved as 0.

alter table public.ticket_sales drop constraint if exists ticket_sales_payment_method_check;
alter table public.ticket_sales add constraint ticket_sales_payment_method_check
  check (payment_method in ('cash', 'transfer', 'pos', 'other', 'online', 'complimentary'));

-- Same as before, except a complimentary order is saved at ₦0.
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
    (p_tier_id, p_buyer_name, lower(p_buyer_email), p_quantity,
     case when p_payment_method = 'complimentary' then 0 else v_tier.price_naira end,
     v_tier.group_size, p_payment_method, nullif(p_note, ''), now())
  returning * into v_sale;
  return v_sale;
end;
$$;

revoke all on function public.record_ticket_sale(uuid, text, text, integer, text, text) from public, anon, authenticated;
grant execute on function public.record_ticket_sale(uuid, text, text, integer, text, text) to service_role;
