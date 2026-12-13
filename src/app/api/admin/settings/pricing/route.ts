import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAppCheck, serverErrorStatus } from "@/lib/serverAuth";
import { requireAdmin, writeAdminAudit } from "@/lib/adminApi";
import { PRICE_FIELDS, getPlatformPricing, isValidPriceMinor } from "@/lib/platformPricing";

/** Super-admin editor for the paid-promotion prices in `platformConfig/pricing`. */
export async function GET(request: Request) {
  try {
    await requireAppCheck(request);
    await requireAdmin(request);
    return NextResponse.json({ pricing: await getPlatformPricing() });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not load pricing.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function PATCH(request: Request) {
  try {
    await requireAppCheck(request);
    const admin = await requireAdmin(request);

    const body = (await request.json()) as Record<string, unknown>;
    const updates: Record<string, number> = {};
    for (const field of PRICE_FIELDS) {
      if (body[field] === undefined) continue;
      if (!isValidPriceMinor(body[field])) {
        return NextResponse.json(
          { error: "Each price must be a whole number of pence between 1 and 100000." },
          { status: 400 },
        );
      }
      updates[field] = body[field] as number;
    }
    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ error: "No prices supplied." }, { status: 400 });
    }

    const before = await getPlatformPricing();

    // Writes Supabase platform_config, which is what getPlatformPricing() reads.
    // This previously wrote Firestore `platformConfig/pricing` while the reader
    // was already on Supabase, so every price edit returned 200 and changed
    // nothing - the response even echoed the old values back.
    // jsonb is written whole, so merge over what's already stored.
    const supabase = getSupabaseAdmin();
    const { data: current } = await supabase
      .from("platform_config")
      .select("value")
      .eq("key", "pricing")
      .maybeSingle();
    const baseValue = (current?.value && typeof current.value === "object" ? current.value : {}) as Record<string, unknown>;

    const { error: writeError } = await supabase.from("platform_config").upsert(
      {
        key: "pricing",
        value: { ...baseValue, ...updates, currency: "GBP", updatedAt: Date.now(), updatedBy: admin.uid },
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" },
    );
    if (writeError) throw new Error(writeError.message);

    await writeAdminAudit({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: "platform_pricing.update",
      targetPath: "platform_config/pricing",
      diff: Object.fromEntries(
        Object.entries(updates).map(([key, value]) => [key, { from: before[key as never], to: value }]),
      ),
    });

    return NextResponse.json({ pricing: await getPlatformPricing() });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not update pricing.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
