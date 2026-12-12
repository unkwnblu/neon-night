import { Suspense } from "react";
import { getDashboard } from "@/lib/sales";
import { formatNaira, isComp } from "@/lib/ticket-types";
import { SalesTable } from "../../SalesTable";
import { IconCalendar, IconReceipt, IconTicket, IconWallet } from "../../ui/Icons";
import { PageHeader, PageSkeleton } from "../../ui/PageHeader";
import { RecordSale } from "../../ui/RecordSale";
import { checkSetup, viewerIsOwner } from "../../ui/setup";

export const metadata = { title: "Sales | Neon Night admin" };

export default function SalesPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Sales />
    </Suspense>
  );
}

async function Sales() {
  const notice = await checkSetup();
  if (notice) return notice;
  const owner = await viewerIsOwner();
  const { tiers, sales: all, totals } = await getDashboard({ owner });
  // Complimentary (promo) tickets aren't sales: they live on their own page.
  const sales = all.filter((s) => !isComp(s));
  const naira = (n: number) => (n ? formatNaira(n) : "₦0");
  const pending = sales.filter((x) => x.status === "pending");
  const pendingValue = pending.reduce((n, x) => n + x.totalNaira, 0);
  const closed = sales.filter((x) => x.status === "refunded" || x.status === "expired").length;
  const avg = totals.orders ? Math.round(totals.revenue / totals.orders) : 0;
  return (
    <>
      <PageHeader
        title="Sales"
        subtitle="Every order, newest first. Click one for the buyer's details, to resend tickets or to refund."
        action={<RecordSale owner={owner} tiers={tiers.map(({ id, name, priceNaira, remaining, hidden, groupSize }) => ({ id, name, priceNaira, remaining, hidden, groupSize }))} />}
      />
      <div className="ad-kpis">
        <SalesStat icon={<IconWallet />} label="Revenue" value={naira(totals.revenue)} note={totals.orders ? `${naira(avg)} average order` : "No paid orders yet"} />
        <SalesStat icon={<IconTicket />} label="Paid orders" value={totals.orders.toLocaleString("en-NG")} note={`${totals.paidTickets.toLocaleString("en-NG")} tickets · ${totals.online} online`} />
        <SalesStat
          icon={<IconCalendar />}
          label="Awaiting payment"
          value={pending.length.toLocaleString("en-NG")}
          note={pending.length ? `${naira(pendingValue)} in checkout right now` : "Nobody mid-checkout"}
        />
        <SalesStat icon={<IconReceipt />} label="Refunded or expired" value={closed.toLocaleString("en-NG")} note={`${totals.refunds} refunded · ${closed - totals.refunds} expired`} />
      </div>
      <SalesTable sales={sales} />
    </>
  );
}

function SalesStat({ icon, label, value, note }: { icon: React.ReactNode; label: string; value: string; note: string }) {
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
