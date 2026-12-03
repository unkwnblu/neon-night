"use server";

// Kept apart from app/admin/actions.ts so discount codes can change independently of the rest of /admin.
import { refresh } from "next/cache";
import { requireAdmin } from "@/lib/admin-auth";
import { parseDiscountForm, type DiscountErrors } from "@/lib/discount-types";
import { createDiscountCode, deleteDiscountCode, updateDiscountCode } from "@/lib/discounts";

/** `values` echoes the submission back on failure, because React clears the form after every submit. */
export type DiscountFormState = { errors?: DiscountErrors; saved?: number; values?: Record<string, string | string[]> };

function echo(form: FormData) {
  const out: Record<string, string | string[]> = {};
  for (const key of new Set([...form.keys()].filter((k) => !k.startsWith("$")))) {
    const all = form.getAll(key).map(String);
    out[key] = key === "tierIds" ? all : all[0];
  }
  return out;
}

export async function saveDiscountAction(_prev: DiscountFormState, form: FormData): Promise<DiscountFormState> {
  await requireAdmin();
  const { input, errors } = parseDiscountForm(form);
  if (errors) return { errors, values: echo(form) };
  const id = String(form.get("id") ?? "");
  try {
    if (id) await updateDiscountCode(id, input);
    else await createDiscountCode(input);
  } catch (e) {
    return { errors: { form: (e as Error).message }, values: echo(form) };
  }
  refresh();
  return { saved: Date.now() };
}

export async function removeDiscountAction(form: FormData) {
  await requireAdmin();
  const id = String(form.get("id") ?? "");
  if (!id) return;
  await deleteDiscountCode(id);
  refresh();
}
