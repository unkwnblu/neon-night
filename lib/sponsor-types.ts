// Client-safe shape of a sponsor on the public page (lib/sponsors.ts is server-only).
export type PublicSponsor = { id: string; name: string; logoUrl: string; url: string | null };
