"use client";

import type { TicketTier } from "@/lib/ticket-types";
import { TierEditor } from "../../TierEditor";
import { EditDrawer } from "../../ui/EditDrawer";

/** Opens the tier form in a side panel: edits `tier`, or creates one when it's omitted. */
export function TierDrawer({ tier }: { tier?: TicketTier }) {
  return tier ? (
    <EditDrawer title={tier.name} subtitle="Changes show on the site as soon as you save.">
      <TierEditor tier={tier} />
    </EditDrawer>
  ) : (
    <EditDrawer kind="new" label="New tier" title="New tier" subtitle="Add a ticket type: price, how many and when it goes on sale.">
      <TierEditor />
    </EditDrawer>
  );
}
