import Link from "next/link";
import { Suspense } from "react";
import { getDashboard, type TierStats } from "@/lib/sales";
import { formatLagos, formatNaira, groupLabel, tierStatus } from "@/lib/ticket-types";
import { PageHeader, PageSkeleton } from "../../ui/PageHeader";
import { checkSetup, viewerIsOwner } from "../../ui/setup";
import { TierDrawer } from "./TierDrawer";

export const metadata = { title: "Tiers | Neon Night admin" };

export default function TiersPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Tiers />
    </Suspense>
  );
}

type State = "on-sale" | "upcoming" | "soldout" | "off";

/** Where a tier belongs on this page. Hidden and ended tiers are archived together. */
function stateOf(t: TierStats, now: number): State {
  if (t.hidden) return "off";
  const status = tierStatus(t, now);
  if (status === "ended") return "off";
  if (t.remaining === 0) return "soldout";
  return status;
}

const SECTIONS: { key: State; title: string; hint: string }[] = [
  { key: "on-sale", title: "On sale", hint: "Buyers can get these now." },
  { key: "upcoming", title: "Upcoming", hint: "Visible on the site, opening later." },
  { key: "soldout", title: "Sold out", hint: "Every ticket has gone." },
];

async function Tiers() {
  const notice = await checkSetup();
  if (notice) return notice;
  const { tiers, loadedAt: now } = await getDashboard({ owner: await viewerIsOwner() });
  const by = (k: State) => tiers.filter((t) => stateOf(t, now) === k);
  const off = by("off");
  const counts = SECTIONS.map((s) => [by(s.key).length, s.title.toLowerCase()] as const).filter(([n]) => n > 0);

  return (
    <>
      <PageHeader
        title="Tiers"
        subtitle={
          tiers.length
            ? [...counts.map(([n, label]) => `${n} ${label}`), off.length ? `${off.length} ended or hidden` : null].filter(Boolean).join(" · ")
            : "No ticket types yet."
        }
        action={
          <div className="ad-head-actions">
            <Link className="ad-btn ad-btn-quiet" href="/admin/discounts">
              Discount codes
            </Link>
            <TierDrawer />
          </div>
        }
      />

      {tiers.length === 0 && (
        <div className="ad-card ad-empty ad-empty-lg">
          <p>No tiers yet</p>
          <span>Create your first ticket type with “New tier”: price, how many, and when it goes on sale.</span>
        </div>
      )}

      {SECTIONS.map((s) => {
        const list = by(s.key);
        if (list.length === 0) return null;
        return (
          <section key={s.key} className="ad-tg-section">
            <header className="ad-tg-head">
              <h2>
                {s.title} <span>{list.length}</span>
              </h2>
              <p>{s.hint}</p>
            </header>
            <div className="ad-tg-grid">
              {list.map((t) => (
                <TierCard key={t.id} tier={t} state={s.key} />
              ))}
            </div>
          </section>
        );
      })}

      {off.length > 0 && (
        <details className="ad-tg-section ad-tg-archive">
          <summary className="ad-tg-head">
            <h2>
              Ended &amp; hidden <span>{off.length}</span>
            </h2>
            <p>Not shown to buyers. Open to edit or bring one back.</p>
            <span className="ad-chevron" aria-hidden />
          </summary>
          <div className="ad-tg-grid">
            {off.map((t) => (
              <TierCard key={t.id} tier={t} state="off" now={now} />
            ))}
          </div>
        </details>
      )}
    </>
  );
}

const PILL: Record<State, { cls: string; label: string }> = {
  "on-sale": { cls: "ad-pill-on-sale", label: "On sale" },
  upcoming: { cls: "ad-pill-upcoming", label: "Upcoming" },
  soldout: { cls: "ad-pill-soldout", label: "Sold out" },
  off: { cls: "", label: "" },
};

function TierCard({ tier: t, state, now }: { tier: TierStats; state: State; now?: number }) {
  const group = groupLabel(t.groupSize);
  const perPerson = t.groupSize > 1 ? Math.round(t.priceNaira / t.groupSize) : null;
  const pct = t.quantity ? Math.min(100, (t.sold / t.quantity) * 100) : null;
  const offLabel = t.hidden ? "Hidden" : now !== undefined && tierStatus(t, now) === "ended" ? "Ended" : "Off sale";

  const salesWindow =
    state === "upcoming"
      ? `Opens ${formatLagos(t.salesStart)}`
      : state === "off"
        ? t.salesEnd
          ? `Ran until ${formatLagos(t.salesEnd)}`
          : `Opened ${formatLagos(t.salesStart)}`
        : t.salesEnd
          ? `Until ${formatLagos(t.salesEnd)}`
          : "No end date";

  return (
    <article className={`ad-tg-card ${state === "off" ? "is-off" : ""}`}>
      <div className="ad-tg-top">
        <h3>{t.name}</h3>
        <div className="ad-tg-pills">
          {state === "off" ? <span className="ad-pill">{offLabel}</span> : <span className={`ad-pill ${PILL[state].cls}`}>{PILL[state].label}</span>}
          {group && <span className="ad-pill ad-pill-group">{group}</span>}
        </div>
      </div>
      {/* Always two lines tall, so prices line up across a row. */}
      <p className="ad-tg-perk">{t.description ?? ""}</p>

      <div className="ad-tg-price">
        <b>{formatNaira(t.priceNaira)}</b>
        <span>{perPerson ? `per group · ${formatNaira(perPerson)} each` : "per ticket"}</span>
      </div>

      <div className="ad-tg-sold">
        {pct !== null ? (
          <>
            <div className="ad-meter" role="meter" aria-valuemin={0} aria-valuemax={t.quantity!} aria-valuenow={t.sold} aria-label={`${t.sold} of ${t.quantity} sold`}>
              <span style={{ width: `${pct}%` }} />
            </div>
            <div className="ad-tg-sold-figs">
              <span>
                <b>{t.sold}</b> / {t.quantity} sold
              </span>
              <span>{t.remaining} left</span>
            </div>
          </>
        ) : (
          <div className="ad-tg-sold-figs">
            <span>
              <b>{t.sold}</b> sold
            </span>
            <span>No limit</span>
          </div>
        )}
        {t.held > 0 && <small className="ad-tg-held">{t.held} held in checkout</small>}
      </div>

      <footer className="ad-tg-foot">
        <span>{salesWindow}</span>
        <TierDrawer tier={t} />
      </footer>
    </article>
  );
}
