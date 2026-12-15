import "server-only";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
export async function recordFailure(
  businessId: string,
  sourceId: string,
  kind: "business" | "confirmation" | "receipt",
) {
  try {
    await getSupabaseAdmin().sql(
      "insert into public.failed_notifications(business_id,source_id,kind) values($1::uuid,$2::uuid,$3) on conflict do nothing",
      [businessId, sourceId, kind],
    );
  } catch {
    console.warn("Could not record failed notification", kind);
  }
}
