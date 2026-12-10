"use client";

import { useRef, useState } from "react";
import { formatDay, formatLagos, formatNaira } from "@/lib/ticket-types";
import { IconClose } from "../../ui/Icons";

type Row = {
  id: string;
  amountNaira: number;
  account: "main" | "publicity";
  withdrawnOn: string;
  takenBy: string;
  note: string | null;
  loggedBy: "owner" | "admin";
  createdAt: string;
};
type PayoutAccount = { bank: string; number: string; name: string };

const year = (day: string) => day.slice(0, 4);
/** Short reference to quote when talking about a withdrawal, e.g. WD-3F9A12C4. */
const reference = (id: string) => `WD-${id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;

/** Read-only list: withdrawals can't be edited or deleted. Click a row for its full details. */
export function WithdrawalHistory({
  withdrawals,
  owner,
  payout,
  today,
}: {
  withdrawals: Row[];
  owner: boolean;
  payout: PayoutAccount;
  today: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState<Row | null>(null);
  const show = (w: Row) => {
    setOpen(w);
    dialog.current?.showModal();
  };

  return (
    <>
      <div className="ad-table-wrap">
        <table className="ad-table ad-wd-table">
          <thead>
            <tr>
              <th>Date</th>
              <th className="num">Amount</th>
              <th>Requested by</th>
              <th>Reason</th>
            </tr>
          </thead>
          <tbody>
            {withdrawals.map((w) => (
              <tr
                key={w.id}
                className="ad-wd-row"
                tabIndex={0}
                aria-label={`${formatNaira(w.amountNaira)} requested by ${w.takenBy}. Show details`}
                onClick={() => show(w)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    show(w);
                  }
                }}
              >
                <td className="ad-wd-day">
                  {formatDay(w.withdrawnOn)}
                  {year(w.withdrawnOn) !== year(today) && ` ${year(w.withdrawnOn)}`}
                </td>
                <td className="num">
                  <b>{formatNaira(w.amountNaira)}</b>
                </td>
                <td>
                  {w.takenBy}
                  {owner && w.account === "publicity" && <span className="ad-pill ad-wd-pill">Publicity</span>}
                </td>
                <td className="ad-wd-note">{w.note ?? <small>—</small>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <dialog
        ref={dialog}
        className="ad-dialog ad-drawer"
        aria-label="Withdrawal details"
        onClose={() => setOpen(null)}
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current?.close();
        }}
      >
        {open && (
          <div className="ad-dialog-body">
            <header className="ad-dialog-head">
              <div>
                <h2>Withdrawal details</h2>
                <p>{reference(open.id)}</p>
              </div>
              <button type="button" className="ad-icon-btn" onClick={() => dialog.current?.close()} aria-label="Close">
                <IconClose />
              </button>
            </header>

            <div className="ad-wd-hero">
              <span className="ad-pill ad-pill-upcoming">Initiated</span>
              <b>{formatNaira(open.amountNaira)}</b>
              <small>{formatLagos(open.createdAt)}</small>
            </div>

            <dl className="ad-wd-dl">
              <dt>Requested by</dt>
              <dd>{open.takenBy}</dd>
              <dt>Reason</dt>
              <dd>{open.note ?? <span className="admin-muted">None given</span>}</dd>
              {owner && (
                <>
                  <dt>Withdrawn from</dt>
                  <dd>{open.account === "publicity" ? "Publicity fund" : "Main account"}</dd>
                </>
              )}
              <dt>Initiated from</dt>
              <dd>{open.loggedBy === "owner" ? "Owner sign-in" : "Admin sign-in"}</dd>
              <dt>Reference</dt>
              <dd className="ad-wd-mono">{reference(open.id)}</dd>
            </dl>

            <h3 className="ad-wd-sub">Paid to</h3>
            <dl className="ad-wd-dl">
              <dt>Bank</dt>
              <dd>{payout.bank}</dd>
              <dt>Account number</dt>
              <dd className="ad-wd-mono">{payout.number}</dd>
              <dt>Account name</dt>
              <dd>{payout.name}</dd>
            </dl>

            <p className="admin-muted ad-wd-lockline">Withdrawals can&apos;t be edited or deleted once initiated.</p>
          </div>
        )}
      </dialog>
    </>
  );
}
