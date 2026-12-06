"use client";

import { useMemo, useRef, useState } from "react";
import { formatDay, formatLagos, formatNaira, lagosDay, PAYMENT_METHODS, type Sale } from "@/lib/ticket-types";
import { refundSaleAction, resendEmailsAction } from "./actions";
import { IconClose, IconSearch } from "./ui/Icons";

const PAGE = 50;
type Filter = "all" | Sale["status"];
const FILTERS: [Filter, string][] = [
  ["all", "All"],
  ["paid", "Paid"],
  ["pending", "Awaiting payment"],
  ["refunded", "Refunded"],
  ["expired", "Expired"],
];

const STATUS: Record<Sale["status"], { label: string; cls: string }> = {
  paid: { label: "Paid", cls: "ad-pill-on-sale" },
  pending: { label: "Awaiting payment", cls: "ad-pill-upcoming" },
  refunded: { label: "Refunded", cls: "" },
  expired: { label: "Expired", cls: "" },
};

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

export function SalesTable({ sales }: { sales: Sale[] }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [shown, setShown] = useState(PAGE);
  // By id, so the panel shows fresh data after a refund or resend refreshes the list.
  const [openId, setOpenId] = useState<string | null>(null);
  const open = openId ? (sales.find((x) => x.id === openId) ?? null) : null;
  const dialog = useRef<HTMLDialogElement>(null);

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: sales.length, paid: 0, pending: 0, refunded: 0, expired: 0 };
    for (const s of sales) c[s.status]++;
    return c;
  }, [sales]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sales.filter(
      (s) =>
        (filter === "all" || s.status === filter) &&
        (!q || `${s.buyerName} ${s.buyerEmail} ${s.tierName} ${s.note ?? ""} ${s.discountCode ?? ""}`.toLowerCase().includes(q)),
    );
  }, [sales, query, filter]);

  // Read once when the list mounts; used for the "Today" / "Yesterday" headings.
  const [today] = useState(() => lagosDay(Date.now()));
  // The visible page of orders, grouped into Lagos calendar days with each day's paid total.
  const days = useMemo(() => {
    const out: { day: string; sales: Sale[]; paidCount: number; paidTotal: number }[] = [];
    for (const s of matches.slice(0, shown)) {
      const day = lagosDay(s.createdAt);
      let g = out[out.length - 1];
      if (!g || g.day !== day) out.push((g = { day, sales: [], paidCount: 0, paidTotal: 0 }));
      g.sales.push(s);
      if (s.status === "paid") {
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
        <p>No sales yet</p>
        <span>Every order shows up here. Click one for the buyer&apos;s details, to resend their tickets or to refund.</span>
      </div>
    );
  }

  return (
    <section className="ad-card ad-card-flush">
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
        <div className="ad-segmented ad-segmented-scroll" role="group" aria-label="Filter by status">
          {FILTERS.filter(([f]) => f === "all" || counts[f] > 0).map(([f, label]) => (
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
                {d.paidCount} paid{d.paidCount ? ` · ${naira(d.paidTotal)}` : ""}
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
                          <span className={`ad-pill ${STATUS[s.status].cls}`}>{STATUS[s.status].label}</span>
                          {s.publicity && <span className="ad-pill ad-pill-publicity">Publicity</span>}
                          {s.oversold && <span className="ad-pill ad-pill-soldout">Oversold</span>}
                        </span>
                        {email && email.tone !== "ok" && <small className={`ad-sl-email-${email.tone}`}>{email.label}</small>}
                      </span>
                      <span className="ad-sl-amt">
                        <b>{naira(s.totalNaira)}</b>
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
        <span className={`ad-pill ${STATUS[s.status].cls}`}>{STATUS[s.status].label}</span>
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
          <dd>{naira(s.totalNaira)}</dd>
        </div>
        <div>
          <dt>Paid by</dt>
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
                    : `Refund ${s.buyerName}'s order? The tickets go back on sale.`;
                if (!confirm(msg)) e.preventDefault();
              }}
            >
              {s.source === "online" ? "Mark refunded" : "Refund"}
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
