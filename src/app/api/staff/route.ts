import { NextResponse } from "next/server";
import { isAllowedAvatar, isNoAvatar, normaliseAvatar } from "@/lib/avatars";
import { hoursProblems } from "@/lib/hoursValidation";
import { staffHoursMode } from "@/lib/bookableTeam";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from "@/lib/serverAuth";
import { profileToRow, rowToProfile } from "@/lib/profileMapping";
import { sanitizeText } from "@/lib/validation";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { blankRequiredFields } from "@/lib/businessFields";

/**
 * The business's team, read from `business_seats`.
 *
 * Driving the list off the seat table rather than off profiles is deliberate:
 * seats are what Stripe bills, so the team list the owner sees is exactly the
 * quantity on their invoice. A pending seat (invited, not yet accepted) is
 * billable and therefore shown.
 *
 * This replaces a client-side Firestore query for `users where businessId`,
 * which could never see staff created by the Supabase invite flow - so every
 * seat the owner paid for was invisible in the dashboard.
 */

type SeatRow = {
  id: string;
  status: string;
  staff_profile_id: string | null;
  invite_id: string | null;
  created_at: string | null;
  activated_at: string | null;
};

function staffFromProfile(row: Record<string, unknown>, seat?: SeatRow, lastSignInAt?: string | null) {
  const profile = rowToProfile(row);
  const first = String(profile.firstName ?? "");
  const last = String(profile.lastName ?? "");
  return {
    id: String(profile.id ?? ""),
    name: String(profile.displayName || `${first} ${last}`.trim() || "Staff"),
    email: String(profile.email ?? ""),
    role: String(profile.roleTitle ?? "Staff"),
    status: "Active",
    avatar: String(profile.avatar ?? ""),
    bio: String(profile.bio ?? ""),
    hideFromProfile: profile.hideFromProfile === true,
    services: Array.isArray(profile.services) ? profile.services : [],
    hours: Array.isArray(profile.hours) ? profile.hours : [],
    hoursMode: staffHoursMode(profile as Record<string, unknown>),
    invitedAt: seat?.created_at ?? null,
    joinedAt: seat?.activated_at ?? null,
    lastSignInAt: lastSignInAt ?? null,
  };
}

