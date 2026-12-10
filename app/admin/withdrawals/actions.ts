"use server";

import { refresh } from "next/cache";
import { requireAdmin } from "@/lib/admin-auth";
import { lagosDay } from "@/lib/ticket-types";
import { createWithdrawal } from "@/lib/withdrawals";

export type WithdrawalFormState = {
  errors?: Partial<Record<"amount" | "takenBy" | "note" | "form", string>>;
  saved?: number;
  /** Echoed back on failure, because React clears the form after every submit. */
  values?: Record<string, string>;
};

export async function logWithdrawalAction(_prev: WithdrawalFormState, form: FormData): Promise<WithdrawalFormState> {
  const role = await requireAdmin();
  const values = {
    amount: String(form.get("amount") ?? ""),
    takenBy: String(form.get("takenBy") ?? ""),
    note: String(form.get("note") ?? ""),
    account: String(form.get("account") ?? "main"),
  };
  const errors: WithdrawalFormState["errors"] = {};

  const amountText = values.amount.replace(/[₦,\s]/g, "");
  const amount = /^\d+$/.test(amountText) ? Number(amountText) : NaN;
  if (!amount || amount < 1 || amount > 100_000_000) errors.amount = "Enter the amount in naira, e.g. 150000.";
  // Dated the day it's initiated, Lagos time.
  const day = lagosDay(Date.now());
  const takenBy = values.takenBy.trim();
  if (!takenBy) errors.takenBy = "Enter who is requesting it.";
  else if (takenBy.length > 80) errors.takenBy = "Keep it under 80 characters.";
  const note = values.note.trim();
  if (note.length > 200) errors.note = "Keep the reason under 200 characters.";
  // Only the owner can log against the publicity fund.
  const account = role === "owner" && values.account === "publicity" ? "publicity" : "main";

  if (Object.keys(errors).length) return { errors, values };
  try {
    await createWithdrawal({ amountNaira: amount, account, withdrawnOn: day, takenBy, note: note || null, loggedBy: role });
  } catch (e) {
    return { errors: { form: (e as Error).message }, values };
  }
  refresh();
  return { saved: Date.now() };
}
