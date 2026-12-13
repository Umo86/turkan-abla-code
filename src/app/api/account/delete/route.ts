import { NextResponse } from "next/server";
import { del, list } from "@vercel/blob";
import { jobPhotoFolder } from "@/lib/jobsServer";
import { publicErrorMessage } from "@/lib/publicError";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { getStripe } from "@/lib/stripeClient";
import { isBrevoConfigured } from "@/lib/brevo";
import { enforceDurableRateLimit, requireAppCheck, requireServerUser, serverErrorStatus } from "@/lib/serverAuth";
import { localeFromRequest } from "@/utils/locale";
import { makeT } from "@/lib/i18n/t";
import { apiMessages } from "@/lib/i18n/messages/api";
import { recomputeBusinessRating } from "@/lib/reviewsServer";
import { provedEmail } from "@/lib/provedEmail";
import { stopBusinessBillingForDeletion } from "@/lib/accountBillingStopServer";
import { deleteCustomerOwnKeyCustomers } from "@/lib/businessStripeKeysServer";
import { refundsOwedBeforeDeletion, settleBusinessForDeletion } from "@/lib/ownKeysDeletionServer";
import { bookingPaymentsInProgress, settleCustomerForDeletion } from "@/lib/accountDeletionServer";
import { owedCustomerCount, owedRefusalMessageKey, settleFailureMessage } from "@/lib/ownKeysDeletion";

/** J6: deletion attempts per account per hour. */
const ACCOUNT_DELETE_ATTEMPTS_PER_HOUR = 20;

/** Paid orders in these states are refunded by a business's deletion (ownKeysDeletionServer.ts). */
const REFUNDED_ON_DELETION_ORDER_STATUSES = ["pending", "processing", "ready"];

/** An email as an exact, case-insensitive ilike pattern (no wildcards). */
function exactIlike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/**
 * Self-service account deletion - the UK GDPR erasure right, implemented so
 * that it also respects the records the law says must be KEPT.
 *
 * CUSTOMERS are hard-deleted: the auth user and profile row go, and the
 * schema's `on delete set null` detaches their id from bookings and orders.
 * Everything found through that id is therefore done FIRST (r58 round 7, J1):
 * upcoming bookings refunded per the cancellation policy, cancelled and the
 * business told (src/lib/customerDeletion.ts); then the contact snapshots on
 * their booking rows (the business's own transaction records) are minimised
 * to the name alone - a business needs to know WHO a past transaction was
 * with, not how to contact someone who left - and their waitlist entries,
 * vouchers and CRM rows cleared. Only then is the login deleted.
 *
 * BUSINESSES are anonymised, not row-deleted: businesses.id cascades into
 * bookings and booking_payments, so a hard delete would destroy six years of
 * financial records HMRC requires the business to keep. Instead the login is
 * deleted, every PII field on the profile and business rows is blanked, the
 * listing is unpublished, and the transaction history survives against an
 * anonymous shell.
 *
 * Off-platform copies go too, best-effort with logging: the Stripe customer
 * (which detaches saved cards and cancels subscriptions), the Brevo marketing
 * contact, and the business's uploaded offer images in Blob storage.
 *
 * A BUSINESS's recurring Stripe billing (plan, search boost - kept on its
 * vendor billing customer, not profiles.stripe_customer_id) is NOT
 * best-effort: it is cancelled first and a failure stops the deletion (r57,
 * src/lib/accountBillingStopServer.ts). Left in Stripe on purpose: the
 * Connect account (pending payouts/refunds) and the vendor billing customer.
 */

async function deleteStripeCustomer(stripeCustomerId: string | null | undefined): Promise<void> {
  if (!stripeCustomerId) return;
  try {
    await getStripe().customers.del(String(stripeCustomerId));
  } catch (error) {
    // Unconfigured Stripe or an already-deleted customer must not block
    // erasure of everything else; anything else is logged for follow-up.
    console.warn("[account delete] Stripe customer cleanup:", error instanceof Error ? error.message : error);
  }
}

/**
 * r57: true once every Stripe subscription of the business is confirmed
 * cancelled (or there was none); false - and the deletion must stop - if any
 * could not be. Retry-safe: see src/lib/accountBillingStop.ts.
 */
async function businessBillingStopped(
  admin: ReturnType<typeof getSupabaseAdmin>,
  businessId: string,
  profileCustomerId: string | null
): Promise<boolean> {
  try {
    await stopBusinessBillingForDeletion(admin, businessId, profileCustomerId);
    return true;
  } catch (error) {
    console.error("[account delete] business billing stop failed:", error instanceof Error ? error.message : error);
    return false;
  }
}

