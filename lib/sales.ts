import "server-only";
import { connection } from "next/server";
import { supabase } from "./supabase";
import { isComp, lagosDay, ticketsLeft, type PaymentMethod, type Sale, type SaleInput, type TicketTier } from "./ticket-types";
import { getAllTiers } from "./tickets";

type SaleRow = {
  id: string;
  tier_id: string;
  buyer_name: string;
  buyer_email: string;
  quantity: number;
  group_size: number;
  unit_price_naira: number;
  discount_naira: number;
  discount_code: string | null;
  discount_percent: number | null;
  total_naira: number;
  payment_method: PaymentMethod;
  note: string | null;
  status: Sale["status"];
  source: Sale["source"];
  oversold: boolean;
  hold_expires_at: string | null;
  created_at: string;
  tickets_sent_at: string | null;
  email_error: string | null;
  publicity: boolean;
  publicity_note: string | null;
  ticket_tiers: { name: string } | null;
};

const fromRow = (r: SaleRow): Sale => ({
  id: r.id,
  tierId: r.tier_id,
  tierName: r.ticket_tiers?.name ?? "Deleted tier",
  buyerName: r.buyer_name,
  buyerEmail: r.buyer_email,
  quantity: r.quantity,
  groupSize: r.group_size,
  unitPriceNaira: r.unit_price_naira,
  discountNaira: r.discount_naira,
  discountCode: r.discount_code,
  discountPercent: r.discount_percent,
  totalNaira: r.total_naira,
  paymentMethod: r.payment_method,
  note: r.note,
  status: r.status,
  source: r.source,
  oversold: r.oversold,
  createdAt: new Date(r.created_at).toISOString(),
  emailed: Boolean(r.tickets_sent_at),
  emailError: r.email_error,
  publicity: r.publicity,
  publicityNote: r.publicity_note,
});

/** Records a sale; the database refuses it if the tier doesn't have enough tickets left. */
export async function recordSale(input: SaleInput): Promise<string> {
  const { data, error } = await supabase().rpc("record_ticket_sale", {
    p_tier_id: input.tierId,
    p_buyer_name: input.buyerName,
    p_buyer_email: input.buyerEmail,
    p_quantity: input.quantity,
    p_payment_method: input.paymentMethod,
    p_note: input.note,
  });
  if (error) {
    // P0001/P0002 are our own friendly messages from record_ticket_sale.
    throw new Error(error.code === "P0001" || error.code === "P0002" ? error.message : `Couldn't record the sale: ${error.message}`);
  }
  return (data as { id: string }).id;
}

