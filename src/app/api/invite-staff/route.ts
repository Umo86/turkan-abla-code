import { NextResponse } from 'next/server';
import React from 'react';
import { StaffInviteEmail } from '@/emails/StaffInviteEmail';
import { getEmailFrom, getResend } from '@/lib/resendServer';
import { randomUUID } from 'node:crypto';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { enforceDurableRateLimit, requireAppCheck, requireServerRole, serverErrorStatus } from '@/lib/serverAuth';
import { sanitizeText, isValidEmail } from '@/lib/validation';
import { publicErrorMessage } from '@/lib/publicError';
import { isLocalContactVerificationBypassEnabled } from '@/lib/localEnvironment';
import { releaseLegacySeatBilling, resolveBusinessPlan } from '@/lib/subscriptionsServer';
import { effectiveLimits } from '@/lib/pricingModel';
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { emailMessages } from "@/lib/i18n/messages/emails";
import { hoursProblems } from "@/lib/hoursValidation";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

// Optional profile prefill the owner can attach to the invite. Everything is
// validated/capped here and copied onto the staff user doc when the invite is
// accepted (see /api/account/accept-staff-invite). All of it is optional -
// the staff member can fill in their own profile after joining instead.
function sanitizePrefill(raw: unknown): Record<string, unknown> {
  const body = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const prefill: Record<string, unknown> = {};
  // Base64 data-URL photo, capped at ~400KB of encoded text.
  if (typeof body.avatar === 'string' && body.avatar.startsWith('data:image/') && body.avatar.length <= 400_000) {
    prefill.avatar = body.avatar;
  }
  const bio = sanitizeText(typeof body.bio === 'string' ? body.bio : '', 1000);
  if (bio) prefill.bio = bio;
  if (Array.isArray(body.services)) {
    const services = body.services.slice(0, 50).map((item) => {
      const service = item && typeof item === 'object' ? item as Record<string, unknown> : {};
      return {
        id: sanitizeText(String(service.id ?? ''), 80),
        name: sanitizeText(String(service.name ?? ''), 100),
        price: Math.max(0, Number(service.price) || 0),
        duration: Math.min(720, Math.max(5, Number(service.duration) || 60)),
      };
    }).filter((service) => service.name);
    if (services.length > 0) prefill.services = services;
  }
  if (Array.isArray(body.hours)) {
    const hours = body.hours.slice(0, 7).map((item) => {
      const day = item && typeof item === 'object' ? item as Record<string, unknown> : {};
      return {
        day: DAYS.includes(String(day.day)) ? String(day.day) : '',
        open: TIME.test(String(day.open)) ? String(day.open) : '09:00',
        close: TIME.test(String(day.close)) ? String(day.close) : '17:00',
        isWorking: day.isWorking === true,
      };
    }).filter((day) => day.day);
    if (hours.length > 0) prefill.hours = hours;
  }
  // "Same as business hours" is the default and follows later changes to the
  // business's hours (QA H1); the grid is only the person's own when the owner
  // switched that off.
  prefill.hoursMode = body.hoursMode === 'custom' ? 'custom' : 'business';
  return prefill;
}