export async function GET(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    const admin = getSupabaseAdmin();

    const { data: seatRows, error: seatError } = await admin
      .from("business_seats")
      .select("id, status, staff_profile_id, invite_id, created_at, activated_at")
      .eq("business_id", user.uid)
      .neq("status", "released");
    if (seatError) throw new Error(seatError.message);

    const seats = (seatRows ?? []) as SeatRow[];
    const profileIds = seats.map((seat) => seat.staff_profile_id).filter((id): id is string => !!id);
    const inviteIds = seats
      .filter((seat) => !seat.staff_profile_id && seat.invite_id)
      .map((seat) => seat.invite_id as string);

    const [profilesResult, invitesResult] = await Promise.all([
      profileIds.length > 0
        ? admin.from("profiles").select("*").in("id", profileIds)
        : Promise.resolve({ data: [], error: null }),
      inviteIds.length > 0
        ? admin.from("staff_invites").select("id, email, role, status, extra, created_at").in("id", inviteIds).eq("status", "pending")
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (profilesResult.error) throw new Error(profilesResult.error.message);
    if (invitesResult.error) throw new Error(invitesResult.error.message);

    // "Has this person actually logged in?" comes from auth.users, which only
    // the service role can read. Teams are small (seats are billed), so a
    // per-member lookup is fine; a failed lookup just shows no last-login.
    const lastSignIns = new Map<string, string | null>();
    for (const id of profileIds) {
      try {
        const { data } = await admin.auth.admin.getUserById(id);
        lastSignIns.set(id, data.user?.last_sign_in_at ?? null);
      } catch {
        lastSignIns.set(id, null);
      }
    }

    const seatByProfile = new Map(seats.filter((seat) => seat.staff_profile_id).map((seat) => [seat.staff_profile_id as string, seat]));
    const staff = [
      ...((profilesResult.data ?? []) as Record<string, unknown>[]).map((row) => {
        const id = String(row.id ?? "");
        return staffFromProfile(row, seatByProfile.get(id), lastSignIns.get(id));
      }),
      // A pending seat is shown against the INVITE id, which is also what
      // /api/staff/remove accepts to revoke it and drop the Stripe quantity.
      ...((invitesResult.data ?? []) as Record<string, unknown>[]).map((invite) => {
        const extra = (invite.extra && typeof invite.extra === "object" ? invite.extra : {}) as Record<string, unknown>;
        return {
          id: String(invite.id ?? ""),
          name: String(extra.name ?? invite.email ?? "Invited team member"),
          email: String(invite.email ?? ""),
          role: String(invite.role ?? extra.roleTitle ?? "Staff"),
          status: "Pending Invite",
          avatar: "",
          bio: "",
          hideFromProfile: false,
          services: [],
          hours: [],
          invitedAt: (invite.created_at as string) ?? null,
          // "sent" | "failed" | null (older invites, before this was recorded).
          inviteEmailStatus: extra.emailStatus === "sent" || extra.emailStatus === "failed" ? extra.emailStatus : null,
          joinedAt: null,
          lastSignInAt: null,
        };
      }),
    ];

    return NextResponse.json({ staff, seatsUsed: seats.length });
  } catch (error: unknown) {
    console.error("staff list error:", error);
    const message = publicErrorMessage(error, t("staff.loadFailed"), locale);
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}

/**
 * Updates a team member's profile on their behalf.
 *
 * Replaces a client-side Firestore `updateDoc(users/{id})`, which wrote to a
 * collection nothing reads any more - so every edit an owner made to a staff
 * profile was silently discarded.
 *
 * Only fields the owner legitimately manages are writable, and only for someone
 * holding a live seat at THIS business, so an owner cannot edit an arbitrary
 * account by id.
 */
export async function PATCH(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ["business"]);
    await enforceDurableRateLimit(`staff-update:${user.uid}`, 120, 60 * 60 * 1000);

    const body = (await request.json()) as Record<string, unknown>;
    const staffId = typeof body.staffId === "string" ? body.staffId.trim() : "";
    if (!staffId) return NextResponse.json({ error: t("staff.missingStaffId") }, { status: 400 });

    const admin = getSupabaseAdmin();

    const { data: seat, error: seatError } = await admin
      .from("business_seats")
      .select("id")
      .eq("business_id", user.uid)
      .eq("staff_profile_id", staffId)
      .neq("status", "released")
      .maybeSingle();
    if (seatError) throw new Error(seatError.message);
    if (!seat) return NextResponse.json({ error: t("timeOff.notOnTeam") }, { status: 403 });

    const { data: existing, error: readError } = await admin
      .from("profiles")
      .select("extra")
      .eq("id", staffId)
      .maybeSingle();
    if (readError) throw new Error(readError.message);

    // r28: a team member's name cannot be saved empty (it was, with a 200).
    const missing = blankRequiredFields(body, ["name"]);
    if (Object.keys(missing).length > 0) return NextResponse.json({ error: t("common.requiredFields"), code: "invalid_fields", fields: missing }, { status: 400 });

    const patch: Record<string, unknown> = {};
    if (typeof body.name === "string") patch.displayName = sanitizeText(body.name, 80);
    if (typeof body.role === "string") patch.roleTitle = sanitizeText(body.role, 80);
    if (typeof body.bio === "string") patch.bio = sanitizeText(body.bio, 1000);
    if (typeof body.hideFromProfile === "boolean") patch.hideFromProfile = body.hideFromProfile;
    // Base64 data-URL headshot, capped the same way the invite prefill is.
    // r39: an illustrated preset (/avatars/<slot>.svg), nothing, or a photo
    // the browser resized (src/lib/avatars.ts). "" = no picture.
    if (typeof body.avatar === "string" && isAllowedAvatar(body.avatar)) {
      patch.avatar = isNoAvatar(body.avatar) ? "" : normaliseAvatar(body.avatar);
    }
    if (Array.isArray(body.services)) {
      patch.services = body.services.slice(0, 50).map((item) => {
        const service = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
        return {
          id: sanitizeText(String(service.id ?? ""), 80),
          name: sanitizeText(String(service.name ?? ""), 100),
          price: Math.max(0, Number(service.price) || 0),
          duration: Math.min(720, Math.max(5, Number(service.duration) || 60)),
        };
      });
    }
    if (Array.isArray(body.hours)) {
      // Closing after opening on every working day (QA H2).
      if (hoursProblems(body.hours, "isWorking").length > 0) {
        return NextResponse.json({ error: t("hours.invalid"), code: "hours_invalid" }, { status: 400 });
      }
      patch.hours = body.hours.slice(0, 7);
    }
    // "Same as business hours" (follows the business) or their own (QA H1).
    if (body.hoursMode === "business" || body.hoursMode === "custom") patch.hoursMode = body.hoursMode;

    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: t("common.nothingToUpdate") }, { status: 400 });
    }

    const baseExtra = (existing?.extra && typeof existing.extra === "object" ? existing.extra : {}) as Record<string, unknown>;
    const { error: writeError } = await admin
      .from("profiles")
      .update(profileToRow(patch, baseExtra))
      .eq("id", staffId);
    if (writeError) throw new Error(writeError.message);

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    console.error("staff update error:", error);
    const message = publicErrorMessage(error, t("staff.saveFailed"), locale);
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
