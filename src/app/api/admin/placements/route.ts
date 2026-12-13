import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { getStripe } from "@/lib/stripeClient";
import { requireAppCheck, serverErrorStatus } from "@/lib/serverAuth";
import { requireAdmin, writeAdminAudit } from "@/lib/adminApi";
import { placementSlotsTaken } from "@/lib/placementSlotsServer";
import { placementSlotCap, OFFER_BOOST_DAYS } from "@/lib/platformPricing";
import { deactivateSearchBoost } from "@/lib/boostServer";

/**
 * Admin view and cancellation of every paid promotion surface:
 *
 *  - homepage / category placement slots — the placement_slots table (0020),
 *    occupancy judged against the caps in platformPricing.ts;
 *  - search boosts — still businesses.extra.searchBoost (a Stripe
 *    subscription, cancelled at period end like the self-serve path);
 *  - offer boosts — special_offers.boosted_at.
 *
 * MONEY, HONESTLY: cancelling here frees the slot (or stops the boost) and
 * nothing more. This route never creates a Stripe refund — any money owed back
 * is issued by hand in the Stripe dashboard, where the payment, its fees and
 * its dispute state are all visible. The UI copy says the same.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** How long an ended slot stays visible in the admin list. */
const RECENT_WINDOW_MS = 30 * DAY_MS;

