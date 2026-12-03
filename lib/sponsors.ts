import "server-only";
import { randomUUID } from "node:crypto";
import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";
import { isSupabaseConfigured, supabase } from "./supabase";

export const SPONSORS_TAG = "sponsors";
const BUCKET = "sponsor-logos";
export const MAX_LOGO_BYTES = 2 * 1024 * 1024;

export type Sponsor = {
  id: string;
  name: string;
  logoUrl: string;
  url: string | null;
  sortOrder: number;
  hidden: boolean;
};
export type { PublicSponsor } from "./sponsor-types";
import type { PublicSponsor } from "./sponsor-types";

type Row = { id: string; name: string; logo_path: string; url: string | null; sort_order: number; is_hidden: boolean };

const logoUrl = (path: string) => supabase().storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
const fromRow = (r: Row): Sponsor => ({
  id: r.id,
  name: r.name,
  logoUrl: logoUrl(r.logo_path),
  url: r.url,
  sortOrder: r.sort_order,
  hidden: r.is_hidden,
});
const COLUMNS = "id, name, logo_path, url, sort_order, is_hidden";

/** Visible sponsors for the public page; refreshed the moment an admin saves (see updateTag). */
export async function getPublicSponsors(): Promise<PublicSponsor[]> {
  "use cache";
  cacheTag(SPONSORS_TAG);
  cacheLife("minutes");
  if (!isSupabaseConfigured()) return [];
  const { data, error } = await supabase()
    .from("sponsors")
    .select(COLUMNS)
    .eq("is_hidden", false)
    .order("sort_order")
    .order("created_at");
  if (error) {
    console.error("Could not load sponsors:", error.message);
    return [];
  }
  return (data as Row[]).map((r) => {
    const s = fromRow(r);
    return { id: s.id, name: s.name, logoUrl: s.logoUrl, url: s.url };
  });
}

/** Every sponsor, hidden ones included. Admin only; never cached. */
export async function getAllSponsors(): Promise<Sponsor[]> {
  await connection();
  const { data, error } = await supabase().from("sponsors").select(COLUMNS).order("sort_order").order("created_at");
  if (error) throw new Error(`Could not load sponsors: ${error.message}`);
  return (data as Row[]).map(fromRow);
}

/**
 * Checks an uploaded logo really is the image type it claims (by its first bytes, not its name),
 * and returns the file extension to store it under.
 */
async function checkLogo(file: File): Promise<{ ext: string; type: string; bytes: Buffer }> {
  if (file.size === 0) throw new Error("Choose a logo file.");
  if (file.size > MAX_LOGO_BYTES) throw new Error("Logos must be 2MB or smaller.");
  const bytes = Buffer.from(await file.arrayBuffer());
  const head = bytes.subarray(0, 16);
  if (head[0] === 0x89 && head.subarray(1, 4).toString() === "PNG") return { ext: "png", type: "image/png", bytes };
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return { ext: "jpg", type: "image/jpeg", bytes };
  if (head.subarray(0, 4).toString() === "RIFF" && head.subarray(8, 12).toString() === "WEBP")
    return { ext: "webp", type: "image/webp", bytes };
  const text = bytes.subarray(0, 2048).toString("utf8").trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(text))
    return { ext: "svg", type: "image/svg+xml", bytes };
  throw new Error("Logos must be PNG, JPG, WebP or SVG.");
}

async function uploadLogo(file: File) {
  const { ext, type, bytes } = await checkLogo(file);
  const path = `${randomUUID()}.${ext}`;
  const { error } = await supabase().storage.from(BUCKET).upload(path, bytes, { contentType: type, upsert: false });
  if (error) throw new Error(`Couldn't upload the logo: ${error.message}`);
  return path;
}

export type SponsorInput = { name: string; url: string | null; sortOrder: number; hidden: boolean };

export async function createSponsor(input: SponsorInput, logo: File) {
  const path = await uploadLogo(logo);
  const { error } = await supabase()
    .from("sponsors")
    .insert({ name: input.name, url: input.url, sort_order: input.sortOrder, is_hidden: input.hidden, logo_path: path });
  if (error) {
    await supabase().storage.from(BUCKET).remove([path]);
    throw new Error(error.message);
  }
}

/** Updates details, and swaps the logo if a new file was given (removing the old one). */
export async function updateSponsor(id: string, input: SponsorInput, logo: File | null) {
  const db = supabase();
  const { data: old } = await db.from("sponsors").select("logo_path").eq("id", id).single<{ logo_path: string }>();
  const path = logo ? await uploadLogo(logo) : null;
  const { error } = await db
    .from("sponsors")
    .update({ name: input.name, url: input.url, sort_order: input.sortOrder, is_hidden: input.hidden, ...(path ? { logo_path: path } : {}) })
    .eq("id", id);
  if (error) {
    if (path) await db.storage.from(BUCKET).remove([path]);
    throw new Error(error.message);
  }
  if (path && old?.logo_path) await db.storage.from(BUCKET).remove([old.logo_path]);
}

export async function deleteSponsor(id: string) {
  const db = supabase();
  const { data: old } = await db.from("sponsors").select("logo_path").eq("id", id).single<{ logo_path: string }>();
  const { error } = await db.from("sponsors").delete().eq("id", id);
  if (error) throw new Error(error.message);
  if (old?.logo_path) await db.storage.from(BUCKET).remove([old.logo_path]);
}