/**
 * r58 round 6 (H1): customers owed money the site cannot refund (own keys
 * gone or unusable, or a refund already recorded as owed). null = could not
 * be checked: the deletion stops too. Never throws.
 */
async function owedCustomers(businessId: string): Promise<{ count: number; messageKey: ReturnType<typeof owedRefusalMessageKey> } | null> {
  try {
    const owed = await refundsOwedBeforeDeletion(businessId);
    return { count: owedCustomerCount(owed), messageKey: owedRefusalMessageKey(owed) };
  } catch (error) {
    console.error("[account delete] owed-refund check failed:", error instanceof Error ? error.name : typeof error);
    return null;
  }
}

/** Round 7 (c): bookings whose payment is still processing; null = could not be checked (the deletion stops). */
async function paymentsInProgress(scope: { businessId: string } | { customerId: string }): Promise<number | null> {
  try {
    return await bookingPaymentsInProgress(scope);
  } catch (error) {
    console.error("[account delete] payment-in-progress check failed:", error instanceof Error ? error.name : typeof error);
    return null;
  }
}

/**
 * r58 round 5 (G2) / round 6 (H2, N3): every upcoming booking and paid open
 * order is settled one at a time (refund -> cancel -> tell the customer),
 * then own keys and their webhook endpoint go - all BEFORE the login (and,
 * by cascade, the bookings, payments, orders and keys) is deleted. Never throws.
 */
async function businessSettled(businessId: string): Promise<{ ok: true } | { ok: false; failure: ReturnType<typeof settleFailureMessage> }> {
  try {
    const result = await settleBusinessForDeletion(businessId);
    return result.ok ? { ok: true } : { ok: false, failure: settleFailureMessage(result) };
  } catch (error) {
    // Round 7 (b): not known to be a refund or own-keys problem - say so.
    console.error("[account delete] settling customers failed:", error instanceof Error ? error.name : typeof error);
    return { ok: false, failure: settleFailureMessage({ reason: "error", failedOnOwnKeys: false }) };
  }
}

async function deleteBrevoContact(email: string | null | undefined): Promise<void> {
  if (!email || !isBrevoConfigured()) return;
  try {
    const response = await fetch(`https://api.brevo.com/v3/contacts/${encodeURIComponent(email)}`, {
      method: "DELETE",
      headers: { "api-key": process.env.BREVO_API_KEY as string, Accept: "application/json" },
    });
    if (!response.ok && response.status !== 404) {
      console.warn("[account delete] Brevo contact delete failed:", response.status, email);
    }
  } catch (error) {
    console.warn("[account delete] Brevo contact delete error:", error instanceof Error ? error.message : error);
  }
}

async function deleteOfferImages(businessId: string): Promise<void> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return;
  try {
    const { blobs } = await list({ prefix: `offer-images/${businessId}/`, limit: 1000 });
    if (blobs.length > 0) await del(blobs.map((blob) => blob.url));
  } catch (error) {
    console.warn("[account delete] Blob cleanup error:", error instanceof Error ? error.message : error);
  }
}

/** A customer's "Post a job" inspiration photos (public Blob URLs shown to businesses). */
async function deleteJobPhotos(uid: string): Promise<void> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return;
  try {
    const { blobs } = await list({ prefix: `job-photos/${jobPhotoFolder(uid)}/`, limit: 1000 });
    if (blobs.length > 0) await del(blobs.map((blob) => blob.url));
  } catch (error) {
    console.warn("[account delete] Job photo cleanup error:", error instanceof Error ? error.message : error);
  }
}

async function releaseBusinessTeam(admin: ReturnType<typeof getSupabaseAdmin>, businessId: string): Promise<void> {
  try {
    const nowIso = new Date().toISOString();
    const [seats, invites] = await Promise.all([
      admin.from("business_seats").update({ status: "released", released_at: nowIso }).eq("business_id", businessId).neq("status", "released"),
      admin.from("staff_invites").update({ status: "revoked" }).eq("business_id", businessId).eq("status", "pending"),
    ]);
    if (seats.error) console.warn("[account delete] seat release:", seats.error.message);
    if (invites.error) console.warn("[account delete] invite revoke:", invites.error.message);

    const { data: members } = await admin
      .from("profiles")
      .select("id, extra")
      .eq("role", "staff")
      .filter("extra->>businessId", "eq", businessId);
    for (const member of members ?? []) {
      const extra = (member.extra && typeof member.extra === "object" ? member.extra : {}) as Record<string, unknown>;
      const { businessId: _removed, ...remaining } = extra;
      void _removed;
      const { error } = await admin.from("profiles").update({ role: "customer", extra: remaining }).eq("id", member.id);
      if (error) console.warn("[account delete] staff unlink:", error.message);
    }
  } catch (error) {
    console.warn("[account delete] team cleanup:", error instanceof Error ? error.message : error);
  }
}

