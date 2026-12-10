"use server";

import { requireDoor } from "@/lib/admin-auth";
import {
  checkInStats,
  checkInTicket,
  lookupTicket,
  recentCheckIns,
  undoCheckIn,
  type CheckIn,
  type ScanResult,
} from "@/lib/checkin";

type Stats = { issued: number; checkedIn: number };
export type ScanResponse = { result?: ScanResult; error?: string; stats?: Stats; recent?: CheckIn[] };

async function run(fn: () => Promise<ScanResult>, withList: boolean): Promise<ScanResponse> {
  await requireDoor();
  try {
    // Count after the change, so the header and list include the ticket just verified.
    const result = await fn();
    const [stats, recent] = await Promise.all([checkInStats(), withList ? recentCheckIns() : undefined]);
    return { result, stats, recent };
  } catch (e) {
    console.error("Check-in failed:", e);
    return { error: "Couldn't reach the ticket database. Check the connection and try again." };
  }
}

export async function scanAction(code: string) {
  return run(() => lookupTicket(code), false);
}

export async function verifyAction(code: string) {
  return run(() => checkInTicket(code), true);
}

export async function undoAction(code: string) {
  return run(() => undoCheckIn(code), true);
}

/** Picks up check-ins made on other phones. */
export async function refreshCheckInsAction(): Promise<{ stats?: Stats; recent?: CheckIn[] }> {
  await requireDoor();
  try {
    const [stats, recent] = await Promise.all([checkInStats(), recentCheckIns()]);
    return { stats, recent };
  } catch (e) {
    console.error("Check-in list refresh failed:", e);
    return {};
  }
}