export async function GET(request: Request) {
  try {
    await requireAppCheck(request);
    await requireAdmin(request);

    const admin = getSupabaseAdmin();
    const nowMs = Date.now();
    const recentCutoffIso = new Date(nowMs - RECENT_WINDOW_MS).toISOString();

    const [slotsRes, boostBizRes, offersRes] = await Promise.all([
      // Active rows plus recently-ended ones; refunded/marker rows are the
      // grant function's bookkeeping, not inventory, so they stay out.
      admin
        .from("placement_slots")
        .select("id, business_id, kind, category, starts_at, ends_at, status, amount_minor, currency, created_at")
        .eq("status", "active")
        .gte("ends_at", recentCutoffIso)
        .order("ends_at", { ascending: false })
        .limit(500),
      admin
        .from("businesses")
        .select("id, business_name, company_name, extra")
        .not("extra->searchBoost", "is", null)
        .limit(500),
      admin
        .from("special_offers")
        .select("id, title, business_id, boosted_at")
        .not("boosted_at", "is", null)
        .order("boosted_at", { ascending: false })
        .limit(200),
    ]);
    if (slotsRes.error) throw new Error(slotsRes.error.message);
    if (boostBizRes.error) throw new Error(boostBizRes.error.message);
    if (offersRes.error) throw new Error(offersRes.error.message);

    const slots = slotsRes.data ?? [];

    // Live offer boosts only: boosted_at is epoch ms, the boost runs 7 days.
    const offerBoostRows = (offersRes.data ?? []).filter(
      (row) => Number(row.boosted_at ?? 0) + OFFER_BOOST_DAYS * DAY_MS > nowMs
    );

    // One name lookup for slot holders and boosted-offer owners together.
    const nameIds = [
      ...new Set([...slots.map((row) => String(row.business_id)), ...offerBoostRows.map((row) => String(row.business_id))]),
    ];
    const { data: nameRows } = nameIds.length
      ? await admin.from("businesses").select("id, business_name, company_name").in("id", nameIds)
      : { data: [] };
    const names = new Map(
      (nameRows ?? []).map((row) => [String(row.id), String(row.business_name || row.company_name || "")])
    );

    const toSlotRow = (row: (typeof slots)[number]) => ({
      id: String(row.id),
      businessId: String(row.business_id),
      name: names.get(String(row.business_id)) || "",
      kind: String(row.kind),
      category: row.category ?? null,
      startsAt: row.starts_at ?? null,
      endsAt: row.ends_at ?? null,
      amountMinor: row.amount_minor ?? null,
      currency: row.currency ?? null,
      expired: Date.parse(String(row.ends_at ?? "")) <= nowMs,
    });

    const homepageSlots = slots.filter((row) => row.kind === "homepage").map(toSlotRow);
    const categorySlots = slots.filter((row) => row.kind === "category").map(toSlotRow);
    const categoriesSeen = [...new Set(categorySlots.map((row) => String(row.category || "")))].filter(Boolean);

    // Occupancy comes from the same function the checkout soft-check uses, so
    // the admin can never see a different count than the buyer.
    const [homepageTaken, ...categoryTaken] = await Promise.all([
      placementSlotsTaken("homepage"),
      ...categoriesSeen.map((category) => placementSlotsTaken("category", category)),
    ]);

    const searchBoosts = (boostBizRes.data ?? [])
      .map((row) => {
        const extra = (row.extra && typeof row.extra === "object" ? row.extra : {}) as Record<string, unknown>;
        const boost = (extra.searchBoost && typeof extra.searchBoost === "object" ? extra.searchBoost : {}) as Record<
          string,
          unknown
        >;
        return {
          businessId: String(row.id),
          name: String(row.business_name || row.company_name || ""),
          active: boost.active === true,
          interval: typeof boost.interval === "string" ? boost.interval : null,
          currentPeriodEnd: Number(boost.currentPeriodEnd ?? 0) || null,
          startedAt: Number(boost.startedAt ?? 0) || null,
          subscriptionId: typeof boost.subscriptionId === "string" ? boost.subscriptionId : null,
        };
      })
      .filter((row) => row.active && (row.currentPeriodEnd ?? 0) > nowMs);

    const offerBoosts = offerBoostRows.map((row) => ({
      offerId: String(row.id),
      title: String(row.title ?? ""),
      businessId: String(row.business_id),
      name: names.get(String(row.business_id)) || "",
      boostedAt: Number(row.boosted_at ?? 0) || null,
    }));

    return NextResponse.json({
      homepage: { capacity: placementSlotCap("homepage"), taken: homepageTaken, slots: homepageSlots },
      categories: categoriesSeen.map((category, index) => ({
        category,
        capacity: placementSlotCap("category"),
        taken: categoryTaken[index] ?? 0,
        slots: categorySlots.filter((row) => row.category === category),
      })),
      searchBoosts,
      offerBoosts,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not load placements.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function POST(request: Request) {
  try {
    await requireAppCheck(request);
    const adminUser = await requireAdmin(request);

    const body = (await request.json()) as Record<string, unknown>;
    if (body.action !== "cancel") {
      return NextResponse.json({ error: "Unsupported action." }, { status: 400 });
    }
    const target = typeof body.target === "string" ? body.target : "";
    const admin = getSupabaseAdmin();

    // Every branch frees the surface only. Refunds live in the Stripe
    // dashboard — this route never moves money.

    if (target === "placement") {
      const slotId = typeof body.slotId === "string" ? body.slotId : "";
      if (!slotId) return NextResponse.json({ error: "Missing slotId." }, { status: 400 });

      const { data: slot, error: readError } = await admin
        .from("placement_slots")
        .select("id, business_id, kind, category, starts_at, ends_at, status, extra")
        .eq("id", slotId)
        .maybeSingle();
      if (readError) throw new Error(readError.message);
      if (!slot) return NextResponse.json({ error: "Placement slot not found." }, { status: 404 });
      if (slot.status !== "active") {
        return NextResponse.json({ error: "This slot is not active." }, { status: 400 });
      }

      const extra = (slot.extra && typeof slot.extra === "object" ? slot.extra : {}) as Record<string, unknown>;
      const { error } = await admin
        .from("placement_slots")
        .update({ status: "refunded", extra: { ...extra, reason: "admin_cancel" } })
        .eq("id", slotId);
      if (error) throw new Error(error.message);

      await writeAdminAudit({
        adminUid: adminUser.uid,
        adminEmail: adminUser.email,
        action: "placement.cancel",
        targetPath: `placement_slots/${slotId}`,
        diff: { target, before: slot },
      });
      return NextResponse.json({ ok: true });
    }

    if (target === "searchBoost") {
      const businessId = typeof body.businessId === "string" ? body.businessId : "";
      if (!businessId) return NextResponse.json({ error: "Missing businessId." }, { status: 400 });

      const { data: business, error: readError } = await admin
        .from("businesses")
        .select("id, extra")
        .eq("id", businessId)
        .maybeSingle();
      if (readError) throw new Error(readError.message);
      const extra = (business?.extra && typeof business.extra === "object" ? business.extra : {}) as Record<string, unknown>;
      const boost = (extra.searchBoost && typeof extra.searchBoost === "object" ? extra.searchBoost : {}) as Record<
        string,
        unknown
      >;
      const subscriptionId = typeof boost.subscriptionId === "string" ? boost.subscriptionId : "";
      if (!subscriptionId) {
        return NextResponse.json({ error: "This business has no search boost subscription." }, { status: 404 });
      }

      // Stop the money first (cancel at period end, same as the self-serve
      // route), best-effort: a subscription already gone in Stripe must not
      // block freeing the boost here.
      try {
        await getStripe().subscriptions.update(subscriptionId, { cancel_at_period_end: true });
      } catch (stripeError) {
        console.warn("[admin placements] Stripe cancel_at_period_end failed:", subscriptionId, stripeError);
      }
      // Then flip it off now — the boostServer cancel path.
      await deactivateSearchBoost(subscriptionId);

      await writeAdminAudit({
        adminUid: adminUser.uid,
        adminEmail: adminUser.email,
        action: "placement.cancel",
        targetPath: `businesses/${businessId}/extra.searchBoost`,
        diff: { target, before: boost },
      });
      return NextResponse.json({ ok: true });
    }

    if (target === "offerBoost") {
      const offerId = typeof body.offerId === "string" ? body.offerId : "";
      if (!offerId) return NextResponse.json({ error: "Missing offerId." }, { status: 400 });

      const { data: offer, error: readError } = await admin
        .from("special_offers")
        .select("id, business_id, title, boosted_at")
        .eq("id", offerId)
        .maybeSingle();
      if (readError) throw new Error(readError.message);
      if (!offer) return NextResponse.json({ error: "Offer not found." }, { status: 404 });

      const { error } = await admin.from("special_offers").update({ boosted_at: null }).eq("id", offerId);
      if (error) throw new Error(error.message);

      await writeAdminAudit({
        adminUid: adminUser.uid,
        adminEmail: adminUser.email,
        action: "placement.cancel",
        targetPath: `special_offers/${offerId}`,
        diff: { target, before: offer },
      });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unknown cancel target." }, { status: 400 });
  } catch (error: unknown) {
    console.error("admin placements cancel error:", error);
    const message = error instanceof Error ? error.message : "Could not cancel the placement.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
