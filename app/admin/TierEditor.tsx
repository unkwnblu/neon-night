"use client";

import { useActionState, useState } from "react";
import { isoToLagosLocal, type TicketTier } from "@/lib/ticket-types";
import { removeTier, saveTier, type DeleteState, type TierFormState } from "./actions";

/** Edits an existing tier, or creates a new one when `tier` is omitted. */
export function TierEditor({ tier }: { tier?: TicketTier }) {
  const [state, action, pending] = useActionState<TierFormState, FormData>(saveTier, {});
  const [deleteState, deleteAction, deleting] = useActionState<DeleteState, FormData>(removeTier, {});
  const errors = state.errors ?? {};
  // After a failed save, refill with what was typed; otherwise show the saved tier (or blanks).
  const v = state.values;
  const val = (field: string, saved: string | number | undefined | null) => v?.[field] ?? (saved == null ? "" : String(saved));
  // A saved tier with no quantity is unlimited; a brand-new tier starts limited.
  const [unlimited, setUnlimited] = useState(v ? v.unlimited === "on" : tier ? tier.quantity === null : false);
  const [groupText, setGroupText] = useState(val("groupSize", tier?.groupSize ?? 1));
  const groupSize = /^\d+$/.test(groupText.trim()) ? Number(groupText.trim()) : 1;

  return (
    <form action={action} className="admin-form" noValidate>
      {tier && <input type="hidden" name="id" value={tier.id} />}
      <Field label="Name" error={errors.name} wide>
        <input name="name" defaultValue={val("name", tier?.name)} placeholder="Early Bird" maxLength={60} required />
      </Field>
      <Field label={groupSize > 1 ? `Price for the group (₦)` : "Price (₦)"} error={errors.priceNaira}>
        <input name="price" inputMode="numeric" defaultValue={val("price", tier?.priceNaira)} placeholder={groupSize > 1 ? "20000" : "5000"} required />
      </Field>
      <Field
        label="People per ticket"
        error={errors.groupSize}
        hint={groupSize > 1 ? `A combo: one purchase admits ${groupSize} people, each with their own QR code.` : "1 for a normal ticket. 3 or 5 for a group combo."}
      >
        <input
          name="groupSize"
          inputMode="numeric"
          value={groupText}
          onChange={(e) => setGroupText(e.target.value)}
          placeholder="1"
        />
      </Field>
      <Field label={groupSize > 1 ? "How many groups" : "Quantity"} error={errors.quantity}>
        <div className="admin-qty">
          <input
            name="quantity"
            inputMode="numeric"
            defaultValue={val("quantity", tier?.quantity)}
            placeholder={unlimited ? "No limit" : "200"}
            disabled={unlimited}
            required={!unlimited}
          />
          <label className="admin-check admin-check-inline">
            <input type="checkbox" name="unlimited" checked={unlimited} onChange={(e) => setUnlimited(e.target.checked)} />
            <span>Unlimited</span>
          </label>
        </div>
      </Field>
      <Field label="Goes on sale (Lagos time)" error={errors.salesStart}>
        <input type="datetime-local" name="salesStart" defaultValue={val("salesStart", isoToLagosLocal(tier?.salesStart ?? null))} required />
      </Field>
      <Field label="Sales end (optional)" error={errors.salesEnd}>
        <input type="datetime-local" name="salesEnd" defaultValue={val("salesEnd", isoToLagosLocal(tier?.salesEnd ?? null))} />
      </Field>
      <Field label="Description (optional)" error={errors.description} wide>
        <input name="description" defaultValue={val("description", tier?.description)} placeholder="Limited first release" maxLength={200} />
      </Field>
      <Field label="Order on page" error={errors.sortOrder}>
        <input name="sortOrder" inputMode="numeric" defaultValue={val("sortOrder", tier?.sortOrder ?? 0)} />
      </Field>
      <label className="admin-check">
        <input type="checkbox" name="hidden" defaultChecked={v ? v.hidden === "on" : tier?.hidden} />
        <span>Hide from the public page</span>
      </label>

      {errors.form && <p className="admin-error admin-wide" role="alert">{errors.form}</p>}
      {deleteState.error && <p className="admin-error admin-wide" role="alert">{deleteState.error}</p>}
      <div className="admin-actions admin-wide">
        <button className="admin-btn" disabled={pending}>
          {pending ? "Saving…" : tier ? "Save changes" : "Add tier"}
        </button>
        {state.saved && !pending && <span className="admin-ok">Saved</span>}
        {tier && (
          <button
            className="admin-btn admin-btn-danger"
            formAction={deleteAction}
            disabled={deleting}
            formNoValidate
            onClick={(e) => {
              if (!confirm(`Delete "${tier.name}"? This can't be undone.`)) e.preventDefault();
            }}
          >
            Delete
          </button>
        )}
      </div>
    </form>
  );
}

function Field({
  label,
  error,
  hint,
  wide,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className={`admin-field ${wide ? "admin-wide" : ""}`} data-invalid={error ? "" : undefined}>
      <span>{label}</span>
      {children}
      {error ? <small className="admin-error">{error}</small> : hint ? <small className="admin-muted">{hint}</small> : null}
    </label>
  );
}