/** Round 7 (J1): a customer's upcoming bookings settled (see customerDeletion.ts). Never throws. */
async function customerBookingsSettled(uid: string): Promise<{ ok: true } | { ok: false; reason: "refund_failed" | "cancel_failed" | "payment_in_progress" | "error" }> {
  try {
    const result = await settleCustomerForDeletion(uid);
    return result.ok ? { ok: true } : { ok: false, reason: result.reason };
  } catch (error) {
    console.error("[account delete] customer bookings not settled:", error instanceof Error ? error.name : typeof error);
    return { ok: false, reason: "error" };
  }
}

/**
 * Round 7 (J1): everything else a CUSTOMER leaves that is found through their
 * id - done before the login (and the id link) goes. Each is an idempotent
 * update, so a retry repeats it harmlessly; any failure -> null and the
 * deletion stops with the login kept.
 *  - the contact snapshots on their booking rows are minimised (the
 *    business keeps WHO a past transaction was with, not how to reach them);
 *  - waitlist entries withdrawn, purchased offer vouchers' contact fields
 *    cleared, every business's CRM row for them anonymised (matched by a
 *    PROVED email only - S2, the match is across every business);
 *  - a staff member's seat is released;
 *  - the businesses they reviewed are remembered (the reviews cascade away
 *    with the profile) so their ratings can be recomputed afterwards.
 */
async function customerPrepared(
  admin: ReturnType<typeof getSupabaseAdmin>,
  uid: string,
  emailProved: string,
  isStaff: boolean
): Promise<{ reviewedBusinesses: string[] } | null> {
  try {
    // Read first: a read that fails stops the deletion before anything is written.
    const { data: reviewedRows, error: reviewsError } = await admin.from("reviews").select("business_id").eq("customer_id", uid);
    if (reviewsError) {
      console.error("[account delete] reviewed businesses not read:", reviewsError.message);
      return null;
    }
    const reviewedBusinesses = [...new Set((reviewedRows ?? []).map((row) => String(row.business_id)))];

    // Then the writes. Each only erases what the deletion erases anyway and
    // is idempotent: if one fails, the others may have run (the login is
    // kept, the retry repeats them all). A released staff seat only takes
    // access away (resolveBusinessActor needs an ACTIVE seat).
    const results = await Promise.all([
      admin.from("bookings").update({ customer_email: null, customer_phone: null }).eq("customer_id", uid),
      admin
        .from("waitlist")
        .update({ customer_name: null, customer_email: null, customer_phone: null, notes: null, status: "cancelled" })
        .eq("customer_id", uid),
      admin.from("vouchers").update({ customer_name: null, customer_email: null }).eq("customer_id", uid),
      emailProved
        ? admin
            .from("clients")
            .update({ name: "Deleted client", email: null, phone: null, avatar: null, data: {} })
            .ilike("email", exactIlike(emailProved))
        : Promise.resolve({ error: null }),
      isStaff
        ? admin
            .from("business_seats")
            .update({ status: "released", released_at: new Date().toISOString() })
            .eq("staff_profile_id", uid)
            .neq("status", "released")
        : Promise.resolve({ error: null }),
    ]);
    const failed = results.find((result) => result.error);
    if (failed?.error) {
      console.error("[account delete] customer cleanup failed:", failed.error.message);
      return null;
    }
    return { reviewedBusinesses };
  } catch (error) {
    console.error("[account delete] customer cleanup failed:", error instanceof Error ? error.name : typeof error);
    return null;
  }
}

/**
 * Round 5 (G2): what a BUSINESS should know before deleting - sold deal
 * vouchers still unused and sold gift cards with money left. Deletion does
 * not refund these (only upcoming paid bookings and open orders), so the
 * deletion screen warns the owner. Round 6 (N5): a gift card bought in a
 * paid order that is still open is NOT counted - the deletion refunds that
 * order (and suspends the card). Counts only; the caller's own business.
 */