/** Marks a sale refunded, which puts its tickets back on sale. */
export async function refundSale(id: string) {
  const { error } = await supabase()
    .from("ticket_sales")
    .update({ status: "refunded", refunded_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "paid");
  if (error) throw new Error(error.message);
  // Refunded tickets stop working at the door.
  const { error: voidError } = await supabase().from("tickets").update({ void: true }).eq("sale_id", id);
  if (voidError) throw new Error(voidError.message);
}

/**
 * sold / held / remaining count tickets as the tier sells them, so for a group tier they're groups.
 * remaining is null for an unlimited tier.
 */
export type TierStats = TicketTier & { sold: number; held: number; remaining: number | null; revenue: number };
export type DayPoint = { day: string; tickets: number; revenue: number };

export type Dashboard = {
  tiers: TierStats[];
  sales: Sale[];
  /** sold / held / capacity / remaining here count people (a Group of 5 is 5), i.e. tickets issued. */
  totals: {
    revenue: number;
    /** Tickets out: for the owner, complimentary ones included; for admins, paid ones only. */
    sold: number;
    /** Tickets paid for, complimentary ones never included. */
    paidTickets: number;
    held: number;
    /** Owner only (zero for admins): complimentary (promo) tickets given out, in people, and how many orders. */
    comps: number;
    compOrders: number;
    /** null when any tier is unlimited, so there's no overall cap. */
    capacity: number | null;
    remaining: number | null;
    orders: number;
    refunds: number;
    online: number;
    oversold: number;
    /** Owner view only (zero for admins): money moved to the publicity fund, and what's left. */
    publicity: number;
    publicityOrders: number;
    mainBalance: number;
  };
  byMethod: { method: PaymentMethod; revenue: number; orders: number }[];
  daily: DayPoint[];
  loadedAt: number;
};

/**
 * Everything the admin dashboard shows. Never cached.
 * Publicity-fund sales still count towards each tier's tickets sold (so availability stays right),
 * but only the owner sees them as sales or money; for admins they're left out of the list and totals.
 */
export async function getDashboard({ owner = false }: { owner?: boolean } = {}): Promise<Dashboard> {
  await connection();
  const [{ tiers, loadedAt }, salesResult] = await Promise.all([
    getAllTiers(),
    supabase()
      .from("ticket_sales")
      .select(
        "id, tier_id, buyer_name, buyer_email, quantity, group_size, unit_price_naira, discount_naira, discount_code, discount_percent, total_naira, payment_method, note, status, source, oversold, hold_expires_at, created_at, tickets_sent_at, email_error, publicity, publicity_note, ticket_tiers(name)",
      )
      .order("created_at", { ascending: false })
      .limit(5000),
  ]);
  if (salesResult.error) throw new Error(`Could not load sales: ${salesResult.error.message}`);
  const rows = salesResult.data as unknown as SaleRow[];
  const allSales = rows.map(fromRow);
  // Every order whose tickets are live: paid ones and complimentary (promo) ones.
  const allPaid = allSales.filter((s) => s.status === "paid");
  // What this viewer may see as sales and money.
  // Admins never see publicity-fund sales or complimentary (promo) tickets: both are owner only.
  const sales = owner
    ? allSales
    : allSales.filter((s) => !s.publicity && !isComp(s)).map((s) => ({ ...s, publicity: false, publicityNote: null }));
  // Paid orders are money in; complimentary ones are kept apart and never count as paid or revenue.
  const paid = sales.filter((s) => s.status === "paid" && !isComp(s));
  const comps = sales.filter((s) => s.status === "paid" && isComp(s));
  const publicityPaid = owner ? allPaid.filter((s) => s.publicity && !isComp(s)) : [];
  // Online orders still inside their payment window hold tickets too.
  const holding = rows.filter((r) => r.status === "pending" && r.hold_expires_at && Date.parse(r.hold_expires_at) > loadedAt);

  const tierStats: TierStats[] = tiers.map((t) => {
    const mine = paid.filter((s) => s.tierId === t.id);
    // Tickets taken counts every live order (publicity and complimentary included), so stock stays right.
    const sold = allPaid.filter((s) => s.tierId === t.id).reduce((n, s) => n + s.quantity, 0);
    const held = holding.filter((r) => r.tier_id === t.id).reduce((n, r) => n + r.quantity, 0);
    return { ...t, sold, held, remaining: ticketsLeft(t.quantity, sold + held), revenue: mine.reduce((n, s) => n + s.totalNaira, 0) };
  });

  const byMethod = new Map<PaymentMethod, { revenue: number; orders: number }>();
  for (const s of paid) {
    const m = byMethod.get(s.paymentMethod) ?? { revenue: 0, orders: 0 };
    m.revenue += s.totalNaira;
    m.orders += 1;
    byMethod.set(s.paymentMethod, m);
  }

  // One point per Lagos calendar day, from the first sale (at most 30 days back) to today, gaps filled with zero.
  const perDay = new Map<string, DayPoint>();
  for (const s of paid) {
    const day = lagosDay(s.createdAt);
    const p = perDay.get(day) ?? { day, tickets: 0, revenue: 0 };
    p.tickets += s.quantity * s.groupSize;
    p.revenue += s.totalNaira;
    perDay.set(day, p);
  }
  const daily: DayPoint[] = [];
  if (paid.length) {
    const today = lagosDay(loadedAt);
    const first = [...perDay.keys()].sort()[0];
    const start = Math.max(Date.parse(`${first}T00:00:00Z`), Date.parse(`${today}T00:00:00Z`) - 29 * 86400_000);
    for (let t = start; t <= Date.parse(`${today}T00:00:00Z`); t += 86400_000) {
      const day = new Date(t).toISOString().slice(0, 10);
      daily.push(perDay.get(day) ?? { day, tickets: 0, revenue: 0 });
    }
  }

  // Headline numbers count people, so a Group of 5 counts as 5. Sold uses each sale's own group size.
  const capacity = tierStats.some((t) => t.quantity === null)
    ? null
    : tierStats.reduce((n, t) => n + (t.quantity ?? 0) * t.groupSize, 0);
  const issued = allPaid.reduce((n, s) => n + s.quantity * s.groupSize, 0);
  const compPeople = allSales.filter((s) => s.status === "paid" && isComp(s)).reduce((n, s) => n + s.quantity * s.groupSize, 0);
  const paidTickets = issued - compPeople;
  // The owner's "tickets sold" counts complimentary tickets too; admins don't know about them.
  const sold = owner ? issued : paidTickets;
  const held = tierStats.reduce((n, t) => n + t.held * t.groupSize, 0);
  const revenue = paid.reduce((n, s) => n + s.totalNaira, 0);
  const publicity = publicityPaid.reduce((n, s) => n + s.totalNaira, 0);
  return {
    tiers: tierStats,
    sales,
    totals: {
      revenue,
      sold,
      held,
      capacity,
      remaining: capacity === null ? null : Math.max(capacity - issued - held, 0),
      paidTickets,
      comps: owner ? compPeople : 0,
      compOrders: comps.length,
      orders: paid.length,
      refunds: sales.filter((s) => s.status === "refunded" && !isComp(s)).length,
      online: paid.filter((s) => s.source === "online").length,
      oversold: paid.filter((s) => s.oversold).length,
      publicity,
      publicityOrders: publicityPaid.length,
      mainBalance: revenue - publicity,
    },
    byMethod: [...byMethod.entries()].map(([method, m]) => ({ method, ...m })).sort((a, b) => b.revenue - a.revenue),
    daily,
    loadedAt,
  };
}

/** Owner only: moves a paid sale into (or back out of) the publicity fund. */
export async function setPublicity(id: string, on: boolean, note: string | null) {
  const { error } = await supabase()
    .from("ticket_sales")
    .update(on ? { publicity: true, publicity_at: new Date().toISOString(), publicity_note: note } : { publicity: false, publicity_at: null, publicity_note: null })
    .eq("id", id);
  if (error) throw new Error(error.message);
}
