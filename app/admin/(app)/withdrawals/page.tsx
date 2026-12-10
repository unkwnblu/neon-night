import { Suspense } from "react";
import { requireAdmin } from "@/lib/admin-auth";
import { getDashboard } from "@/lib/sales";
import { formatNaira } from "@/lib/ticket-types";
import { getWithdrawals, PAYOUT_ACCOUNT, type Withdrawal } from "@/lib/withdrawals";
import { WithdrawalForm } from "../../WithdrawalForm";
import { IconWallet } from "../../ui/Icons";
import { Card, PageHeader, PageSkeleton } from "../../ui/PageHeader";
import { checkSetup } from "../../ui/setup";
import { WithdrawalHistory } from "./WithdrawalHistory";

export const metadata = { title: "Withdrawals | Neon Night admin" };

export default function WithdrawalsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Withdrawals />
    </Suspense>
  );
}

const naira = (n: number) => (n ? formatNaira(n) : "₦0");
const sum = (list: Withdrawal[]) => list.reduce((n, w) => n + w.amountNaira, 0);

async function Withdrawals() {
  const notice = await checkSetup();
  if (notice) return notice;
  const owner = (await requireAdmin()) === "owner";
  const [{ totals }, { withdrawals, today, missingTable }] = await Promise.all([getDashboard({ owner }), getWithdrawals({ owner })]);

  const main = withdrawals.filter((w) => w.account === "main");
  const publicity = withdrawals.filter((w) => w.account === "publicity");
  // Money collected into each account: publicity sales sit in their own fund (owner view only).
  const mainLeft = totals.mainBalance - sum(main);
  const publicityLeft = totals.publicity - sum(publicity);

  return (
    <>
      <PageHeader
        title="Withdrawals"
        subtitle="Withdraw from the ticket revenue to the payout account. Every withdrawal is listed below with who requested it."
      />
      {missingTable && (
        <p className="admin-error">
          The withdrawals table isn&apos;t in the database yet. Run supabase/migrations/20261210120000_withdrawals.sql, then reload.
        </p>
      )}
      <div className={`ad-kpis ${owner ? "" : "ad-kpis-3"}`}>
        <Fig label="Collected" value={naira(totals.mainBalance)} note={owner ? "Main account, paid orders" : "Paid orders, after refunds"} />
        <Fig label="Withdrawn" value={naira(sum(main))} note={`${main.length} withdrawal${main.length === 1 ? "" : "s"}`} />
        <Fig
          label="Left"
          value={mainLeft < 0 ? `−${formatNaira(-mainLeft)}` : naira(mainLeft)}
          note={mainLeft < 0 ? "More withdrawn than collected" : "Collected minus withdrawn"}
          accent
        />
        {owner && (
          <Fig
            label="Publicity fund left"
            value={publicityLeft < 0 ? `−${formatNaira(-publicityLeft)}` : naira(publicityLeft)}
            note={`${naira(totals.publicity)} in · ${naira(sum(publicity))} out · owner only`}
          />
        )}
      </div>

      <Card title="Initiate a withdrawal" subtitle="The amount comes off what's left as soon as it's initiated.">
        <WithdrawalForm owner={owner} payout={PAYOUT_ACCOUNT} />
      </Card>

      <Card title="History" subtitle={withdrawals.length ? `${withdrawals.length} withdrawal${withdrawals.length === 1 ? "" : "s"} · newest first · click one for details` : undefined}>
        {withdrawals.length === 0 ? (
          <div className="ad-empty">
            <p>No withdrawals yet</p>
            <span>Each withdrawal shows up here with who requested it and why.</span>
          </div>
        ) : (
          <WithdrawalHistory withdrawals={withdrawals} owner={owner} payout={PAYOUT_ACCOUNT} today={today} />
        )}
      </Card>
    </>
  );
}

function Fig({ label, value, note, accent = false }: { label: string; value: string; note: string; accent?: boolean }) {
  return (
    <div className={`ad-card ad-kpi ${accent ? "ad-kpi-accent" : ""}`}>
      <span className="ad-kpi-label">
        <span className="ad-kpi-icon">
          <IconWallet />
        </span>
        {label}
      </span>
      <b>{value}</b>
      <small>{note}</small>
    </div>
  );
}