export async function GET(request: Request) {
  try {
    const user = await requireServerUser(request);
    const admin = getSupabaseAdmin();
    const { data: profileRow } = await admin.from("profiles").select("role").eq("id", user.uid).maybeSingle();
    if ((profileRow?.role || user.role) !== "business") return NextResponse.json({ unusedVouchers: 0, giftCardsWithBalance: 0 });
    const [vouchers, giftCards, openOrders] = await Promise.all([
      admin.from("vouchers").select("id", { count: "exact", head: true }).eq("business_id", user.uid).eq("status", "valid").gt("amount_paid", 0),
      admin.from("gift_cards").select("id, order_id").eq("business_id", user.uid).eq("status", "active").gt("balance_minor", 0).not("order_id", "is", null).limit(1000),
      admin.from("orders").select("id, stripe_payment_intent_id").eq("business_id", user.uid).eq("payment_status", "paid").in("order_status", REFUNDED_ON_DELETION_ORDER_STATUSES).limit(1000),
    ]);
    const refundedOnDeletion = new Set(
      ((openOrders.error ? [] : openOrders.data) ?? []).filter((row) => row.stripe_payment_intent_id).map((row) => String(row.id))
    );
    const giftCardsWithBalance = giftCards.error ? 0 : (giftCards.data ?? []).filter((row) => !refundedOnDeletion.has(String(row.order_id))).length;
    return NextResponse.json({ unusedVouchers: vouchers.error ? 0 : vouchers.count ?? 0, giftCardsWithBalance });
  } catch (error: unknown) {
    return NextResponse.json({ unusedVouchers: 0, giftCardsWithBalance: 0 }, { status: serverErrorStatus(error) });
  }
}

