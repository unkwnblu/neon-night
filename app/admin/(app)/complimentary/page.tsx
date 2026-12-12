import { Suspense } from "react";
import { requireOwner } from "@/lib/admin-auth";
import { getDashboard } from "@/lib/sales";
import { isComp } from "@/lib/ticket-types";
import { SalesTable } from "../../SalesTable";
import { PageHeader, PageSkeleton } from "../../ui/PageHeader";
import { RecordSale } from "../../ui/RecordSale";
import { checkSetup } from "../../ui/setup";

// Neutral title: the page shell is served before the owner check redirects anyone else.
export const metadata = { title: "Neon Night admin" };

export default function ComplimentaryPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Complimentary />
    </Suspense>
  );
}

async function Complimentary() {
  const notice = await checkSetup();
  if (notice) return notice;
  await requireOwner();
  const { tiers, sales } = await getDashboard({ owner: true });
  // Free promo tickets: kept off the Sales page and out of every sales and revenue figure.
  const comps = sales.filter(isComp);
  const active = comps.filter((s) => s.status === "paid");
  const people = active.reduce((n, s) => n + s.quantity * s.groupSize, 0);

  return (
    <>
      <PageHeader
        title="Complimentary"
        subtitle={
          comps.length
            ? `${people} free ticket${people === 1 ? "" : "s"} issued to ${active.length} ${active.length === 1 ? "person" : "people"}. They work at the door but aren't sales or revenue.`
            : "Free promo tickets. They're emailed and work at the door, but never count as sales or revenue."
        }
        action={
          <RecordSale
            comp
            owner
            tiers={tiers.map(({ id, name, priceNaira, remaining, hidden, groupSize }) => ({ id, name, priceNaira, remaining, hidden, groupSize }))}
          />
        }
      />
      <SalesTable sales={comps} comp />
    </>
  );
}