export async function POST(request: Request) {
  const locale = localeFromRequest(request);
  const t = makeT(apiMessages, locale);
  // The invitee has no account yet, so there is no stored preference to read -
  // the inviting owner's language is the best signal available.
  const tEmail = makeT(emailMessages, locale);
  try {
    await requireAppCheck(request);
    const user = await requireServerRole(request, ['business']);
    await enforceDurableRateLimit(`invite-staff:${user.uid}`, 20, 60 * 60 * 1000);
    const body = await request.json() as Record<string, unknown>;
    const admin = getSupabaseAdmin();
    const origin = new URL(request.url).origin;

    // The business name lives on public.businesses - user.profile.businessName
    // is always undefined (see profileMapping), which made every invite email
    // read "join <owner's personal name>".
    const { data: businessRow } = await admin.from('businesses').select('business_name').eq('id', user.uid).maybeSingle();
    const businessName = sanitizeText(
      String(businessRow?.business_name || '') || (user.profile.displayName as string) || tEmail("value.aBusiness"),
      120
    );

    // ------------------------------------------------------------------
    // Resend: same invite id (the link already sent still works), fresh
    // 7-day expiry, one more email. No new seat row - the unique index on
    // business_seats(invite_id) means the original reservation stands.
    // ------------------------------------------------------------------
    const resendInviteId = typeof body.resendInviteId === 'string' ? body.resendInviteId.trim() : '';
    if (resendInviteId) {
      const { data: invite, error: inviteReadError } = await admin
        .from('staff_invites')
        .select('id, email, status, extra')
        .eq('id', resendInviteId)
        .eq('business_id', user.uid)
        .maybeSingle();
      if (inviteReadError) throw new Error(inviteReadError.message);
      if (!invite) return NextResponse.json({ error: t("invite.notFound") }, { status: 404 });
      if (invite.status !== 'pending') {
        return NextResponse.json({ error: t("invite.onlyPendingResend") }, { status: 400 });
      }

      const { error: refreshError } = await admin
        .from('staff_invites')
        .update({ expires_at: Date.now() + 7 * 24 * 60 * 60 * 1000 })
        .eq('id', resendInviteId);
      if (refreshError) throw new Error(refreshError.message);

      const inviteLink = `${origin}/business/login?inviteId=${encodeURIComponent(resendInviteId)}`;
      if (isLocalContactVerificationBypassEnabled()) {
        return NextResponse.json({ success: true, inviteId: resendInviteId, inviteLink, emailSuppressed: true });
      }
      try {
        const result = await getResend().emails.send({
          from: `Turkan Abla <${getEmailFrom()}>`,
          to: [String(invite.email)],
          subject: tEmail("subject.staffInviteReminder", { business: businessName }),
          react: React.createElement(StaffInviteEmail, { locale, businessName, inviteLink }),
        });
        if (result.error) {
          console.error('Staff invite resend failed:', result.error);
          await recordInviteEmail(admin, resendInviteId, "failed");
          return NextResponse.json({ success: true, inviteId: resendInviteId, inviteLink, emailFailed: true });
        }
        await recordInviteEmail(admin, resendInviteId, "sent");
        return NextResponse.json({ success: true, inviteId: resendInviteId, inviteLink, emailId: result.data?.id ?? null });
      } catch (emailError) {
        console.error('Staff invite resend failed:', emailError);
        await recordInviteEmail(admin, resendInviteId, "failed");
        return NextResponse.json({ success: true, inviteId: resendInviteId, inviteLink, emailFailed: true });
      }
    }

    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const name = sanitizeText(typeof body.name === 'string' ? body.name : '', 80);
    const roleTitle = sanitizeText(typeof body.roleTitle === 'string' ? body.roleTitle : '', 80);

    if (!isValidEmail(email) || !name || !roleTitle) {
      return NextResponse.json(
        { error: t("invite.detailsRequired") },
        { status: 400 }
      );
    }

    // Seats are INCLUDED in the plan now rather than charged per head, so the
    // plan sets a hard cap instead of a price. Checked before the invite row is
    // written - an invite that can never be accepted is worse than a refusal,
    // because it sits in the team list looking pending for ever.
    //
    // Pending invites count: five people invited but not yet signed up is
    // still five seats spoken for, and the alternative lets a business invite
    // twenty and have the cap bite only when they accept.
    const plan = await resolveBusinessPlan(user.uid);
    // The plan's team limit - the same in every country.
    const limit = effectiveLimits(plan).staff;
    if (limit !== null) {
      const { data: seatCount, error: seatCountError } = await admin.rpc("billable_seat_count", {
        p_business: user.uid,
      });
      if (seatCountError) throw new Error(seatCountError.message);
      // +1 for the owner, who holds a seat without a business_seats row.
      const used = Number(seatCount ?? 0) + 1;
      if (used >= limit) {
        return NextResponse.json(
          {
            error: t("invite.seatLimitReached", { limit, used }),
            planLimitReached: true,
          },
          { status: 409 }
        );
      }
    }

    // Own hours must make sense: closing after opening (QA H2).
    const prefill = sanitizePrefill(body.prefill);
    if (prefill.hoursMode === 'custom' && hoursProblems(prefill.hours, 'isWorking').length > 0) {
      return NextResponse.json({ error: t('hours.invalid'), code: 'hours_invalid' }, { status: 400 });
    }

    const now = Date.now();
    const inviteId = randomUUID();
    const inviteLink = `${origin}/business/login?inviteId=${encodeURIComponent(inviteId)}`;

    // public.staff_invites, which is what /api/account/accept-staff-invite reads.
    // `name`, `businessName` and `prefill` have no dedicated columns, so they go
    // in `extra` - the shape that route already expects.
    const { error: inviteError } = await admin.from('staff_invites').insert({
      id: inviteId,
      business_id: user.uid,
      email,
      role: roleTitle,
      token: randomUUID(),
      status: 'pending',
      invited_by: user.uid,
      expires_at: now + 7 * 24 * 60 * 60 * 1000,
      extra: { name, roleTitle, businessName, prefill },
    });
    if (inviteError) throw new Error(inviteError.message);

    // Reserve the seat. Pending seats count against the plan's staff limit,
    // otherwise a vendor could queue unlimited invitations and blow past it the
    // moment they were all accepted.
    //
    // L2: counted and taken under one per-business lock (reserve_staff_seat,
    // migration 0066), so parallel invites cannot all pass the check above.
    const { data: seatTaken, error: seatRpcError } = await admin.rpc('reserve_staff_seat', {
      p_business: user.uid,
      p_invite: inviteId,
      p_limit: limit,
    });
    if (seatRpcError && seatRpcError.code !== 'PGRST202') throw new Error(seatRpcError.message);
    if (seatRpcError) {
      // Before 0066: the old unlocked insert.
      const { error: seatError } = await admin
        .from('business_seats')
        .insert({ business_id: user.uid, invite_id: inviteId, status: 'pending' });
      if (seatError) throw new Error(seatError.message);
    } else if (seatTaken !== true) {
      await admin.from('staff_invites').delete().eq('id', inviteId);
      const { data: seatCount } = await admin.rpc('billable_seat_count', { p_business: user.uid });
      return NextResponse.json(
        { error: t("invite.seatLimitReached", { limit: limit ?? 0, used: Number(seatCount ?? 0) + 1 }), planLimitReached: true },
        { status: 409 }
      );
    }

    // Seats are free now, so there is no quantity to sync and no checkout to
    // send anyone to. This is instead the moment to tear down any surviving
    // £8/month seat item: a business adding a team member is exactly the
    // business most likely to still be paying for one.
    try {
      await releaseLegacySeatBilling(user.uid);
    } catch (releaseError) {
      // Never fail the invite on a billing hiccup - the invite is what the
      // owner asked for, and the next call reconciles Stripe.
      console.error('Legacy seat billing release failed:', releaseError);
    }

    if (isLocalContactVerificationBypassEnabled()) {
      return NextResponse.json({ success: true, inviteId, inviteLink, emailSuppressed: true });
    }

    // The invite itself is already created above, so an email problem must
    // never fail the request - the owner always gets a link to share directly.
    try {
      const result = await getResend().emails.send({
        from: `Turkan Abla <${getEmailFrom()}>`,
        to: [email],
        subject: tEmail("subject.staffInvite", { business: businessName }),
        react: React.createElement(StaffInviteEmail, { locale, businessName, inviteLink }),
      });
      if (result.error) {
        console.error('Staff invite email failed:', result.error);
        await recordInviteEmail(admin, inviteId, "failed");
        return NextResponse.json({ success: true, inviteId, inviteLink, emailFailed: true });
      }
      await recordInviteEmail(admin, inviteId, "sent");
      return NextResponse.json({ success: true, inviteId, inviteLink, emailId: result.data?.id ?? null });
    } catch (emailError) {
      console.error('Staff invite email failed:', emailError);
      await recordInviteEmail(admin, inviteId, "failed");
      return NextResponse.json({ success: true, inviteId, inviteLink, emailFailed: true });
    }
  } catch (error: unknown) {
    console.error('Staff invite error:', error);
    return NextResponse.json(
      { error: publicErrorMessage(error, t("invite.sendFailed"), locale) },
      { status: serverErrorStatus(error) }
    );
  }
}

/**
 * Remember whether the invitation email actually went out, so the team list
 * can say "Invitation sent" only when it was - and "Email not sent, share the
 * link" when it was not. Best-effort: never fails the invite.
 */
async function recordInviteEmail(admin: ReturnType<typeof getSupabaseAdmin>, inviteId: string, status: "sent" | "failed") {
  try {
    const { data } = await admin.from("staff_invites").select("extra").eq("id", inviteId).maybeSingle();
    const extra = (data?.extra && typeof data.extra === "object" ? data.extra : {}) as Record<string, unknown>;
    await admin
      .from("staff_invites")
      .update({ extra: { ...extra, emailStatus: status, emailAt: new Date().toISOString() } })
      .eq("id", inviteId);
  } catch (error) {
    console.error("Recording the invite email status failed:", error);
  }
}
