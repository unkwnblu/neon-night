"use client";

import { useMemo, useRef, useState } from "react";
import { formatDay, formatLagos, formatNaira, isComp, lagosDay, PAYMENT_METHODS, type Sale } from "@/lib/ticket-types";
import { refundSaleAction, resendEmailsAction } from "./actions";
import { IconClose, IconSearch } from "./ui/Icons";

const PAGE = 50;
/** A sale's status as shown here: complimentary (promo) orders get their own, apart from paid ones. */
type Shown = Sale["status"] | "comp";
const shownStatus = (s: Sale): Shown => (s.status === "paid" && isComp(s) ? "comp" : s.status);
type Filter = "all" | Shown;
const FILTERS: [Filter, string][] = [
  ["all", "All"],
  ["paid", "Paid"],
  ["comp", "Complimentary"],
  ["pending", "Awaiting payment"],
  ["refunded", "Refunded"],
  ["expired", "Expired"],
];

/** Same filters for the Complimentary page, worded for free tickets. */
const COMP_FILTERS: [Filter, string][] = [
  ["all", "All"],
  ["comp", "Active"],
  ["refunded", "Cancelled"],
];

const STATUS: Record<Shown, { label: string; cls: string }> = {
  paid: { label: "Paid", cls: "ad-pill-on-sale" },
  comp: { label: "Complimentary", cls: "ad-pill-comp" },
  pending: { label: "Awaiting payment", cls: "ad-pill-upcoming" },
  refunded: { label: "Refunded", cls: "" },
  expired: { label: "Expired", cls: "" },
};

/** A cancelled complimentary ticket reads "Cancelled" rather than "Refunded": no money changed hands. */
const statusPill = (s: Sale) =>
  isComp(s) && s.status === "refunded" ? { label: "Cancelled", cls: "" } : STATUS[shownStatus(s)];

const qty = (s: Sale) => (s.groupSize > 1 ? `${s.quantity} × group of ${s.groupSize}` : `${s.quantity} × ${s.quantity === 1 ? "ticket" : "tickets"}`);
const naira = (n: number) => (n ? formatNaira(n) : "₦0");

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

