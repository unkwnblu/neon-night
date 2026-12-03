"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import {
  discountFor,
  formatLagos,
  formatNaira,
  groupLabel,
  maxPerOrder,
  ticketCount,
  tierStatus,
  type PublicTier,
} from "@/lib/ticket-types";
import { checkDiscountCode, startCheckout, type CheckoutState } from "./actions";

function useNow() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);
  return now;
}

function until(iso: string, now: number) {
  const s = Math.max(0, Math.floor((Date.parse(iso) - now) / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor(s / 3600) % 24;
  const m = Math.floor(s / 60) % 60;
  return d ? `${d}d ${h}h ${m}m` : `${h}h ${m}m ${s % 60}s`;
}

export function TicketCheckout({ tiers, paymentsOpen }: { tiers: PublicTier[]; paymentsOpen: boolean }) {
  const [state, action, pending] = useActionState<CheckoutState, FormData>(startCheckout, {});
  const now = useNow();
  const v = state.values;
  const errors = state.errors ?? {};

  const buyable = (t: PublicTier) => now !== null && t.remaining !== 0 && tierStatus(t, now) === "on-sale";
  const [picked, setTierId] = useState(v?.tierId ?? "");
  const [qty, setQty] = useState(Number(v?.quantity ?? 1));
  // Until the buyer picks, default to the first tier that's on sale.
  const tierId = picked || (now === null ? "" : (tiers.find(buyable)?.id ?? ""));
  const tier = tiers.find((t) => t.id === tierId);
  const limit = (t: PublicTier) => Math.min(maxPerOrder(t.groupSize), t.remaining ?? Infinity);
  const max = tier ? limit(tier) : 1;
  const subtotal = tier ? tier.priceNaira * qty : 0;

  // Discount code: checked with the server for a preview; the order itself is priced by the database.
  const emailRef = useRef<HTMLInputElement>(null);
  const [codeOpen, setCodeOpen] = useState(Boolean(v?.discountCode));
  const [codeText, setCodeText] = useState(v?.discountCode ?? "");
  const [applied, setApplied] = useState<{ code: string; percentOff: number; tierId: string } | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [checking, startChecking] = useTransition();
  const shownCodeError = codeError ?? errors.discountCode ?? null;
  // A code checked against a different ticket might not apply to this one.
  const discountApplies = Boolean(applied && tier && applied.tierId === tier.id);
  const discount = discountApplies && applied ? discountFor(subtotal, applied.percentOff) : 0;
  const total = subtotal - discount;

  function applyCode(forTierId = tierId) {
    const code = codeText.trim();
    if (!code || !forTierId) return;
    startChecking(async () => {
      const result = await checkDiscountCode(code, forTierId, emailRef.current?.value ?? "");
      if (result.ok) {
        setApplied({ code: result.code, percentOff: result.percentOff, tierId: forTierId });
        setCodeText(result.code);
        setCodeError(null);
      } else {
        setApplied(null);
        setCodeError(result.error);
      }
    });
  }

  const anyOnSale = tiers.some(buyable);
  const nextOpen = tiers
    .filter((t) => now !== null && t.remaining !== 0 && tierStatus(t, now) === "upcoming")
    .map((t) => t.salesStart)
    .sort()[0];

  return (
    <form action={action} className="tk-form" noValidate>
      <fieldset className="tk-tiers">
        <legend>Choose your ticket</legend>
        {tiers.map((t) => {
          const status = now === null ? null : tierStatus(t, now);
          const soldOut = t.remaining === 0;
          const disabled = !buyable(t);
          return (
            <label key={t.id} className="tk-tier" data-disabled={disabled ? "" : undefined}>
              <input
                type="radio"
                name="tierId"
                value={t.id}
                checked={tierId === t.id}
                disabled={disabled}
                onChange={() => {
                  setTierId(t.id);
                  setQty((q) => Math.min(q, Math.max(1, limit(t))));
                  // Re-check an applied code against the new ticket (it may be limited to certain tickets).
                  if (applied) applyCode(t.id);
                }}
              />
              <span className="tk-tier-body">
                <span className="tk-tier-name">
                  {t.name}
                  {t.groupSize > 1 && !t.name.toLowerCase().includes("group") && (
                    <span className="tk-tier-group">{groupLabel(t.groupSize)}</span>
                  )}
                </span>
                {t.description && <span className="tk-tier-perk">{t.description}</span>}
                <span className="tk-tier-state">
                  {soldOut
                    ? "Sold out"
                    : status === "upcoming"
                      ? `Opens in ${until(t.salesStart, now!)}`
                      : status === "ended"
                        ? "Sales closed"
                        : status === "on-sale"
                          ? t.remaining !== null && t.remaining <= 5
                            ? `Only ${t.remaining} left`
                            : "On sale"
                          : ""}
                </span>
              </span>
              <span className="tk-tier-price">
                {formatNaira(t.priceNaira)}
                {t.groupSize > 1 && t.priceNaira > 0 && (
                  <small>{formatNaira(Math.round(t.priceNaira / t.groupSize))} each</small>
                )}
              </span>
            </label>
          );
        })}
        {errors.tierId && <small className="tk-error">{errors.tierId}</small>}
      </fieldset>

      {!anyOnSale && now !== null && (
        <p className="tk-note">
          {nextOpen ? `Tickets go on sale ${formatLagos(nextOpen)}.` : "No tickets are on sale right now."}
        </p>
      )}

      <div className="tk-qty">
        <span>
          {tier && tier.groupSize > 1 ? "How many groups" : "How many"}
          {tier && tier.groupSize > 1 && <em className="tk-qty-people">{ticketCount(qty * tier.groupSize)}</em>}
        </span>
        <div className="tk-stepper">
          <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} disabled={qty <= 1} aria-label="One fewer">
            −
          </button>
          <output aria-live="polite">{qty}</output>
          <button type="button" onClick={() => setQty((q) => Math.min(max, q + 1))} disabled={qty >= max} aria-label="One more">
            +
          </button>
        </div>
        <input type="hidden" name="quantity" value={qty} />
        {errors.quantity && <small className="tk-error">{errors.quantity}</small>}
      </div>

      <div className="tk-fields">
        <label className="tk-field">
          <span>Full name</span>
          <input name="buyerName" defaultValue={v?.buyerName} autoComplete="name" required />
          {errors.buyerName && <small className="tk-error">{errors.buyerName}</small>}
        </label>
        <label className="tk-field">
          <span>Email</span>
          <input ref={emailRef} name="buyerEmail" type="email" defaultValue={v?.buyerEmail} autoComplete="email" required />
          {errors.buyerEmail && <small className="tk-error">{errors.buyerEmail}</small>}
        </label>
      </div>

      <div className="tk-discount">
        {codeOpen ? (
          <div className="tk-field">
            <span>Discount code</span>
            <div className="tk-code-row">
              <input
                name="discountCode"
                value={codeText}
                onChange={(e) => {
                  setCodeText(e.target.value.toUpperCase());
                  setApplied(null);
                  setCodeError(null);
                }}
                onKeyDown={(e) => {
                  // Enter applies the code instead of submitting the whole order.
                  if (e.key === "Enter") {
                    e.preventDefault();
                    applyCode();
                  }
                }}
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                maxLength={24}
                placeholder="e.g. BELLS20"
                aria-invalid={shownCodeError ? true : undefined}
              />
              <button type="button" className="tk-code-apply" onClick={() => applyCode()} disabled={checking || !codeText.trim() || !tier}>
                {checking ? "Checking…" : discountApplies ? "Applied" : "Apply"}
              </button>
            </div>
            {shownCodeError ? (
              <small className="tk-error" role="alert">
                {shownCodeError}
              </small>
            ) : discountApplies && applied ? (
              <small className="tk-code-ok">
                {applied.code}: {applied.percentOff}% off
              </small>
            ) : null}
          </div>
        ) : (
          <button type="button" className="tk-code-toggle" onClick={() => setCodeOpen(true)}>
            Have a discount code?
          </button>
        )}
      </div>

      {errors.form && (
        <p className="tk-error tk-error-box" role="alert">
          {errors.form}
        </p>
      )}

      <div className="tk-pay">
        <div>
          {discount > 0 && (
            <s className="tk-was" aria-label={`Was ${formatNaira(subtotal)}`}>
              {formatNaira(subtotal)}
            </s>
          )}
          <span>{discount > 0 ? `Total, ${formatNaira(discount)} off` : "Total"}</span>
          <b>{tier ? formatNaira(total).replace("Free", "₦0") : "—"}</b>
        </div>
        <button className="switch" disabled={pending || checking || !tier || !buyable(tier) || !paymentsOpen}>
          {pending
            ? total === 0 && tier
              ? "Confirming…"
              : "Starting payment…"
            : !paymentsOpen
              ? "Payments open soon"
              : total === 0 && tier
                ? "Get my tickets"
                : "Pay securely"}
        </button>
      </div>
      <p className="tk-fine">
        {total === 0 && tier
          ? "Nothing to pay: your tickets are emailed as soon as you confirm."
          : "You'll pay on Bachs' secure checkout. Your tickets are held for 30 minutes while you pay."}
      </p>
    </form>
  );
}
