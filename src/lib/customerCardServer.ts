import "server-only";

import type { AdminClient } from "@/lib/supabaseAdmin";
import { loadCardForBusiness, loadOwnCard, type CardDb, type CustomerCard } from "@/lib/customerCard";

/**
 * Server half of the salon card: the loaders in src/lib/customerCard.ts
 * (where the access rule lives and is tested) run with the admin client.
 */

export { UUID_RE } from "@/lib/customerCard";

const asDb = (admin: AdminClient) => admin as unknown as CardDb;

/** The card for `businessId`, or null when that business has no booking with her (-> 404). */
export function loadCustomerCardForBusiness(admin: AdminClient, businessId: string, customerId: string): Promise<CustomerCard | null> {
  return loadCardForBusiness(asDb(admin), businessId, customerId);
}

/** Her own preview (see loadOwnCard). */
export function loadOwnCustomerCard(admin: AdminClient, customerId: string, wantedBusinessId: string | null) {
  return loadOwnCard(asDb(admin), customerId, wantedBusinessId);
}