/** "7:34 am", Lagos time. */
const timeOf = (iso: string) =>
  new Intl.DateTimeFormat("en-NG", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Africa/Lagos" }).format(new Date(iso));

/** "Today", "Yesterday", or "Mon, 30 Nov". */
function dayLabel(day: string, today: string) {
  if (day === today) return "Today";
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86400_000).toISOString().slice(0, 10);
  if (day === yesterday) return "Yesterday";
  const weekday = new Intl.DateTimeFormat("en-NG", { weekday: "short", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
  return `${weekday}, ${formatDay(day)}`;
}

/** Email state for a paid order, or null when it doesn't apply. */
function emailState(s: Sale): { label: string; tone: "ok" | "bad" | "muted" } | null {
  if (s.status !== "paid") return null;
  if (s.emailError && !s.emailed) return { label: "Email failed", tone: "bad" };
  if (s.emailed) return { label: "Tickets emailed", tone: "ok" };
  return { label: "Not emailed yet", tone: "muted" };
}

/** `comp` lists complimentary (promo) tickets instead of sales, on their own page. */
export function SalesTable({ sales, comp = false }: { sales: Sale[]; comp?: boolean }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  // "" = every ticket type.
  const [tier, setTier] = useState("");
  const [shown, setShown] = useState(PAGE);
  // By id, so the panel shows fresh data after a refund or resend refreshes the list.
  const [openId, setOpenId] = useState<string | null>(null);
  const open = openId ? (sales.find((x) => x.id === openId) ?? null) : null;
  const dialog = useRef<HTMLDialogElement>(null);

  // Status counts follow the ticket type picked, so "Paid 12" means 12 paid of that type.
  const counts = useMemo(() => {
    const ofTier = tier ? sales.filter((s) => s.tierId === tier) : sales;
    const c: Record<Filter, number> = { all: ofTier.length, paid: 0, comp: 0, pending: 0, refunded: 0, expired: 0 };
    for (const s of ofTier) c[shownStatus(s)]++;
    return c;
  }, [sales, tier]);

  // Ticket types that have sales, with how many orders each, A to Z.
  const tiers = useMemo(() => {
    const m = new Map<string, { name: string; orders: number }>();
    for (const s of sales) {
      const t = m.get(s.tierId) ?? { name: s.tierName, orders: 0 };
      t.orders++;
      m.set(s.tierId, t);
    }
    return [...m.entries()].map(([id, t]) => ({ id, ...t })).sort((a, b) => a.name.localeCompare(b.name));
  }, [sales]);

  // Paid orders per ticket type: how many people bought each one.
  const breakdown = useMemo(() => {
    const m = new Map<string, { id: string; name: string; people: number; orders: number; revenue: number }>();
    for (const s of sales) {
      // Complimentary (promo) tickets aren't paid for, so they're left out.
      if (s.status !== "paid" || isComp(s)) continue;
      const t = m.get(s.tierId) ?? { id: s.tierId, name: s.tierName, people: 0, orders: 0, revenue: 0 };
      t.people += s.quantity * s.groupSize;
      t.orders++;
      t.revenue += s.totalNaira;
      m.set(s.tierId, t);
    }
    return [...m.values()].sort((a, b) => b.people - a.people);
  }, [sales]);
  const list = useRef<HTMLElement>(null);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sales.filter(
      (s) =>
        (filter === "all" || shownStatus(s) === filter) &&
        (!tier || s.tierId === tier) &&
        (!q || `${s.buyerName} ${s.buyerEmail} ${s.tierName} ${s.note ?? ""} ${s.discountCode ?? ""}`.toLowerCase().includes(q)),
    );
  }, [sales, query, filter, tier]);

  // Paid orders in the current filter, for the footer total.
  const paidMatches = useMemo(() => {
    const paid = matches.filter((s) => shownStatus(s) === "paid");
    return {
      orders: paid.length,
      tickets: paid.reduce((n, s) => n + s.quantity * s.groupSize, 0),
      total: paid.reduce((n, s) => n + s.totalNaira, 0),
    };
  }, [matches]);

  // Read once when the list mounts; used for the "Today" / "Yesterday" headings.
  const [today] = useState(() => lagosDay(Date.now()));
  // The visible page of orders, grouped into Lagos calendar days with each day's paid total.
  const days = useMemo(() => {
    const out: { day: string; sales: Sale[]; paidCount: number; paidTotal: number; issued: number }[] = [];
    for (const s of matches.slice(0, shown)) {
      const day = lagosDay(s.createdAt);
      let g = out[out.length - 1];
      if (!g || g.day !== day) out.push((g = { day, sales: [], paidCount: 0, paidTotal: 0, issued: 0 }));
      g.sales.push(s);
      if (shownStatus(s) === "comp") g.issued += s.quantity * s.groupSize;
      if (shownStatus(s) === "paid") {
        g.paidCount++;
        g.paidTotal += s.totalNaira;
      }
    }
    return out;
  }, [matches, shown]);

  const show = (s: Sale) => {
    setOpenId(s.id);
    dialog.current?.showModal();
  };

  if (sales.length === 0) {
    return (
      <div className="ad-card ad-empty ad-empty-lg">
        <p>{comp ? "No complimentary tickets yet" : "No sales yet"}</p>
        <span>
          {comp
            ? "Free promo tickets you issue show up here. Click one to resend the tickets or cancel them."
            : "Every order shows up here. Click one for the buyer's details, to resend their tickets or to refund."}
        </span>
      </div>
    );
  }

  const people = breakdown.reduce((n, t) => n + t.people, 0);
  const topPeople = Math.max(...breakdown.map((t) => t.people), 1);

  return (
    <>
      {breakdown.length > 0 && (
        <section className="ad-card ad-card-flush">
          <header className="ad-card-head ad-tb-head">
            <div>
              <h2>By ticket type</h2>
              <p>Paid orders only · click a type to see its buyers</p>
            </div>
          </header>
          <div className="ad-table-wrap">
            <table className="ad-table ad-tb-table">
              <thead>
                <tr>
                  <th>Ticket type</th>
                  <th className="num">People</th>
                  <th className="num">Orders</th>
                  <th className="num">Revenue</th>
                </tr>
              </thead>
              <tbody>
                {breakdown.map((t) => (
                  <tr
                    key={t.id}
                    className="ad-tb-row"
                    aria-current={tier === t.id ? "true" : undefined}
                    tabIndex={0}
                    onClick={() => {
                      setTier(tier === t.id ? "" : t.id);
                      setShown(PAGE);
                      list.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        e.currentTarget.click();
                      }
                    }}
                  >
                    <td>
                      <b>{t.name}</b>
                      <span className="ad-tb-bar" aria-hidden>
                        <span style={{ width: `${(t.people / topPeople) * 100}%` }} />
                      </span>
                    </td>
                    <td className="num">
                      <b>{t.people.toLocaleString("en-NG")}</b>
                      <small>{people ? Math.round((t.people / people) * 100) : 0}%</small>
                    </td>
                    <td className="num">{t.orders.toLocaleString("en-NG")}</td>
                    <td className="num">{naira(t.revenue)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  <td className="num">{people.toLocaleString("en-NG")}</td>
                  <td className="num">{breakdown.reduce((n, t) => n + t.orders, 0).toLocaleString("en-NG")}</td>
                  <td className="num">{naira(breakdown.reduce((n, t) => n + t.revenue, 0))}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      )}
    <section ref={list} className="ad-card ad-card-flush ad-tb-list">
      <div className="ad-toolbar">
        <label className="ad-search">
          <IconSearch />
          <input
            type="search"
            placeholder="Search name, email, tier, note or code"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setShown(PAGE);
            }}
            aria-label="Search sales"
          />
        </label>
        {tiers.length > 1 && (
          <select
            className="ad-select"
            value={tier}
            onChange={(e) => {
              setTier(e.target.value);
              setShown(PAGE);
            }}
            aria-label="Filter by ticket type"
          >
            <option value="">All ticket types</option>
            {tiers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.orders})
              </option>
            ))}
          </select>
        )}
        <div className="ad-segmented ad-segmented-scroll" role="group" aria-label="Filter by status">
          {(comp ? COMP_FILTERS : FILTERS).filter(([f]) => f === "all" || f === filter || counts[f] > 0).map(([f, label]) => (
            <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {label} <span className="ad-count">{counts[f]}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Orders grouped by day, newest first. Each row opens the order's details. */}
      <div className="ad-sl">
        {days.map((d) => (
          <section key={d.day} className="ad-sl-day">
            <header className="ad-sl-dayhead">
              <h3>{dayLabel(d.day, today)}</h3>
              <span>
                {comp
                  ? `${d.issued} ticket${d.issued === 1 ? "" : "s"} issued`
                  : `${d.paidCount} paid${d.paidCount ? ` · ${naira(d.paidTotal)}` : ""}`}
              </span>
            </header>
            <ul>
              {d.sales.map((s) => {
                const email = emailState(s);
                return (
                  <li key={s.id} className={s.status === "paid" || s.status === "pending" ? undefined : "is-refunded"}>
                    <button type="button" className="ad-sl-row" onClick={() => show(s)}>
                      <span className="ad-avatar" aria-hidden>
                        {initials(s.buyerName)}
                      </span>
                      <span className="ad-sl-who">
                        <b>{s.buyerName}</b>
                        <small>{s.buyerEmail}</small>
                      </span>
                      <span className="ad-sl-what">
                        <span>{s.tierName}</span>
                        <small>
                          {qty(s)}
                          {s.discountCode && <> · {s.discountCode}</>}
                        </small>
                      </span>
                      <span className="ad-sl-status">
                        <span className="ad-tg-pills">
                          <span className={`ad-pill ${statusPill(s).cls}`}>{statusPill(s).label}</span>
                          {s.publicity && <span className="ad-pill ad-pill-publicity">Publicity</span>}
                          {s.oversold && <span className="ad-pill ad-pill-soldout">Oversold</span>}
                        </span>
                        {email && email.tone !== "ok" && <small className={`ad-sl-email-${email.tone}`}>{email.label}</small>}
                      </span>
                      <span className="ad-sl-amt">
                        <b>{isComp(s) ? "Free" : naira(s.totalNaira)}</b>
                        <small>{timeOf(s.createdAt)}</small>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {matches.length === 0 && <p className="ad-muted ad-center ad-sales-none">No sales match.</p>}
      </div>

      <footer className="ad-table-foot">
        <span>
          Showing {Math.min(shown, matches.length)} of {matches.length}
          {(tier || query.trim() || filter !== "all") && paidMatches.orders > 0 && (
            <>
              {" "}
              · {paidMatches.tickets.toLocaleString("en-NG")} ticket{paidMatches.tickets === 1 ? "" : "s"} paid · {naira(paidMatches.total)}
            </>
          )}
        </span>
        {matches.length > shown && (
          <button className="ad-btn ad-btn-quiet ad-btn-sm" onClick={() => setShown((n) => n + PAGE)}>
            Show more
          </button>
        )}
      </footer>

      <dialog
        ref={dialog}
        className="ad-dialog ad-drawer"
        aria-label={open ? `Order from ${open.buyerName}` : "Order"}
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current?.close();
        }}
      >
        {open && <SaleDetails key={open.id} s={open} onClose={() => dialog.current?.close()} />}
      </dialog>
    </section>
    </>
  );
}

function SaleDetails({ s, onClose }: { s: Sale; onClose: () => void }) {
  const email = emailState(s);
  const subtotal = s.unitPriceNaira * s.quantity;
  return (
    <div className="ad-dialog-body">
      <header className="ad-dialog-head">
        <div>
          <h2>{s.buyerName}</h2>
          <p>
            <a className="ad-link" href={`mailto:${s.buyerEmail}`}>
              {s.buyerEmail}
            </a>
          </p>
        </div>
        <button type="button" className="ad-icon-btn" onClick={onClose} aria-label="Close">
          <IconClose />
        </button>
      </header>

      <div className="ad-tg-pills ad-detail-pills">
        <span className={`ad-pill ${statusPill(s).cls}`}>{statusPill(s).label}</span>
        {s.publicity && <span className="ad-pill ad-pill-publicity">Publicity</span>}
        {s.oversold && <span className="ad-pill ad-pill-soldout">Oversold</span>}
        {email && <span className={`ad-pill ad-pill-email-${email.tone}`}>{email.label}</span>}
      </div>

      {s.oversold && (
        <p className="ad-alert">Paid after this tier had already sold out. Refund it, or raise the tier&apos;s quantity.</p>
      )}
      {email?.tone === "bad" && s.emailError && <p className="ad-alert">Last email attempt failed: {s.emailError}</p>}

      <dl className="ad-detail">
        <div>
          <dt>Ticket</dt>
          <dd>
            {s.tierName} · {qty(s)}
          </dd>
        </div>
        {s.groupSize > 1 && (
          <div>
            <dt>People admitted</dt>
            <dd>{s.quantity * s.groupSize}</dd>
          </div>
        )}
        <div>
          <dt>Price</dt>
          <dd>
            {s.quantity} × {naira(s.unitPriceNaira)} = {naira(subtotal)}
          </dd>
        </div>
        {s.discountCode && (
          <div>
            <dt>Discount</dt>
            <dd>
              {s.discountCode} ({s.discountPercent}% off): −{naira(s.discountNaira)}
            </dd>
          </div>
        )}
        <div className="ad-detail-total">
          <dt>Total</dt>
          <dd>{isComp(s) ? "Free (complimentary, not counted as revenue)" : naira(s.totalNaira)}</dd>
        </div>
        <div>
          <dt>{isComp(s) ? "Type" : "Paid by"}</dt>
          <dd>{PAYMENT_METHODS[s.paymentMethod]}</dd>
        </div>
        <div>
          <dt>Date</dt>
          <dd>{formatLagos(s.createdAt)}</dd>
        </div>
        {s.note && (
          <div>
            <dt>Note</dt>
            <dd>{s.note}</dd>
          </div>
        )}
      </dl>

      {s.status === "paid" && (
        <div className="admin-actions">
          <form action={resendEmailsAction}>
            <input type="hidden" name="id" value={s.id} />
            <button
              className="ad-btn ad-btn-quiet"
              onClick={(e) => {
                if (!confirm(`Send ${s.buyerName} their tickets again at ${s.buyerEmail}? This uses one email from your Resend quota.`)) e.preventDefault();
              }}
            >
              {s.emailed ? "Resend tickets" : "Send tickets"}
            </button>
          </form>
          <form action={refundSaleAction} className="ad-push-right">
            <input type="hidden" name="id" value={s.id} />
            <button
              className="admin-btn admin-btn-danger"
              onClick={(e) => {
                const msg =
                  s.source === "online"
                    ? `Mark ${s.buyerName}'s order as refunded? This only updates the records and puts the tickets back on sale. Send the money back from your Bachs dashboard.`
                    : isComp(s)
                      ? `Cancel ${s.buyerName}'s complimentary tickets? They stop working at the door.`
                      : `Refund ${s.buyerName}'s order? The tickets go back on sale.`;
                if (!confirm(msg)) e.preventDefault();
              }}
            >
              {s.source === "online" ? "Mark refunded" : isComp(s) ? "Cancel tickets" : "Refund"}
            </button>
          </form>
        </div>
      )}
      {s.status === "paid" && s.source === "online" && (
        <p className="ad-muted ad-small-note">Refunds for online payments are sent from your Bachs dashboard; this button only updates the records.</p>
      )}
    </div>
  );
}
