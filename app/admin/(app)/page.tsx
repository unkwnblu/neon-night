import Link from "next/link";
import { Suspense } from "react";
import { EVENT, eventStartIso, eventWhen } from "@/lib/event";
import { getDashboard } from "@/lib/sales";
import { formatLagos, formatNaira, isComp, PAYMENT_METHODS } from "@/lib/ticket-types";
import { getWithdrawals } from "@/lib/withdrawals";
import { DailyChart } from "../ui/DailyChart";
import { IconBox, IconCalendar, IconTicket, IconUsers, IconWallet } from "../ui/Icons";
import { LaunchCountdown } from "../ui/LaunchCountdown";
import { Card, PageHeader, PageSkeleton } from "../ui/PageHeader";
import { RecordSale } from "../ui/RecordSale";
import { checkSetup, viewerIsOwner } from "../ui/setup";

export default function OverviewPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Overview />
    </Suspense>
  );
}

const naira = (n: number) => (n ? formatNaira(n) : "₦0");

async function Overview() {
  const notice = await checkSetup();
  if (notice) return notice;

  const owner = await viewerIsOwner();
  const [{ tiers, sales, totals, byMethod, daily, loadedAt: now }, { withdrawals }] = await Promise.all([
    getDashboard({ owner }),
    getWithdrawals({ owner }),
  ]);
  // What's actually left: money collected into the main account minus what's been withdrawn from it.
  const withdrawnMain = withdrawals.filter((w) => w.account === "main").reduce((n, w) => n + w.amountNaira, 0);
  const balance = totals.mainBalance - withdrawnMain;
  const publicityLeft = totals.publicity - withdrawals.filter((w) => w.account === "publicity").reduce((n, w) => n + w.amountNaira, 0);
  const visible = tiers.filter((t) => !t.hidden);
  const firstDrop = visible.map((t) => t.salesStart).sort()[0];
  // With an unlimited tier there's no overall cap, so the bar shows each tier's share of sales instead.
  const cap = totals.capacity;
  const pct = cap ? Math.round((totals.sold / cap) * 100) : 0;
  const barBase = Math.max(cap ?? totals.sold, 1);
  // Complimentary (promo) tickets aren't sales, so they're left out of the recent list.
  const recent = sales.filter((s) => !isComp(s)).slice(0, 6);
  const avgOrder = totals.orders ? Math.round(totals.revenue / totals.orders) : 0;
  const methodTotal = byMethod.reduce((n, m) => n + m.revenue, 0);
  // Once tickets are on sale, the banner counts down to the night itself.
  const salesOpen = Boolean(firstDrop) && Date.parse(firstDrop!) <= now;
  const eventStart = eventStartIso();
  // Last 7 days against the 7 before, from the daily series (which ends today).
  const sum = (pts: typeof daily) => pts.reduce((a, p) => ({ tickets: a.tickets + p.tickets, revenue: a.revenue + p.revenue }), { tickets: 0, revenue: 0 });
  const week = sum(daily.slice(-7));
  const prevWeek = sum(daily.slice(-14, -7));

  return (
    <>
      <PageHeader
        title="Overview"
        subtitle="Ticket sales for Neon Night at a glance."
        action={<RecordSale owner={owner} tiers={tiers.map(({ id, name, priceNaira, remaining, hidden, groupSize }) => ({ id, name, priceNaira, remaining, hidden, groupSize }))} />}
      />

      {totals.oversold > 0 && (
        <p className="ad-alert" role="alert">
          <b>
            {totals.oversold} online order{totals.oversold === 1 ? " was" : "s were"} paid after the tier sold out.
          </b>{" "}
          Find {totals.oversold === 1 ? "it" : "them"} under <Link href="/admin/sales">Sales</Link> (marked Oversold) and either
          refund in Bachs or raise the tier&apos;s quantity.
        </p>
      )}

      {owner && totals.publicity > 0 && (
        <p className="ad-owner-note">
          <span className="ad-pill ad-pill-publicity">Owner view</span> Revenue includes{" "}
          <b>{naira(totals.publicity)}</b> in the publicity fund. Admins see the main account:{" "}
          <b>{naira(totals.mainBalance)}</b>. <Link href="/admin/publicity">Manage</Link>
        </p>
      )}

      <section className="ad-hero">
        <div className="ad-hero-status">
          {salesOpen && eventStart ? (
            <>
              <span className="ad-eyebrow">{EVENT.name} · tickets on sale</span>
              <LaunchCountdown to={eventStart} live={<span className="ad-live">● It&apos;s on tonight</span>} />
              <p>
                {eventWhen()}
                {EVENT.venue && <> · {EVENT.venue}</>}
              </p>
            </>
          ) : firstDrop ? (
            <>
              <span className="ad-eyebrow">Tickets go live</span>
              <LaunchCountdown to={firstDrop} live={<span className="ad-live">● Sales are open</span>} />
              <p>{formatLagos(firstDrop)}, Lagos time</p>
            </>
          ) : (
            <>
              <span className="ad-eyebrow">Tickets</span>
              <p className="ad-hero-empty">
                No visible tiers yet. <Link href="/admin/tiers">Add a tier</Link> to set when tickets go live.
              </p>
            </>
          )}
        </div>
        <div className="ad-hero-progress">
          <div className="ad-hero-figure">
            {cap === null ? (
              <>
                <b>{totals.sold.toLocaleString("en-NG")}</b>
                <span>tickets sold · no overall limit</span>
              </>
            ) : (
              <>
                <b>{pct}%</b>
                <span>
                  sold · {totals.sold.toLocaleString("en-NG")} of {cap.toLocaleString("en-NG")} tickets
                </span>
              </>
            )}
          </div>
          <div className="ad-stackbar" role="img" aria-label={cap === null ? `${totals.sold} tickets sold` : `${totals.sold} of ${cap} tickets sold`}>
            {tiers.map((t) =>
              t.sold ? (
                // Counted in people, like the totals, so a Group of 5 takes five times the room.
                <span
                  key={t.id}
                  style={{ width: `${((t.sold * t.groupSize) / barBase) * 100}%` }}
                  title={`${t.name}: ${t.groupSize > 1 ? `${t.sold} groups, ${t.sold * t.groupSize} people` : t.sold}`}
                />
              ) : null,
            )}
          </div>
        </div>
      </section>

      <section className="ad-card ad-balance">
        <div>
          <span className="ad-kpi-label">
            <span className="ad-kpi-icon">
              <IconWallet />
            </span>
            Balance left
          </span>
          <b className={balance < 0 ? "is-neg" : undefined}>{balance < 0 ? `−${formatNaira(-balance)}` : naira(balance)}</b>
        </div>
        <dl>
          <div>
            <dt>Collected</dt>
            <dd>{naira(totals.mainBalance)}</dd>
          </div>
          <div>
            <dt>Withdrawn</dt>
            <dd>−{naira(withdrawnMain)}</dd>
          </div>
          {owner && totals.publicity > 0 && (
            <div>
              <dt>Publicity fund left</dt>
              <dd>{naira(publicityLeft)}</dd>
            </div>
          )}
        </dl>
        <Link className="ad-btn ad-btn-quiet ad-btn-sm" href="/admin/withdrawals">
          Withdrawals
        </Link>
      </section>

      <div className="ad-kpis">
        <Kpi icon={<IconWallet />} label="Revenue" value={naira(totals.revenue)} note={totals.refunds ? `${totals.refunds} refunded` : "After refunds"} />
        <Kpi icon={<IconTicket />} label="Tickets sold" value={totals.sold.toLocaleString("en-NG")} note={`${cap === null ? "No overall limit" : `of ${cap.toLocaleString("en-NG")} available`}${totals.comps ? ` · incl. ${totals.comps.toLocaleString("en-NG")} complimentary` : ""}`}
        />
        {totals.remaining === null ? (
          // No overall cap, so "tickets left" says nothing; recent momentum is more useful.
          <Kpi
            icon={<IconCalendar />}
            label="Last 7 days"
            value={`${week.tickets.toLocaleString("en-NG")} sold`}
            note={`${naira(week.revenue)} · ${prevWeek.tickets.toLocaleString("en-NG")} the week before`}
          />
        ) : (
          <Kpi
            icon={<IconBox />}
            label="Tickets left"
            value={totals.remaining.toLocaleString("en-NG")}
            note={totals.held ? `${totals.held} held in checkout` : `across ${tiers.length} tier${tiers.length === 1 ? "" : "s"}`}
          />
        )}
        <Kpi
          icon={<IconUsers />}
          label="Orders"
          value={totals.orders.toLocaleString("en-NG")}
          note={totals.orders ? `${totals.online} online · ${naira(avgOrder)} avg` : "No orders yet"}
        />
      </div>

      <Card title="Daily sales" subtitle="Tickets sold per day, Lagos time">
        <DailyChart points={daily} />
      </Card>

      <div className="ad-grid ad-grid-wide">
        <Card title="Recent sales" action={sales.length ? <Link className="ad-link" href="/admin/sales">View all</Link> : undefined}>
          {recent.length === 0 ? (
            <div className="ad-empty">
              <p>No sales yet</p>
              <span>Use “Record sale” when someone pays by cash, transfer or POS.</span>
            </div>
          ) : (
            <ul className="ad-recent">
              {recent.map((s) => (
                <li key={s.id} className={s.status === "paid" || s.status === "pending" ? undefined : "is-refunded"}>
                  <span className="ad-avatar" aria-hidden>
                    {s.buyerName
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((w) => w[0]?.toUpperCase())
                      .join("")}
                  </span>
                  <span className="ad-recent-who">
                    <b>{s.buyerName}</b>
                    <small>
                      {s.quantity} × {s.tierName} · {formatLagos(s.createdAt)}
                    </small>
                  </span>
                  <span className="ad-recent-amt">
                    {s.status === "paid" ? (
                      formatNaira(s.totalNaira)
                    ) : (
                      <span className={`ad-pill ${s.status === "pending" ? "ad-pill-upcoming" : ""}`}>
                        {s.status === "pending" ? "Awaiting payment" : s.status === "expired" ? "Expired" : "Refunded"}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Payment methods" subtitle="Share of revenue">
          {byMethod.length === 0 ? (
            <p className="ad-muted">Nothing yet.</p>
          ) : (
            <ul className="ad-methods">
              {byMethod.map((m) => (
                <li key={m.method}>
                  <div className="ad-tier-top">
                    <span>{PAYMENT_METHODS[m.method]}</span>
                    <b>{formatNaira(m.revenue)}</b>
                  </div>
                  <div className="ad-meter ad-meter-thin">
                    <span style={{ width: `${(m.revenue / Math.max(methodTotal, 1)) * 100}%` }} />
                  </div>
                  <small>
                    {m.orders} order{m.orders === 1 ? "" : "s"} · {Math.round((m.revenue / Math.max(methodTotal, 1)) * 100)}%
                  </small>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}

function Kpi({ icon, label, value, note }: { icon: React.ReactNode; label: string; value: string; note: string }) {
  return (
    <div className="ad-card ad-kpi">
      <span className="ad-kpi-label">
        <span className="ad-kpi-icon">{icon}</span>
        {label}
      </span>
      <b>{value}</b>
      <small>{note}</small>
    </div>
  );
}
