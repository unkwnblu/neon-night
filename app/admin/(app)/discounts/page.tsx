import Link from "next/link";
import { Suspense } from "react";
import { discountStatus, type DiscountCode, type DiscountStatus } from "@/lib/discount-types";
import { getDiscountCodes } from "@/lib/discounts";
import { formatLagos, formatNaira } from "@/lib/ticket-types";
import { getAllTiers } from "@/lib/tickets";
import { DiscountEditor, type TierChoice } from "../../DiscountEditor";
import { EditDrawer } from "../../ui/EditDrawer";
import { PageHeader, PageSkeleton } from "../../ui/PageHeader";
import { checkSetup } from "../../ui/setup";
import "./discounts.css";

export const metadata = { title: "Discount codes | Neon Night admin" };

export default function DiscountsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Discounts />
    </Suspense>
  );
}

const LABEL: Record<DiscountStatus, string> = { live: "Live", off: "Switched off", expired: "Expired", "used-up": "Used up" };
const PILL: Record<DiscountStatus, string> = { live: "ad-pill-on-sale", off: "", expired: "ad-pill-ended", "used-up": "ad-pill-soldout" };
const naira = (n: number) => (n ? formatNaira(n) : "₦0");

async function Discounts() {
  const notice = await checkSetup();
  if (notice) return notice;
  const [{ codes, loadedAt: now }, { tiers }] = await Promise.all([getDiscountCodes(), getAllTiers()]);
  const tierName = new Map(tiers.map((t) => [t.id, t.name]));
  const choices: TierChoice[] = tiers.map((t) => ({ id: t.id, name: t.name }));
  const live = codes.filter((d) => discountStatus(d, now) === "live");
  const inactive = codes.filter((d) => discountStatus(d, now) !== "live");
  const totalUses = codes.reduce((n, d) => n + d.uses, 0);
  const totalGiven = codes.reduce((n, d) => n + d.givenAwayNaira, 0);

  const card = (d: DiscountCode) => (
    <CodeCard key={d.id} d={d} status={discountStatus(d, now)} now={now} tierName={tierName} choices={choices} />
  );

  return (
    <>
      <PageHeader
        title="Discount codes"
        subtitle={
          codes.length
            ? `${live.length} live · used ${totalUses} time${totalUses === 1 ? "" : "s"} · ${naira(totalGiven)} saved by buyers`
            : "A percentage off at checkout. Limits are checked when the order is placed."
        }
        action={
          <div className="ad-head-actions">
            <Link className="ad-btn ad-btn-quiet" href="/admin/tiers">
              Tiers
            </Link>
            <EditDrawer kind="new" label="New code" title="New discount code" subtitle="Buyers type the code at checkout to get the percentage off.">
              <DiscountEditor tiers={choices} />
            </EditDrawer>
          </div>
        }
      />

      {codes.length === 0 && (
        <div className="ad-card ad-empty ad-empty-lg">
          <p>No discount codes yet</p>
          <span>Create one with “New code”, e.g. BELLS20 for 20% off. You can limit uses, set an expiry and pick which tickets it works on.</span>
        </div>
      )}

      {live.length > 0 && (
        <section className="ad-tg-section">
          <header className="ad-tg-head">
            <h2>
              Live <span>{live.length}</span>
            </h2>
            <p>Buyers can use these at checkout now.</p>
          </header>
          <div className="ad-tg-grid">{live.map(card)}</div>
        </section>
      )}

      {inactive.length > 0 && (
        <details className="ad-tg-section ad-tg-archive" open={live.length === 0}>
          <summary className="ad-tg-head">
            <h2>
              Not working <span>{inactive.length}</span>
            </h2>
            <p>Switched off, expired or used up.</p>
            <span className="ad-chevron" aria-hidden />
          </summary>
          <div className="ad-tg-grid">{inactive.map(card)}</div>
        </details>
      )}
    </>
  );
}

function CodeCard({
  d,
  status,
  now,
  tierName,
  choices,
}: {
  d: DiscountCode;
  status: DiscountStatus;
  now: number;
  tierName: Map<string, string>;
  choices: TierChoice[];
}) {
  const worksOn = d.tierIds ? d.tierIds.map((id) => tierName.get(id) ?? "a deleted tier").join(", ") : "Every ticket";
  const pct = d.maxUses ? Math.min(100, (d.uses / d.maxUses) * 100) : null;
  const expiry = d.expiresAt ? `${now >= Date.parse(d.expiresAt) ? "Ended" : "Until"} ${formatLagos(d.expiresAt)}` : "No expiry";

  return (
    <article className={`ad-tg-card ${status === "live" ? "" : "is-off"}`}>
      <div className="ad-tg-top">
        <h3 className="ad-code-name">{d.code}</h3>
        <div className="ad-tg-pills">
          <span className={`ad-pill ${PILL[status]}`}>{LABEL[status]}</span>
          {d.onePerEmail && <span className="ad-pill">Once per buyer</span>}
        </div>
      </div>
      <p className="ad-tg-perk">
        {worksOn}
        {d.note && <> · {d.note}</>}
      </p>

      <div className="ad-tg-price">
        <b>{d.percentOff}% off</b>
        <span>{d.givenAwayNaira ? `${formatNaira(d.givenAwayNaira)} saved by buyers so far` : "Not used on a paid order yet"}</span>
      </div>

      <div className="ad-tg-sold">
        {pct !== null && (
          <div className="ad-meter" role="meter" aria-valuemin={0} aria-valuemax={d.maxUses!} aria-valuenow={d.uses} aria-label={`Used ${d.uses} of ${d.maxUses}`}>
            <span style={{ width: `${pct}%` }} />
          </div>
        )}
        <div className="ad-tg-sold-figs">
          <span>
            Used <b>{d.uses}</b>
            {d.maxUses !== null && <> / {d.maxUses}</>}
          </span>
          <span>{d.maxUses === null ? "No limit" : `${Math.max(d.maxUses - d.uses, 0)} left`}</span>
        </div>
      </div>

      <footer className="ad-tg-foot">
        <span>{expiry}</span>
        <EditDrawer title={d.code} subtitle="Changes apply to the next checkout.">
          <DiscountEditor discount={d} tiers={choices} />
        </EditDrawer>
      </footer>
    </article>
  );
}
