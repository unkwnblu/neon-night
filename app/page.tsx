import Experience from "@/components/Experience";
import { getPublicSponsors } from "@/lib/sponsors";
import { getPublicTiers } from "@/lib/tickets";

export default async function Home() {
  // Cached; refreshed as soon as an admin saves a tier.
  const [tiers, sponsors] = await Promise.all([getPublicTiers(), getPublicSponsors()]);
  return <Experience tiers={tiers} sponsors={sponsors} />;
}
