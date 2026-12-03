// Discount code shapes and form validation. No server-only imports, so client components can use them.
import { DISCOUNT_CODE, lagosLocalToIso, normaliseDiscountCode } from "./ticket-types";

export type DiscountCode = {
  id: string;
  /** Upper-case, e.g. BELLS20. */
  code: string;
  percentOff: number;
  /** null = no limit. */
  maxUses: number | null;
  /** ISO date-time, or null for no expiry. */
  expiresAt: string | null;
  /** null = works on every ticket. */
  tierIds: string[] | null;
  onePerEmail: boolean;
  active: boolean;
  note: string | null;
  /** Orders using it: paid plus checkouts still being paid for. */
  uses: number;
  /** Naira taken off paid orders. */
  givenAwayNaira: number;
};

export type DiscountInput = Omit<DiscountCode, "id" | "uses" | "givenAwayNaira">;
export type DiscountErrors = Partial<Record<keyof DiscountInput | "form", string>>;

export type DiscountStatus = "live" | "off" | "expired" | "used-up";

export function discountStatus(d: DiscountCode, now: number): DiscountStatus {
  if (!d.active) return "off";
  if (d.expiresAt && now >= Date.parse(d.expiresAt)) return "expired";
  if (d.maxUses !== null && d.uses >= d.maxUses) return "used-up";
  return "live";
}

export function parseDiscountForm(
  form: FormData,
): { input: DiscountInput; errors: null } | { input: null; errors: DiscountErrors } {
  const errors: DiscountErrors = {};
  const code = normaliseDiscountCode(String(form.get("code") ?? ""));
  const percentText = String(form.get("percentOff") ?? "").replace(/[%\s]/g, "");
  const maxText = String(form.get("maxUses") ?? "").replace(/[,\s]/g, "");
  const expiresText = String(form.get("expiresAt") ?? "");
  const expiresAt = expiresText ? lagosLocalToIso(expiresText) : null;
  const tierIds = form.getAll("tierIds").map(String).filter(Boolean);
  const note = String(form.get("note") ?? "").trim();

  if (!code) errors.code = "Enter a code, e.g. BELLS20.";
  else if (!DISCOUNT_CODE.test(code)) errors.code = "Use 3 to 24 letters or numbers (dashes and underscores are fine, no spaces).";
  const percentOff = /^\d+$/.test(percentText) ? Number(percentText) : NaN;
  if (Number.isNaN(percentOff) || percentOff < 1 || percentOff > 100) errors.percentOff = "Enter a percentage from 1 to 100.";
  const maxUses = maxText ? (/^\d+$/.test(maxText) ? Number(maxText) : NaN) : null;
  if (maxUses !== null && (Number.isNaN(maxUses) || maxUses < 1)) errors.maxUses = "Enter how many orders can use it, or leave it empty for no limit.";
  if (expiresText && !expiresAt) errors.expiresAt = "That date isn't valid.";
  if (note.length > 200) errors.note = "Keep the note under 200 characters.";

  if (Object.keys(errors).length) return { input: null, errors };
  return {
    input: {
      code,
      percentOff,
      maxUses,
      expiresAt,
      // Nothing ticked means every ticket.
      tierIds: tierIds.length ? tierIds : null,
      onePerEmail: form.get("onePerEmail") === "on",
      active: form.get("active") === "on",
      note: note || null,
    },
    errors: null,
  };
}
