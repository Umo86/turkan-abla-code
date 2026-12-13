import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { requireAppCheck, serverErrorStatus } from "@/lib/serverAuth";
import { requireAdmin, writeAdminAudit } from "@/lib/adminApi";
import { profileToRow, rowToProfile } from "@/lib/profileMapping";
import { marketForCountry } from "@/lib/markets";
import { licenceDetailsComplete, readLicence, regulatedCategoriesIn } from "@/lib/regulatedCategories";
import { offeredCategories } from "@/lib/setupChecklist";

const ROLES = new Set(["customer", "business", "staff"]);
// The old free/solo/business/multi plan enum is dead: profiles.plan is read by
// nothing, and real tiers live in vendor_subscriptions via /api/admin/plan.
const LISTING_STATES = new Set(["draft", "published", "suspended"]);
const TRUST_STATES = new Set(["contact_pending", "evidence_pending", "verified", "rejected", "suspended"]);

function toSafeUser(row: Record<string, unknown>) {
  const data = rowToProfile(row);
  const id = String(data.id ?? "");
  return {
    uid: id,
    id,
    email: data.email ?? "",
    displayName: data.displayName ?? "",
    businessName: data.businessName ?? "",
    role: data.role ?? null,
    plan: data.plan ?? null,
    listingStatus: data.listingStatus ?? null,
    trustState: data.trustState ?? null,
    isBanned: Boolean(data.isBanned),
    isAdmin: Boolean(data.isAdmin),
    createdAt: data.createdAt ?? null,
    onboardingCompleted: Boolean(data.onboardingCompleted),
  };
}

