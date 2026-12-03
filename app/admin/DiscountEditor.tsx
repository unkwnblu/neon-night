"use client";

import { useActionState, useState } from "react";
import type { DiscountCode } from "@/lib/discount-types";
import { isoToLagosLocal } from "@/lib/ticket-types";
import { removeDiscountAction, saveDiscountAction, type DiscountFormState } from "./discounts/actions";

export type TierChoice = { id: string; name: string };

/** Edits a discount code, or creates one when `discount` is omitted. */
export function DiscountEditor({ discount, tiers }: { discount?: DiscountCode; tiers: TierChoice[] }) {
  const [state, action, pending] = useActionState<DiscountFormState, FormData>(saveDiscountAction, {});
  const errors = state.errors ?? {};
  // After a failed save, refill with what was typed; otherwise show the saved code (or blanks).
  const v = state.values;
  const text = (field: string, saved: string | number | null | undefined) => {
    const typed = v?.[field];
    if (typeof typed === "string") return typed;
    return saved == null ? "" : String(saved);
  };
  const checked = (field: string, saved: boolean) => (v ? v[field] === "on" : saved);
  const pickedTiers = v ? ((v.tierIds as string[] | undefined) ?? []) : (discount?.tierIds ?? []);
  const [code, setCode] = useState(text("code", discount?.code));

  return (
    <form action={action} className="admin-form" noValidate>
      {discount && <input type="hidden" name="id" value={discount.id} />}
      <Field label="Code" error={errors.code} hint="What buyers type at checkout. Not case-sensitive.">
        <input
          name="code"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/\s+/g, ""))}
          placeholder="BELLS20"
          maxLength={24}
          autoCapitalize="characters"
          spellCheck={false}
          required
        />
      </Field>
      <Field label="Percent off" error={errors.percentOff} hint="100 makes the tickets free, with no payment step.">
        <input name="percentOff" inputMode="numeric" defaultValue={text("percentOff", discount?.percentOff)} placeholder="20" required />
      </Field>
      <Field label="Max uses (optional)" error={errors.maxUses} hint="Orders, not tickets. Empty means no limit.">
        <input name="maxUses" inputMode="numeric" defaultValue={text("maxUses", discount?.maxUses)} placeholder="No limit" />
      </Field>
      <Field label="Expires (optional, Lagos time)" error={errors.expiresAt}>
        <input type="datetime-local" name="expiresAt" defaultValue={text("expiresAt", isoToLagosLocal(discount?.expiresAt ?? null))} />
      </Field>
      <fieldset className="admin-field admin-wide">
        <span>Works on</span>
        <div className="admin-tier-picks">
          {tiers.map((t) => (
            <label key={t.id} className="admin-check admin-check-inline">
              <input type="checkbox" name="tierIds" value={t.id} defaultChecked={pickedTiers.includes(t.id)} />
              <span>{t.name}</span>
            </label>
          ))}
        </div>
        <small className="admin-muted">Tick none for every ticket, including ones you add later.</small>
      </fieldset>
      <Field label="Note (optional)" error={errors.note} wide>
        <input name="note" defaultValue={text("note", discount?.note)} placeholder="e.g. For the dance society" maxLength={200} />
      </Field>
      <label className="admin-check">
        <input type="checkbox" name="onePerEmail" defaultChecked={checked("onePerEmail", discount?.onePerEmail ?? false)} />
        <span>Once per buyer (one order per email address)</span>
      </label>
      <label className="admin-check">
        <input type="checkbox" name="active" defaultChecked={checked("active", discount?.active ?? true)} />
        <span>Switched on</span>
      </label>

      {errors.form && (
        <p className="admin-error admin-wide" role="alert">
          {errors.form}
        </p>
      )}
      <div className="admin-actions admin-wide">
        <button className="admin-btn" disabled={pending}>
          {pending ? "Saving…" : discount ? "Save changes" : "Add code"}
        </button>
        {state.saved && !pending && <span className="admin-ok">Saved</span>}
        {discount && (
          <button
            className="admin-btn admin-btn-danger"
            formAction={removeDiscountAction}
            formNoValidate
            onClick={(e) => {
              const used = discount.uses ? ` Orders that already used it keep their discount.` : "";
              if (!confirm(`Delete the code ${discount.code}? It stops working straight away.${used} To pause it instead, untick "Switched on".`)) e.preventDefault();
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