export async function POST(request: Request) {
  const t = makeT(apiMessages, localeFromRequest(request));
  try {
    await requireAppCheck(request);
    const user = await requireServerUser(request);
    // r58 round 7 (J6): enough attempts for refuse -> fix -> retry (and a
    // failed refund -> retry) several times over; the answer says how long.
    try {
      await enforceDurableRateLimit(`account-delete:${user.uid}`, ACCOUNT_DELETE_ATTEMPTS_PER_HOUR, 60 * 60 * 1000);
    } catch (limitError) {
      if (limitError instanceof Error && /too many requests/i.test(limitError.message)) {
        return NextResponse.json({ error: t("account.deleteTooManyAttempts"), code: "too_many_attempts" }, { status: 429 });
      }
      throw limitError;
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    // The confirmation word is "delete" in English and "sil" in Turkish
    // (customer.ts "delete.word"); either is accepted.
    const confirmWord = String(body.confirmText || body.confirm || "").trim().toLowerCase().replace(/\u0307/g, "");

    if (confirmWord !== "delete" && confirmWord !== "sil" && body.confirm !== true) {
      return NextResponse.json({ error: t("account.confirmDelete") }, { status: 400 });
    }

    const admin = getSupabaseAdmin();
    const { data: profileRow } = await admin
      .from("profiles")
      .select("stripe_customer_id, email, role")
      .eq("id", user.uid)
      .maybeSingle();

    // Security S2: the email this account has PROVED it owns, or "". An
    // unverified (verify-later) account may have registered with someone
    // else's address, so nothing keyed on that address alone - the Brevo
    // contact, other businesses' client rows - is touched for it. The account
    // still deletes its own login, profile, bookings links, jobs and photos.
    const emailProved = provedEmail(user);

    const isBusiness = (profileRow?.role || user.role) === "business";

    // r58 round 6 (H1): before ANYTHING is changed (billing, refunds, the
    // login): a customer owed money the site cannot refund - paid with the
    // business's own Stripe keys that are gone, or a refund already recorded
    // as owed - stops the deletion. Deleting the login cascades the payment
    // rows away, so the refund would be lost and nobody told. The owner is
    // told how many customers, and to refund them or enter the keys again.
    if (isBusiness) {
      const owed = await owedCustomers(user.uid);
      if (owed === null) return NextResponse.json({ error: t("account.deleteFailed") }, { status: 500 });
      if (owed.count > 0) {
        // J5: the text says why - keys gone (enter them again or refund), or
        // refunds already recorded for the owner to make (entering keys does not help).
        return NextResponse.json({ error: t(owed.messageKey, { count: owed.count }), code: "refunds_owed", owedCustomers: owed.count }, { status: 409 });
      }
    }

    // r58 round 7 (c): a payment the bank is still processing can be neither
    // refunded nor cancelled yet - the deletion waits until it has gone through.
    if (isBusiness) {
      const inProgress = await paymentsInProgress({ businessId: user.uid });
      if (inProgress === null) return NextResponse.json({ error: t("account.deleteFailed") }, { status: 500 });
      if (inProgress > 0) {
        return NextResponse.json({ error: t("account.paymentsInProgress", { count: inProgress }), code: "payment_in_progress", paymentsInProgress: inProgress }, { status: 409 });
      }
    }

    // r57: a BUSINESS stops being billed before anything is deleted. Every
    // Stripe subscription it has (plan, search boost, anything else on its
    // billing customer) is cancelled now. If that cannot be confirmed, NOTHING
    // is deleted and the owner is asked to try again: the login still exists,
    // so the retry is possible, and already-cancelled subscriptions are
    // skipped (they are listed again and found ended). A deleted account must never keep paying.
    // The Stripe Connect account is NOT closed (payouts/refunds may still need
    // it) - see stopBusinessBillingForDeletion. Staff and customers: unchanged.
    if (isBusiness && !(await businessBillingStopped(admin, user.uid, profileRow?.stripe_customer_id as string | null))) {
      return NextResponse.json({ error: t("account.billingStopFailed"), code: "billing_stop_failed" }, { status: 502 });
    }

    // r58 round 5 (G2) / round 6 (H2, N3): a business's customers are
    // settled BEFORE the login is deleted (which cascades the bookings,
    // payment rows, orders and own keys away): each upcoming booking and paid
    // open order is refunded in full, cancelled and its customer emailed, one
    // at a time; then own keys' webhook endpoint and keys go. A refund that
    // fails stops the deletion, like the billing stop above (what was already
    // done is complete and consistent; the retry continues with the rest): a
    // business must never be deleted while customers it took money from are
    // left unrefunded.
    const settled = isBusiness ? await businessSettled(user.uid) : null;
    if (settled && !settled.ok) {
      // Round 7 (b): the message matches what failed - an own-keys refund, a
      // platform/Connect refund, a cancellation, or only the key removal.
      return NextResponse.json({ error: t(settled.failure.key), code: settled.failure.code }, { status: 502 });
    }

    // r58 round 7 (J1): a CUSTOMER (or staff member) is settled BEFORE the
    // login is deleted. Deleting it removes the profile, and
    // bookings/waitlist/vouchers.customer_id are ON DELETE SET NULL: after
    // that nothing can find "this customer's" rows, so every step that needs
    // them runs now, and a failure stops the deletion with the login kept
    // (the retry continues; nothing is refunded or emailed twice).
    let customerPrep: { reviewedBusinesses: string[] } | null = null;
    if (!isBusiness) {
      // A payment the bank is still processing can be neither cancelled nor refunded yet.
      const inProgress = await paymentsInProgress({ customerId: user.uid });
      if (inProgress === null) return NextResponse.json({ error: t("account.deleteFailed") }, { status: 500 });
      if (inProgress > 0) {
        return NextResponse.json({ error: t("account.paymentsInProgressCustomer", { count: inProgress }), code: "payment_in_progress", paymentsInProgress: inProgress }, { status: 409 });
      }

      // 1. Upcoming bookings: refund (the cancellation policy) -> cancel -> tell the business.
      const settledCustomer = await customerBookingsSettled(user.uid);
      if (!settledCustomer.ok) {
        const failure = settledCustomer.reason;
        if (failure === "payment_in_progress") {
          return NextResponse.json({ error: t("account.paymentsInProgressCustomer", { count: 1 }), code: "payment_in_progress", paymentsInProgress: 1 }, { status: 409 });
        }
        return failure === "refund_failed"
          ? NextResponse.json({ error: t("account.customerDeleteRefundFailed"), code: "customer_refund_failed" }, { status: 502 })
          : NextResponse.json({ error: t("account.customerDeleteSettleFailed"), code: "settle_failed" }, { status: 500 });
      }

      // 2. Their copies elsewhere - all found through the id link, so all now.
      customerPrep = await customerPrepared(admin, user.uid, emailProved, (profileRow?.role || user.role) === "staff");
      if (!customerPrep) return NextResponse.json({ error: t("account.deleteFailed") }, { status: 500 });
    }

    // Off-platform copies first, while the identifiers still exist.
    await deleteStripeCustomer(profileRow?.stripe_customer_id as string | null);
    // r58: cards she saved inside businesses' OWN Stripe accounts (best effort).
    await deleteCustomerOwnKeyCustomers(user.uid).catch(() => {
      console.warn("[account delete] own-keys saved-card cleanup failed");
    });
    if (emailProved) await deleteBrevoContact(emailProved);

    // Delete the auth user FIRST and fail loudly: a failed auth delete must
    // never be reported as a completed erasure while a live login remains.
    const { error: authErr } = await admin.auth.admin.deleteUser(user.uid);
    if (authErr && !/not found/i.test(authErr.message)) {
      console.error("Account delete failed:", authErr.message);
      return NextResponse.json({ error: t("account.deleteFailed") }, { status: 500 });
    }

    // Job rows cascade with the profile; their public photos do not.
    await deleteJobPhotos(user.uid);

    if (isBusiness) {
      await deleteOfferImages(user.uid);

      // Team FIRST, straight after the login is gone: the steps below can
      // still answer 500, and with the login deleted the owner can never
      // retry - so nothing that matters may sit behind them. (Customers were
      // refunded, cancelled and told before the login went - businessSettled.)
      await releaseBusinessTeam(admin, user.uid);

      // Anonymise in place (see the module comment for why not a row delete).
      const anonymisedEmail = `deleted-${user.uid}@removed.turkanabla.invalid`;
      const { error: bizErr } = await admin
        .from("businesses")
        .update({
          business_name: "Deleted business",
          company_name: null,
          business_phone: null,
          slug: null,
          logo: null,
          header_image: null,
          // 'suspended' is the strongest state the check constraint allows,
          // and businesses_public filters it out of every public listing.
          listing_status: "suspended",
          extra: {},
        })
        .eq("id", user.uid);
      if (bizErr) {
        console.error("Business anonymisation failed:", bizErr.message);
        return NextResponse.json({ error: t("account.deleteFailed") }, { status: 500 });
      }
      const { error: profErr } = await admin
        .from("profiles")
        .update({
          email: anonymisedEmail,
          display_name: "Deleted account",
          nickname: null,
          avatar: null,
          phone_number: null,
          date_of_birth: null,
          birthday_day: null,
          birthday_month: null,
          stripe_customer_id: null,
          extra: { deletedAt: new Date().toISOString() },
        })
        .eq("id", user.uid);
      if (profErr) {
        console.error("Business profile anonymisation failed:", profErr.message);
        return NextResponse.json({ error: t("account.deleteFailed") }, { status: 500 });
      }

      // The business's live offers stop selling, and the PII it held about
      // OTHER people (its CRM client list and waitlist) is minimised - the
      // visit/spend counters stay with the anonymous shell for its records.
      const cleanups = await Promise.all([
        admin.from("special_offers").update({ status: "expired" }).eq("business_id", user.uid).eq("status", "active"),
        admin
          .from("clients")
          .update({ name: "Deleted client", email: null, phone: null, avatar: null, data: {} })
          .eq("business_id", user.uid),
        admin
          .from("waitlist")
          .update({ customer_name: null, customer_email: null, customer_phone: null, notes: null, status: "cancelled", extra: {} })
          .eq("business_id", user.uid),
      ]);
      for (const result of cleanups) {
        if (result.error) console.warn("[account delete] business PII cleanup:", result.error.message);
      }

      // (Team release above: staff would otherwise stay linked to the deleted
      // shell - still able to sign in to its diary - and a pending invite
      // would stay redeemable.)
      return NextResponse.json({ success: true });
    }

    // (The customer's bookings, waitlist entries, vouchers, CRM rows, staff
    // seat and reviewed businesses were all dealt with BEFORE the login went:
    // customerPrepared() above.)
    const reviewedBusinesses = customerPrep?.reviewedBusinesses ?? [];

    const { error: profileErr } = await admin.from("profiles").delete().eq("id", user.uid);
    if (profileErr) {
      console.error("Profile row cleanup after account delete failed:", profileErr.message);
      return NextResponse.json({ error: t("account.deleteFailed") }, { status: 500 });
    }

    // Explicit delete in case the FK is not ON DELETE CASCADE live, then the
    // aggregates catch up.
    await admin.from("reviews").delete().eq("customer_id", user.uid);
    for (const businessId of reviewedBusinesses) {
      await recomputeBusinessRating(businessId).catch((error) =>
        console.warn("[account delete] rating recompute:", error instanceof Error ? error.message : error)
      );
    }

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    const message = publicErrorMessage(error, t("account.deleteFailed"), localeFromRequest(request));
    return NextResponse.json({ error: message }, { status: serverErrorStatus(error) });
  }
}
