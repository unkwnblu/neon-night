import "server-only";
import { connection } from "next/server";
import { supabase } from "./supabase";
import { lagosDay } from "./ticket-types";

/** Where every withdrawal is paid out to. Shown locked on /admin/withdrawals: the name must match the payout account registered on Bachs. */
export const PAYOUT_ACCOUNT = {
  bank: "United Bank for Africa (UBA)",
  number: "2146803734",
  name: "Agbale Dwayne Utomi-ivbi",
} as const;

export type WithdrawalAccount = "main" | "publicity";

export type Withdrawal = {
  id: string;
  amountNaira: number;
  account: WithdrawalAccount;
  /** "YYYY-MM-DD", Lagos. */
  withdrawnOn: string;
  takenBy: string;
  note: string | null;
  loggedBy: "owner" | "admin";
  createdAt: string;
};

export type WithdrawalInput = Omit<Withdrawal, "id" | "createdAt">;

type Row = {
  id: string;
  amount_naira: number;
  account: WithdrawalAccount;
  withdrawn_on: string;
  taken_by: string;
  note: string | null;
  logged_by: "owner" | "admin";
  created_at: string;
};

const isMissingTable = (error: { code?: string; message: string }) =>
  error.code === "42P01" || error.code === "PGRST205" || /withdrawals.*(does not exist|schema cache)/i.test(error.message);

function friendly(error: { code?: string; message: string }): Error {
  if (/fetch failed/i.test(error.message)) {
    return new Error("Couldn't reach the database, so nothing was saved. Check your connection and try again.");
  }
  if (isMissingTable(error)) {
    return new Error("The withdrawals table hasn't been created in the database yet.");
  }
  return new Error(error.message);
}

/** Newest first. Admins only get the main account; the owner gets the publicity fund too. Never cached. */
export async function getWithdrawals({
  owner = false,
}: { owner?: boolean } = {}): Promise<{ withdrawals: Withdrawal[]; today: string; missingTable?: boolean }> {
  await connection();
  let q = supabase()
    .from("withdrawals")
    .select("id, amount_naira, account, withdrawn_on, taken_by, note, logged_by, created_at")
    .order("withdrawn_on", { ascending: false })
    .order("created_at", { ascending: false });
  if (!owner) q = q.eq("account", "main");
  const { data, error } = await q;
  // Migration 20261210120000_withdrawals.sql not applied yet: show the page with a notice instead of crashing.
  if (error && isMissingTable(error)) return { withdrawals: [], today: lagosDay(Date.now()), missingTable: true };
  if (error) throw friendly(error);
  const withdrawals = (data as Row[]).map((r) => ({
    id: r.id,
    amountNaira: r.amount_naira,
    account: r.account,
    withdrawnOn: r.withdrawn_on,
    takenBy: r.taken_by,
    note: r.note,
    loggedBy: r.logged_by,
    createdAt: r.created_at,
  }));
  // Today in Lagos, for the date picker's default and limit.
  return { withdrawals, today: lagosDay(Date.now()) };
}

export async function createWithdrawal(input: WithdrawalInput) {
  const { error } = await supabase().from("withdrawals").insert({
    amount_naira: input.amountNaira,
    account: input.account,
    withdrawn_on: input.withdrawnOn,
    taken_by: input.takenBy,
    note: input.note,
    logged_by: input.loggedBy,
  });
  if (error) throw friendly(error);
}
