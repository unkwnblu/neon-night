import "server-only";
import { connection } from "next/server";
import type { DiscountCode, DiscountInput } from "./discount-types";
import { supabase } from "./supabase";

type Row = {
  id: string;
  code: string;
  percent_off: number;
  max_uses: number | null;
  expires_at: string | null;
  tier_ids: string[] | null;
  one_per_email: boolean;
  is_active: boolean;
  note: string | null;
};

const toRow = (d: DiscountInput) => ({
  code: d.code,
  percent_off: d.percentOff,
  max_uses: d.maxUses,
  expires_at: d.expiresAt,
  tier_ids: d.tierIds,
  one_per_email: d.onePerEmail,
  is_active: d.active,
  note: d.note,
  updated_at: new Date().toISOString(),
});

/** Every code with how often it's been used. Admin only; never cached. */
export async function getDiscountCodes(): Promise<{ codes: DiscountCode[]; loadedAt: number }> {
  await connection();
  const db = supabase();
  const [codes, stats] = await Promise.all([
    db
      .from("discount_codes")
      .select("id, code, percent_off, max_uses, expires_at, tier_ids, one_per_email, is_active, note")
      .order("created_at", { ascending: false }),
    db.rpc("discount_code_stats"),
  ]);
  if (codes.error) throw new Error(`Could not load discount codes: ${codes.error.message}`);
  if (stats.error) throw new Error(`Could not load discount code usage: ${stats.error.message}`);
  const usage = new Map(
    (stats.data as { code_id: string; uses: number; discount_naira: number }[]).map((s) => [s.code_id, s]),
  );
  return {
    codes: (codes.data as Row[]).map((r) => ({
      id: r.id,
      code: r.code,
      percentOff: r.percent_off,
      maxUses: r.max_uses,
      expiresAt: r.expires_at ? new Date(r.expires_at).toISOString() : null,
      tierIds: r.tier_ids,
      onePerEmail: r.one_per_email,
      active: r.is_active,
      note: r.note,
      uses: usage.get(r.id)?.uses ?? 0,
      givenAwayNaira: usage.get(r.id)?.discount_naira ?? 0,
    })),
    loadedAt: Date.now(),
  };
}

function friendly(error: { code?: string; message: string; details?: string }): Error {
  // 23505: the unique constraint on code.
  if (error.code === "23505") return new Error("Another discount code already uses that code.");
  // The request never reached Supabase (connection dropped or timed out), so nothing was saved.
  if (/fetch failed/i.test(error.message)) {
    console.error("Supabase request failed:", error.message, error.details ?? "");
    return new Error("Couldn't reach the database, so nothing was saved. Check your connection and try again.");
  }
  return new Error(error.message);
}

export async function createDiscountCode(input: DiscountInput) {
  const { error } = await supabase().from("discount_codes").insert(toRow(input));
  if (error) throw friendly(error);
}

export async function updateDiscountCode(id: string, input: DiscountInput) {
  const { error } = await supabase().from("discount_codes").update(toRow(input)).eq("id", id);
  if (error) throw friendly(error);
}

/** Orders that used it keep a copy of the code and what it took off. */
export async function deleteDiscountCode(id: string) {
  const { error } = await supabase().from("discount_codes").delete().eq("id", id);
  if (error) throw friendly(error);
}
