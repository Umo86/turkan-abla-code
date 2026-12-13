import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { clientIp, enforceDurableRateLimit, requireAppCheck, requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { sanitizeText } from "@/lib/validation";
import { profileToRow, rowToProfile } from "@/lib/profileMapping";
import { syncMatchingProfileServices } from "@/lib/servicesServer";
import { businessCurrency } from "@/lib/entitlements";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { verifyMessages } from "@/lib/i18n/messages/verify";
import { isLocalContactVerificationBypassEnabled } from "@/lib/localEnvironment";
import { SESSION_ENDED_CODE, SESSION_REFRESH_CODE, firstProfileBindingApplies } from "@/lib/verifyLater";
import { SessionEndedError, SessionRefreshError, bindFirstProfile } from "@/lib/verifyLaterServer";

export async function POST(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    const user = await requireServerUser(request);
    // Per account AND connection (see bootstrap): whoever registered the
    // address must not be able to use up the invitee's attempts.
    await enforceDurableRateLimit(`accept-staff:${user.uid}:${clientIp(request)}`, 10, 60 * 60 * 1000);
    const body = await request.json() as Record<string, unknown>;
    const inviteId = typeof body.inviteId === "string" ? body.inviteId : "";
    if (!/^[A-Za-z0-9_-]{10,80}$/.test(inviteId) || body.acceptedTerms !== true) {
      return NextResponse.json({ error: t("invite.invalid") }, { status: 400 });
    }

    const email = (user.email || "").toLowerCase();
    // The invite is addressed to an EMAIL, so the caller must have proven they
    // own it. Without this, registering an unverified account with the invited
    // address was enough to take over the staff seat.
    if (!user.email_confirmed_at) {
      return NextResponse.json({ error: t("invite.otherEmail") }, { status: 403 });
    }
    const admin = getSupabaseAdmin();

    const { data: inviteRow } = await admin.from("staff_invites").select("*").eq("id", inviteId).maybeSingle();
    if (!inviteRow) return NextResponse.json({ error: t("invite.notFound") }, { status: 404 });
    const inviteExtra = (inviteRow.extra && typeof inviteRow.extra === "object" ? inviteRow.extra : {}) as Record<string, unknown>;
    if (inviteRow.status !== "pending" || typeof inviteRow.expires_at !== "number" || inviteRow.expires_at <= Date.now()) {
      return NextResponse.json({ error: t("invite.expiredOrUsed") }, { status: 400 });
    }
    if (String(inviteRow.email ?? "").toLowerCase() !== email) {
      return NextResponse.json({ error: t("invite.otherEmail") }, { status: 400 });
    }

    // Reject if this account already has a different role - except a fresh,
    // never-onboarded "customer" row. Every confirmed signup gets one (the
    // column defaults to 'customer' and claimed_signup_role clamps a requested
    // "staff" to it, migration 0022), so refusing those meant NO invite could
    // ever be accepted. A real customer has completed onboarding and is still
    // refused.
    const existingRole = user.profile.role;
    const freshSignup = existingRole === "customer" && user.profile.onboardingCompleted !== true;
    if (existingRole && existingRole !== "staff" && !freshSignup) {
      return NextResponse.json({ error: t("invite.accountTypeConflict") }, { status: 409 });
    }

    const businessId = String(inviteRow.business_id ?? "");

    // No payment gate here any more. Seats are included in the plan, so there
    // is nothing to buy and nothing to check: the plan's staff limit is enforced
    // at INVITE time (see /api/invite-staff), which is the only point where the
    // team can actually grow. Refusing here instead would have stranded someone
    // who was legitimately invited on a "your employer must pay" screen.
    const { data: bizProfileRow } = await admin.from("profiles").select("role").eq("id", businessId).maybeSingle();
    if (!bizProfileRow || rowToProfile(bizProfileRow as Record<string, unknown>).role !== "business") {
      return NextResponse.json({ error: t("invite.businessInvalid") }, { status: 400 });
    }

    // FIRST PROFILE of a staff invitee (no profile row, no verification row):
    // the same session binding as business and customer sign-up
    // (bootstrap/route.ts). Whoever created the auth user before she proved
    // the inbox - perhaps straight through Neon's API with a password of his
    // choosing - loses every session and the password before she joins the
    // team; tokens minted before now are refused. An existing account (a
    // profile row already there) is untouched.
    if (firstProfileBindingApplies({ emailVerified: true, hasProfile: typeof user.profile.id === "string", hasVerifyRow: user.verifyLater.hasRow, localBypass: isLocalContactVerificationBypassEnabled() })) {
      const tv = makeT(verifyMessages, localeFromRequest(request));
      const bound = await bindFirstProfile(admin, user);
      if (bound.outcome === "refresh") {
        return NextResponse.json({ error: tv("api.sessionRefresh"), code: SESSION_REFRESH_CODE, ...(bound.reason ? { reason: bound.reason } : {}), ...(typeof bound.retryAfterMs === "number" ? { retryAfterMs: bound.retryAfterMs } : {}) }, { status: 401 });
      }
      if (bound.outcome === "ended") {
        return NextResponse.json({ error: tv("api.sessionEnded"), code: SESSION_ENDED_CODE }, { status: 401 });
      }
    }

    const prefill = inviteExtra.prefill && typeof inviteExtra.prefill === "object" ? inviteExtra.prefill as Record<string, unknown> : {};
    const displayName = sanitizeText(typeof body.displayName === "string" ? body.displayName : String(inviteExtra.name ?? ""), 80);
    const now = Date.now();

    const patch: Record<string, unknown> = {
      id: user.uid,
      email,
      displayName,
      nickname: sanitizeText(typeof body.nickname === "string" ? body.nickname : "", 40),
      role: "staff",
      businessId,
      roleTitle: (inviteRow.role as string) || (inviteExtra.roleTitle as string) || "Staff",
      ...(typeof prefill.avatar === "string" ? { avatar: prefill.avatar } : {}),
      ...(typeof prefill.bio === "string" ? { bio: prefill.bio } : {}),
      ...(Array.isArray(prefill.services) ? { services: prefill.services } : {}),
      ...(Array.isArray(prefill.hours) ? { hours: prefill.hours } : {}),
      // Invites made before the setting existed carry none: "business" then.
      hoursMode: prefill.hoursMode === "custom" ? "custom" : "business",
      createdAt: now,
      onboardingCompleted: true,
      acceptedTerms: true,
      termsVersion: "2026-07-15",
      termsAcceptedAt: now,
    };

    // user.profile comes through rowToProfile, which SPREADS extra and drops
    // the key itself - `user.profile.extra` is always undefined. Merging must
    // re-select the raw column or acceptance wipes the existing extra.
    const { data: rawProfile } = await admin.from("profiles").select("extra").eq("id", user.uid).maybeSingle();
    const baseExtra = (rawProfile?.extra && typeof rawProfile.extra === "object" ? rawProfile.extra : {}) as Record<string, unknown>;
    const { error: profileErr } = await admin.from("profiles").upsert(profileToRow(patch, baseExtra), { onConflict: "id" });
    if (profileErr) throw new Error(profileErr.message);

    // Already on another business's team: moving here frees the old seat, or it
    // keeps counting against that business's plan limit for ever.
    const previousBusinessId = String(baseExtra.businessId ?? "");
    if (previousBusinessId && previousBusinessId !== businessId) {
      const { error: oldSeatErr } = await admin
        .from("business_seats")
        .update({ status: "released", released_at: new Date().toISOString() })
        .eq("business_id", previousBusinessId)
        .eq("staff_profile_id", user.uid)
        .neq("status", "released");
      if (oldSeatErr) console.error("Previous seat release failed:", oldSeatErr.message);
    }

    // Make the prefilled services actually bookable: the profile copy above is
    // display-only, while bookings and the public page run on public.services.
    // Scoped to the new member alone - the same shape their own dashboard
    // sync (staffCatalogueSync) maintains from here on. Best-effort: a
    // catalogue hiccup must not lose the acceptance.
    //
    // The owner picks these from their EXISTING catalogue (StaffManager sends
    // each service's id). They used to be re-inserted as brand-new rows -
    // duplicating the owner's menu, filed under "Hair Styling" and priced in
    // GBP even for an EU or Turkish salon. Now an existing service is assigned
    // to the new member instead (a service open to everyone already covers
    // them); only an entry with no matching row is created, in the
    // business's own currency.
    if (Array.isArray(prefill.services) && prefill.services.length > 0) {
      try {
        const picked = (prefill.services as Record<string, unknown>[])
          .filter((service) => typeof service.name === "string" && service.name)
          .slice(0, 50);
        const pickedIds = picked.map((service) => String(service.id ?? "")).filter(Boolean);
        const { data: existingRows } = pickedIds.length
          ? await admin.from("services").select("id, staff_ids").eq("business_id", businessId).in("id", pickedIds)
          : { data: [] as Array<{ id: string; staff_ids: unknown }> };
        const existing = new Map((existingRows ?? []).map((row) => [String(row.id), Array.isArray(row.staff_ids) ? (row.staff_ids as string[]) : []]));
        let changed = false;
        for (const [serviceId, staffIds] of existing) {
          if (staffIds.length === 0 || staffIds.includes(user.uid)) continue;
          const { error: assignErr } = await admin
            .from("services")
            .update({ staff_ids: [...staffIds, user.uid] })
            .eq("id", serviceId)
            .eq("business_id", businessId);
          if (assignErr) console.error("Prefill service assignment failed:", assignErr.message);
          else changed = true;
        }
        const currency = await businessCurrency(businessId).catch(() => "GBP");
        const rows = picked
          // An entry carrying an id was picked from the owner's catalogue: if
          // that row is gone (deleted since the invite) or belongs to another
          // business, skip it - never resurrect or mirror it as a new service.
          // Only id-less (legacy) entries are created.
          .filter((service) => !String(service.id ?? ""))
          .map((service) => ({
            business_id: businessId,
            category: "Hair Styling",
            name: sanitizeText(String(service.name), 120),
            duration_minutes: Math.min(720, Math.max(5, Math.round(Number(service.duration) || 60))),
            price_minor: Math.min(100_000_000, Math.max(0, Math.round((Number(service.price) || 0) * 100))),
            currency,
            delivery_modes: ["physical"],
            lead_time_hours: 24,
            active: true,
            staff_ids: [user.uid],
          }));
        if (rows.length > 0) {
          const { error: servicesErr } = await admin.from("services").insert(rows);
          if (servicesErr) console.error("Prefill service catalogue insert failed:", servicesErr.message);
          else changed = true;
        }
        if (changed) await syncMatchingProfileServices(businessId).catch((caught) => console.error("matching profile sync failed:", caught));
      } catch (catalogueError) {
        console.error("Prefill service catalogue insert failed:", catalogueError);
      }
    }

    const { error: inviteErr } = await admin
      .from("staff_invites")
      .update({ status: "accepted", accepted_by: user.uid, extra: { ...inviteExtra, acceptedAt: now } })
      .eq("id", inviteId);
    if (inviteErr) throw new Error(inviteErr.message);

    // Bind the reserved seat to this staff member. The seat was already counted
    // against the plan at invite time, so the team size does not change here.
    const { error: seatErr } = await admin
      .from("business_seats")
      .update({ status: "active", staff_profile_id: user.uid, activated_at: new Date().toISOString() })
      .eq("invite_id", inviteId)
      .eq("status", "pending");
    if (seatErr) console.error("Seat activation failed:", seatErr.message);

    return NextResponse.json({ success: true, refreshToken: true });
  } catch (error: unknown) {
    const message = publicErrorMessage(error, t("invite.acceptFailed"), localeFromRequest(request));
    // Keep the refresh / signed-out codes so authedFetch can act on them.
    const code = error instanceof SessionRefreshError || error instanceof SessionEndedError ? error.code : undefined;
    const reason = error instanceof SessionRefreshError ? error.reason : undefined;
    const retryAfterMs = error instanceof SessionRefreshError ? error.retryAfterMs : undefined;
    return NextResponse.json({ error: message, ...(code ? { code } : {}), ...(reason ? { reason } : {}), ...(typeof retryAfterMs === "number" ? { retryAfterMs } : {}) }, { status: serverErrorStatus(error) });
  }
}
