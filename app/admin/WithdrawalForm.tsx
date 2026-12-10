"use client";

import { useActionState } from "react";
import { logWithdrawalAction, type WithdrawalFormState } from "./withdrawals/actions";

type PayoutAccount = { bank: string; number: string; name: string };

/** Starts a withdrawal to the fixed payout account. `owner` adds the choice of the publicity fund. */
export function WithdrawalForm({ owner, payout }: { owner: boolean; payout: PayoutAccount }) {
  const [state, action, pending] = useActionState<WithdrawalFormState, FormData>(logWithdrawalAction, {});
  const v = state.values;
  const errors = state.errors ?? {};
  return (
    // Re-keyed after each save so the fields start empty for the next one.
    <form key={state.saved ?? 0} action={action} className="admin-form">
      <fieldset className="ad-wd-payout admin-wide" disabled>
        <legend>Paid to</legend>
        <label className="admin-field admin-wide">
          <span>Bank</span>
          <input value={payout.bank} readOnly />
        </label>
        <label className="admin-field">
          <span>Account number</span>
          <input value={payout.number} readOnly className="ad-wd-mono" />
        </label>
        <label className="admin-field">
          <span>Account name</span>
          <input value={payout.name} readOnly />
        </label>
        <small className="admin-muted admin-wide">
          <LockIcon /> Can&apos;t be changed. The account name has to match the payout account on Bachs.
        </small>
      </fieldset>

      <Field label="Amount (₦)" error={errors.amount}>
        <input name="amount" inputMode="numeric" placeholder="e.g. 150000" defaultValue={v?.amount} required autoComplete="off" />
      </Field>
      <Field label="Requested by" error={errors.takenBy}>
        <input name="takenBy" placeholder="e.g. SA Treasurer" defaultValue={v?.takenBy} maxLength={80} required />
      </Field>
      {owner && (
        <Field label="Withdraw from" wide>
          <select name="account" defaultValue={v?.account ?? "main"}>
            <option value="main">Main account</option>
            <option value="publicity">Publicity fund</option>
          </select>
        </Field>
      )}
      <Field label="Reason (optional)" error={errors.note} wide>
        <input name="note" placeholder="e.g. Sound system deposit" defaultValue={v?.note} maxLength={200} />
      </Field>
      {errors.form && (
        <p className="admin-error admin-wide" role="alert">
          {errors.form}
        </p>
      )}
      <div className="admin-actions admin-wide">
        <button className="admin-btn" disabled={pending}>
          {pending ? "Initiating…" : "Initiate withdrawal"}
        </button>
        {state.saved && !pending && <span className="admin-ok">Withdrawal initiated</span>}
      </div>
    </form>
  );
}

function LockIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

function Field({ label, error, hint, wide, children }: { label: string; error?: string; hint?: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <label className={`admin-field ${wide ? "admin-wide" : ""}`} data-invalid={error ? "" : undefined}>
      <span>{label}</span>
      {children}
      {error ? <small className="admin-error">{error}</small> : hint ? <small className="admin-muted">{hint}</small> : null}
    </label>
  );
}