export async function GET(request: Request) {
  try {
    await requireAppCheck(request);
    await requireAdmin(request);

    const url = new URL(request.url);
    const role = url.searchParams.get("role") || "";
    const search = (url.searchParams.get("search") || "").trim().toLowerCase();
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit")) || 50));

    const admin = getSupabaseAdmin();
    let query = admin.from("profiles").select("*").limit(limit);
    if (search) {
      query = query.ilike("email", `${search}%`).order("email", { ascending: true });
    }
    if (ROLES.has(role)) {
      query = query.eq("role", role);
    }
    const { data, error } = await query;
    if (error) throw new Error(error.message);

    const users = (data ?? []).map((row) => toSafeUser(row as Record<string, unknown>));

    // The LIVE listing/trust state, market and country live on public.businesses
    // (verification, suspension, onboarding and the TR membership webhook all
    // write there). profiles.extra only holds whatever sign-up stamped, so
    // without this the list kept showing stale states after Verify/Suspend.
    const businessIds = users.filter((user) => user.role === "business").map((user) => user.uid);
    if (businessIds.length > 0) {
      const { data: bizRows, error: bizError } = await admin
        .from("businesses")
        .select("id, business_name, company_name, listing_status, trust_state, matching_profile, extra")
        .in("id", businessIds);
      if (bizError) throw new Error(bizError.message);
      const byId = new Map((bizRows ?? []).map((row) => [String(row.id), row]));
      for (const user of users as Record<string, unknown>[]) {
        const biz = byId.get(String(user.uid));
        if (!biz) continue;
        const matching = (biz.matching_profile && typeof biz.matching_profile === "object" ? biz.matching_profile : {}) as Record<string, unknown>;
        // The trading name lives on the business row; the profile copy is
        // usually empty, which left the Businesses tab showing "-".
        const liveName = typeof biz.business_name === "string" && biz.business_name.trim()
          ? biz.business_name.trim()
          : typeof biz.company_name === "string" ? biz.company_name.trim() : "";
        if (liveName) user.businessName = liveName;
        user.listingStatus = biz.listing_status ?? user.listingStatus;
        user.trustState = biz.trust_state ?? user.trustState;
        user.country = typeof matching.country === "string" ? matching.country : "GB";
        user.market = marketForCountry(matching.country);
        // Higher-risk treatments (sign-up v2): which are offered, whether the
        // owner has given licence details, and whether an admin reviewed them.
        // The details themselves are not sent to the list.
        const bizExtra = (biz.extra && typeof biz.extra === "object" ? biz.extra : {}) as Record<string, unknown>;
        const regulated = regulatedCategoriesIn(offeredCategories({ extra: bizExtra, matching, services: [] }));
        const licence = readLicence(bizExtra.licence);
        user.regulatedCategories = regulated;
        user.licenceSubmitted = regulated.length > 0 && licenceDetailsComplete(bizExtra.licence, regulated);
        user.licenceReviewedAt = licence.reviewedAt;
      }
    }
    return NextResponse.json({ users });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not load users.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function PATCH(request: Request) {
  try {
    await requireAppCheck(request);
    const admin = await requireAdmin(request);

    const body = (await request.json()) as Record<string, unknown>;
    const uid = typeof body.uid === "string" ? body.uid : "";
    const updates = (body.updates && typeof body.updates === "object" ? body.updates : {}) as Record<string, unknown>;
    if (!uid) return NextResponse.json({ error: "Missing uid." }, { status: 400 });

    const patch: Record<string, unknown> = {};
    if (typeof updates.role === "string" && ROLES.has(updates.role)) patch.role = updates.role;
    if (typeof updates.listingStatus === "string" && LISTING_STATES.has(updates.listingStatus)) patch.listingStatus = updates.listingStatus;
    if (typeof updates.trustState === "string" && TRUST_STATES.has(updates.trustState)) patch.trustState = updates.trustState;
    if (typeof updates.adminNotes === "string") patch.adminNotes = updates.adminNotes.slice(0, 2000);
    if (typeof updates.isBanned === "boolean") patch.isBanned = updates.isBanned;
    if (uid === admin.uid && (patch.isBanned === true)) {
      return NextResponse.json({ error: "You cannot ban your own account." }, { status: 400 });
    }

    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: "No valid fields to update." }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    const { data: existing } = await supabase.from("profiles").select("extra, is_admin").eq("id", uid).maybeSingle();
    if (!existing) return NextResponse.json({ error: "User not found." }, { status: 404 });
    // A ban locks every API out, the admin panel included: an admin account
    // must lose admin access (is_admin, set in SQL) before it can be banned.
    if (patch.isBanned === true && existing.is_admin === true) {
      return NextResponse.json({ error: "This account is an admin. Remove its admin access before banning it." }, { status: 400 });
    }
    const baseExtra = (existing.extra && typeof existing.extra === "object" ? existing.extra : {}) as Record<string, unknown>;

    const { error } = await supabase.from("profiles").update(profileToRow(patch, baseExtra)).eq("id", uid);
    if (error) throw new Error(error.message);

    // Mirror listing/trust changes onto public.businesses, which is what the
    // customer-facing listing and recommendation queries actually read.
    //
    // `listingStatus` and `trustState` are not mapped columns on profiles, so
    // profileToRow buries them in `extra` where nothing reads them - meaning
    // this admin control silently did nothing. That matters now that onboarding
    // auto-publishes: without this, publishing is a one-way door with no way to
    // take a listing down.
    // A ban takes the listing down with it (unbanning does not republish: that
    // is a deliberate Verify). The edit form always sends the current listing
    // and trust values alongside, so a ban overrides them.
    if (patch.isBanned === true) {
      patch.listingStatus = "suspended";
      patch.trustState = "suspended";
    }
    if (patch.listingStatus || patch.trustState) {
      const businessPatch: Record<string, unknown> = {};
      if (patch.listingStatus) businessPatch.listing_status = patch.listingStatus;
      if (patch.trustState) businessPatch.trust_state = patch.trustState;
      const { error: bizError } = await supabase.from("businesses").update(businessPatch).eq("id", uid);
      // A customer or staff account simply has no businesses row; that is not
      // an error worth failing the whole request over.
      if (bizError) console.warn("admin users: businesses mirror failed:", bizError.message);
    }

    await writeAdminAudit({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: "users.patch",
      targetPath: `profiles/${uid}`,
      diff: patch,
    });
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not update user.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

export async function DELETE(request: Request) {
  try {
    await requireAppCheck(request);
    const admin = await requireAdmin(request);

    const body = (await request.json()) as Record<string, unknown>;
    const uid = typeof body.uid === "string" ? body.uid : "";
    if (!uid || body.confirm !== true) {
      return NextResponse.json({ error: "Missing uid or confirmation." }, { status: 400 });
    }
    if (uid === admin.uid) {
      return NextResponse.json({ error: "You cannot delete your own account." }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    const { data: existing } = await supabase.from("profiles").select("is_admin").eq("id", uid).maybeSingle();
    if (existing?.is_admin === true) {
      return NextResponse.json({ error: "Cannot delete another administrator account." }, { status: 400 });
    }

    // Deleting the auth user cascades to public.profiles (and dependent rows) via
    // the `on delete cascade` foreign keys in the schema.
    const { error } = await supabase.auth.admin.deleteUser(uid);
    if (error && !/not found/i.test(error.message)) {
      throw new Error(error.message);
    }

    await writeAdminAudit({
      adminUid: admin.uid,
      adminEmail: admin.email,
      action: "users.delete",
      targetPath: `profiles/${uid}`,
    });
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Could not delete user.";
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
