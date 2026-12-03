"use server";

import { updateTag } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { createCheckout, isBachsConfigured } from "@/lib/bachs";
import { fulfilSale } from "@/lib/fulfil";
import { supabase } from "@/lib/supabase";
import { DISCOUNT_CODE, normaliseDiscountCode, parseCheckoutForm, type CheckoutErrors } from "@/lib/ticket-types";
import { TIERS_TAG } from "@/lib/tickets";

/** How long tickets are held while the buyer pays; the Bachs checkout expires at the same time. */
const HOLD_MINUTES = 30;

export type CheckoutState = { errors?: CheckoutErrors; values?: Record<string, string> };

async function siteOrigin() {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/** Our own messages about a discount code (from check_discount_code), shown under the code box. */
const isCodeMessage = (message: string) => /\bcode\b/i.test(message);

export type DiscountCheck = { ok: true; code: string; percentOff: number } | { ok: false; error: string };

/**
 * Lets the buyer see their discount before paying. Only a preview: the code is checked again,
 * with its limits enforced, when the order is placed.
 */
export async function checkDiscountCode(rawCode: string, tierId: string, buyerEmail: string): Promise<DiscountCheck> {
  const code = normaliseDiscountCode(rawCode);
  if (!DISCOUNT_CODE.test(code) || !tierId) return { ok: false, error: "That code isn't valid." };
  const { data, error } = await supabase()
    .rpc("check_discount_code", { p_code: code, p_tier_id: tierId, p_buyer_email: buyerEmail.trim() || null })
    .single<{ code: string; percent_off: number }>();
  if (error || !data) {
    if (error?.code !== "P0001") console.error("Could not check discount code:", error?.message);
    // Slows down anyone trying to guess codes.
    await new Promise((r) => setTimeout(r, 600));
    return { ok: false, error: error?.code === "P0001" ? error.message : "Couldn't check that code. Try again." };
  }
  return { ok: true, code: data.code, percentOff: data.percent_off };
}

export async function startCheckout(_prev: CheckoutState, form: FormData): Promise<CheckoutState> {
  const values = Object.fromEntries(
    [...form.entries()].filter(([k]) => !k.startsWith("$")).map(([k, v]) => [k, String(v)]),
  );
  if (!isBachsConfigured()) return { errors: { form: "Online payments aren't open yet. Check back soon." }, values };

  const { input, errors } = parseCheckoutForm(form);
  if (errors) return { errors, values };

  const db = supabase();
  // Holds the tickets, or refuses if the tier isn't on sale or doesn't have enough left.
  const { data: sale, error } = await db
    .rpc("reserve_online_sale", {
      p_tier_id: input.tierId,
      p_buyer_name: input.buyerName,
      p_buyer_email: input.buyerEmail,
      p_quantity: input.quantity,
      p_hold_minutes: HOLD_MINUTES,
      p_discount_code: input.discountCode || null,
    })
    .single<{ id: string; total_naira: number; status: string }>();
  if (error || !sale) {
    const friendly = error?.code === "P0001" || error?.code === "P0002";
    if (!friendly) console.error("Could not reserve tickets:", error?.message);
    if (friendly && input.discountCode && isCodeMessage(error!.message)) {
      return { errors: { discountCode: error!.message }, values };
    }
    return { errors: { form: friendly ? error!.message : "Something went wrong. Please try again." }, values };
  }

  // Nothing to pay (a 100% code or a free tier): the database has already confirmed the order,
  // so skip Bachs, send the tickets and go straight to the confirmation page.
  if (sale.status === "paid") {
    after(() => fulfilSale(sale.id).catch((e) => console.error(`Tickets for free order ${sale.id} failed:`, e)));
    updateTag(TIERS_TAG);
    redirect(`/tickets/success/${sale.id}`);
  }

  const origin = await siteOrigin();
  let checkoutUrl: string;
  try {
    const checkout = await createCheckout({
      reference: sale.id,
      amountNaira: sale.total_naira,
      customer: { email: input.buyerEmail, name: input.buyerName },
      successUrl: `${origin}/tickets/success/${sale.id}`,
      cancelUrl: `${origin}/tickets?cancelled=1`,
      expiresInMinutes: HOLD_MINUTES,
      metadata: { sale_id: sale.id, quantity: String(input.quantity) },
    });
    await db.from("ticket_sales").update({ checkout_id: checkout.checkoutId }).eq("id", sale.id);
    checkoutUrl = checkout.checkoutUrl;
  } catch (e) {
    // Give the tickets straight back rather than holding them for 30 minutes.
    await db.from("ticket_sales").update({ status: "expired" }).eq("id", sale.id);
    console.error("Could not start Bachs checkout:", (e as Error).message);
    return { errors: { form: "We couldn't start the payment. Please try again in a moment." }, values };
  }

  updateTag(TIERS_TAG);
  redirect(checkoutUrl);
}
