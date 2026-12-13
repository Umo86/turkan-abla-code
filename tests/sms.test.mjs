import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// src/lib/infobip.ts is deliberately dependency-free (no `@/` imports, no
// `server-only`) so it can be imported here directly rather than re-simulated.
const {
  DEFAULT_SENDER,
  DEFAULT_SMS_LEAD_HOURS,
  SEND_PATH,
  infobipSender,
  isAcceptedStatus,
  isAuthCodeMessage,
  isSmsConfigured,
  isValidE164,
  messageStatusOf,
  normaliseBaseUrl,
  sendSms,
  smsReminderLeadMs,
  statusErrorMessage,
  toInfobipDestination,
} = await import("../src/lib/infobip.ts");

const { canUseSms, smsAllowance, smsAllowanceRemaining, PLANS } = await import("../src/lib/plans.ts");

/** Restores process.env after a test that has to poke at it. */
function withEnv(vars, fn) {
  const saved = {};
  for (const [key, value] of Object.entries(vars)) {
    saved[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return fn();
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

// ---------------------------------------------------------------------------
// OTP refusal. Authentication SMS is Supabase Auth's job; on this project auth
// codes go by email only. sendSms must THROW, not quietly no-op, so a new call
// site that tries it fails loudly in dev.
// ---------------------------------------------------------------------------

test("an auth code is refused however it is phrased", () => {
  assert.equal(isAuthCodeMessage("Your OTP is ready"), true, "the word otp");
  assert.equal(isAuthCodeMessage("your otp"), true);
  assert.equal(isAuthCodeMessage("Your verification code is here"), true);
  assert.equal(isAuthCodeMessage("YOUR VERIFICATION CODE"), true, "case-insensitive");
  assert.equal(isAuthCodeMessage("Turkan Abla doğrulama kodu"), true, "Turkish");
  assert.equal(isAuthCodeMessage("TURKAN ABLA DOĞRULAMA KODU"), true, "Turkish, upper case");
  assert.equal(isAuthCodeMessage("Use 483920 to sign in"), true, "a bare 6-digit code");
  assert.equal(isAuthCodeMessage("483920"), true, "nothing but the code");
});

test("ordinary reminder copy is not mistaken for an auth code", () => {
  const reminder =
    "Reminder from Guzellik Salonu: Haircut on 2026-08-10 at 15:30. Manage your booking at turkanabla.com";
  assert.equal(isAuthCodeMessage(reminder), false, "dates and times are not 6 consecutive digits");
  assert.equal(isAuthCodeMessage("Merhaba Elif, randevunuz 2026-08-10 saat 15:30."), false);
  assert.equal(isAuthCodeMessage("Your booking ref is AB-12345"), false, "5 digits is not a code");
  assert.equal(isAuthCodeMessage("Order 1234567 is ready"), false, "7 digits is not a code either");
});

test("sendSms throws on an auth code before it even checks configuration", async () => {
  await withEnv({ INFOBIP_BASE_URL: undefined, INFOBIP_API_KEY: undefined }, async () => {
    await assert.rejects(
      () => sendSms("+447911123456", "Your verification code is 483920"),
      /Refusing to send an authentication code/i,
      "must throw rather than resolve with skipped: sms-not-configured"
    );
  });
});

test("sendSms still refuses an auth code when Infobip IS configured", async () => {
  await withEnv(
    { INFOBIP_BASE_URL: "z4r1rw.api.infobip.com", INFOBIP_API_KEY: "k", INFOBIP_TEST_MODE: "true" },
    async () => {
      await assert.rejects(() => sendSms("+447911123456", "OTP: 111222"), /Refusing to send/i);
    }
  );
});

// ---------------------------------------------------------------------------
// Phone format. Infobip wants international format WITHOUT the leading +.
// ---------------------------------------------------------------------------

test("the leading + is stripped for Infobip", () => {
  assert.equal(toInfobipDestination("+447911123456"), "447911123456");
  assert.equal(toInfobipDestination("447911123456"), "447911123456", "already bare, left alone");
  assert.equal(toInfobipDestination("  +905551234567  "), "905551234567", "trimmed first");
  assert.equal(toInfobipDestination(""), "");
});

test("only E.164 numbers get as far as the provider", () => {
  assert.equal(isValidE164("+447911123456"), true);
  assert.equal(isValidE164("+905551234567"), true);
  assert.equal(isValidE164("447911123456"), false, "no + at all");
  assert.equal(isValidE164("+05321234567"), false, "a national 0 prefix is not a country code");
  assert.equal(isValidE164("+44 7911 123456"), false, "spaces must be stripped by the caller");
  assert.equal(isValidE164("+12345"), false, "too short");
  assert.equal(isValidE164("+1234567890123456"), false, "too long");
});

test("an unusable number is skipped, not thrown", async () => {
  await withEnv(
    { INFOBIP_BASE_URL: "z4r1rw.api.infobip.com", INFOBIP_API_KEY: "k", INFOBIP_TEST_MODE: "true" },
    async () => {
      const result = await sendSms("07911123456", "Reminder: your appointment is soon.");
      assert.deepEqual(result, { sent: false, skipped: "invalid-phone" });
    }
  );
});

// ---------------------------------------------------------------------------
// Base URL. Infobip's base is per account and people paste it in every shape
// the dashboard shows it in.
// ---------------------------------------------------------------------------

test("the base URL normalises with or without scheme and trailing slash", () => {
  const expected = "https://z4r1rw.api.infobip.com";
  assert.equal(normaliseBaseUrl("https://z4r1rw.api.infobip.com"), expected);
  assert.equal(normaliseBaseUrl("https://z4r1rw.api.infobip.com/"), expected, "trailing slash");
  assert.equal(normaliseBaseUrl("z4r1rw.api.infobip.com"), expected, "no scheme");
  assert.equal(normaliseBaseUrl("z4r1rw.api.infobip.com/"), expected, "no scheme, trailing slash");
  assert.equal(normaliseBaseUrl("  z4r1rw.api.infobip.com//  "), expected, "whitespace and doubled slash");
  assert.equal(normaliseBaseUrl("http://z4r1rw.api.infobip.com"), expected, "http is upgraded to https");
});

test("a missing base URL normalises to empty rather than to a bare scheme", () => {
  assert.equal(normaliseBaseUrl(""), "");
  assert.equal(normaliseBaseUrl("   "), "");
  assert.equal(normaliseBaseUrl(undefined), "");
  assert.equal(normaliseBaseUrl(null), "");
  assert.equal(normaliseBaseUrl("https://"), "", "no host means no URL");
});

test("the normalised base plus the send path is one well-formed URL", () => {
  assert.equal(
    `${normaliseBaseUrl("z4r1rw.api.infobip.com/")}${SEND_PATH}`,
    "https://z4r1rw.api.infobip.com/sms/2/text/advanced",
    "no doubled slash and no missing one"
  );
});

test("SMS needs BOTH the base URL and the API key", () => {
  withEnv({ INFOBIP_BASE_URL: "z4r1rw.api.infobip.com", INFOBIP_API_KEY: "k" }, () => {
    assert.equal(isSmsConfigured(), true);
  });
  withEnv({ INFOBIP_BASE_URL: "z4r1rw.api.infobip.com", INFOBIP_API_KEY: undefined }, () => {
    assert.equal(isSmsConfigured(), false, "a base URL alone would 401");
  });
  withEnv({ INFOBIP_BASE_URL: undefined, INFOBIP_API_KEY: "k" }, () => {
    assert.equal(isSmsConfigured(), false, "a key alone has nowhere to go");
  });
});

test("the sender is capped at Infobip's 11-character alphanumeric limit", () => {
  withEnv({ INFOBIP_SENDER: undefined }, () => {
    assert.equal(infobipSender(), DEFAULT_SENDER);
    assert.ok(DEFAULT_SENDER.length <= 11);
  });
  withEnv({ INFOBIP_SENDER: "TurkanAblaSalonLondon" }, () => {
    assert.equal(infobipSender(), "TurkanAblaS");
    assert.equal(infobipSender().length, 11);
  });
});

// ---------------------------------------------------------------------------
// Status mapping. Infobip answers 200 even for a message it refused, so the
// verdict lives in messages[0].status.groupName - and getting this wrong means
// the caller never refunds the credit.
// ---------------------------------------------------------------------------

function payloadWith(status) {
  return { messages: [{ messageId: "abc", status }] };
}

test("PENDING and DELIVERED are the only accepted groups", () => {
  assert.equal(
    isAcceptedStatus(messageStatusOf(payloadWith({ groupName: "PENDING", name: "PENDING_ENROUTE" }))),
    true
  );
  assert.equal(
    isAcceptedStatus(messageStatusOf(payloadWith({ groupName: "DELIVERED", name: "DELIVERED_TO_HANDSET" }))),
    true
  );
  assert.equal(isAcceptedStatus(messageStatusOf(payloadWith({ groupName: "pending" }))), true, "case-insensitive");
});

test("REJECTED, UNDELIVERABLE and anything unknown are failures", () => {
  assert.equal(
    isAcceptedStatus(messageStatusOf(payloadWith({ groupName: "REJECTED", name: "REJECTED_NOT_ENOUGH_CREDITS" }))),
    false
  );
  assert.equal(
    isAcceptedStatus(messageStatusOf(payloadWith({ groupName: "UNDELIVERABLE", name: "UNDELIVERABLE_NOT_DELIVERED" }))),
    false
  );
  assert.equal(
    isAcceptedStatus(messageStatusOf(payloadWith({ groupName: "SOMETHING_NEW" }))),
    false,
    "a group we have never seen must fail closed so the credit comes back"
  );
  assert.equal(isAcceptedStatus(messageStatusOf(payloadWith({}))), false, "no groupName at all");
  assert.equal(isAcceptedStatus(messageStatusOf({ messages: [] })), false, "no messages");
  assert.equal(isAcceptedStatus(messageStatusOf(null)), false, "no payload");
});

test("the refusal error carries status.name and status.description - the only diagnostics there are", () => {
  const message = statusErrorMessage(
    messageStatusOf(
      payloadWith({
        groupName: "REJECTED",
        name: "REJECTED_DESTINATION_NOT_REGISTERED",
        description: "Destination not registered",
      })
    )
  );
  assert.match(message, /REJECTED_DESTINATION_NOT_REGISTERED/);
  assert.match(message, /Destination not registered/);
});

// ---------------------------------------------------------------------------
// Lead time. The tier promises "SMS reminder 2 hours before the appointment".
// ---------------------------------------------------------------------------

test("the reminder lead time defaults to the 2 hours the tier promises", () => {
  withEnv({ SMS_REMINDER_LEAD_HOURS: undefined }, () => {
    assert.equal(smsReminderLeadMs(), DEFAULT_SMS_LEAD_HOURS * 60 * 60 * 1000);
    assert.equal(smsReminderLeadMs(), 2 * 60 * 60 * 1000);
  });
  withEnv({ SMS_REMINDER_LEAD_HOURS: "6" }, () => {
    assert.equal(smsReminderLeadMs(), 6 * 60 * 60 * 1000);
  });
});

test("a nonsense lead time falls back rather than producing an empty or enormous window", () => {
  for (const bad of ["", "soon", "0", "-3", "999"]) {
    withEnv({ SMS_REMINDER_LEAD_HOURS: bad }, () => {
      assert.equal(smsReminderLeadMs(), 2 * 60 * 60 * 1000, `"${bad}" must fall back to the default`);
    });
  }
});

test("only appointments inside the lead window are texted", () => {
  const now = Date.UTC(2026, 7, 10, 9, 0, 0);
  const windowEnd = now + smsReminderLeadMs();
  const inWindow = Date.UTC(2026, 7, 10, 10, 30, 0); // 10:30, 1.5h away
  const tooFar = Date.UTC(2026, 7, 10, 19, 0, 0); // 19:00, the ten-hours-early bug
  assert.ok(inWindow >= now && inWindow <= windowEnd);
  assert.ok(tooFar > windowEnd, "a 19:00 appointment must not be texted on the 09:00 run");
});

// ---------------------------------------------------------------------------
// Plan gating. canUseSms() existed but nothing called it, so a Free business
// holding prepaid credits still got texts. The gate must run BEFORE the debit:
// a business that is not entitled must never lose a credit.
// ---------------------------------------------------------------------------

/**
 * Mirrors the order of operations in src/app/api/cron/reminders/route.ts and
 * /api/send-reminder: plan gate -> claim -> consume credit -> send.
 */
async function reminderSmsAttempt({ plan, credits, send }) {
  const log = [];
  let balance = credits;

  log.push("plan-gate");
  if (!canUseSms(plan)) return { log, balance, outcome: "skipped-plan" };

  log.push("consume-credit");
  if (balance <= 0) return { log, balance, outcome: "skipped-no-credit" };
  balance -= 1;

  log.push("send");
  try {
    await send();
    return { log, balance, outcome: "sent" };
  } catch {
    log.push("release-credit");
    balance += 1; // provider refused it - refund
    return { log, balance, outcome: "failed" };
  }
}

test("the plan gate runs before the credit is consumed", async () => {
  const result = await reminderSmsAttempt({
    plan: "free",
    credits: 500,
    send: async () => assert.fail("a Free business must never reach the provider"),
  });
  assert.equal(result.outcome, "skipped-plan");
  assert.equal(result.balance, 500, "a Free business must not be debited for a message its tier excludes");
  assert.deepEqual(result.log, ["plan-gate"], "nothing runs after the gate refuses");
});

test("the paid tiers get through the gate and spend exactly one credit", async () => {
  for (const plan of ["small", "big"]) {
    const result = await reminderSmsAttempt({ plan, credits: 3, send: async () => {} });
    assert.equal(result.outcome, "sent", `${plan} may send`);
    assert.equal(result.balance, 2, `${plan} spends one credit`);
    assert.deepEqual(result.log, ["plan-gate", "consume-credit", "send"], "gate first, debit second");
  }
});

test("a paid tier with no credits is stopped by the balance, not the plan", async () => {
  const result = await reminderSmsAttempt({
    plan: "small",
    credits: 0,
    send: async () => assert.fail("nothing to spend"),
  });
  assert.equal(result.outcome, "skipped-no-credit");
  assert.equal(result.balance, 0);
});

test("a provider refusal refunds the credit it took", async () => {
  const result = await reminderSmsAttempt({
    plan: "big",
    credits: 4,
    send: async () => {
      throw new Error(statusErrorMessage(messageStatusOf(payloadWith({ groupName: "REJECTED" }))));
    },
  });
  assert.equal(result.outcome, "failed");
  assert.equal(result.balance, 4, "debited then refunded, so the balance is unchanged");
  assert.deepEqual(result.log, ["plan-gate", "consume-credit", "send", "release-credit"]);
});

test("the plans table still says SMS is a paid feature", () => {
  assert.equal(canUseSms("free"), false);
  assert.equal(canUseSms("small"), true);
  assert.equal(canUseSms("big"), true);
  assert.equal(canUseSms("nonsense"), false, "anything unrecognised is treated as Free");
});

// ---------------------------------------------------------------------------
// The monthly INCLUDED allowance. Two tiers: the plan's included texts, spent
// first, then prepaid credits. The allowance does not roll over; credits never
// expire - which is exactly why the allowance has to go first.
// ---------------------------------------------------------------------------

test("each plan includes the texts the owner decided on", () => {
  assert.equal(smsAllowance("free"), 0, "Free has no SMS at all");
  assert.equal(smsAllowance("small"), 50);
  assert.equal(smsAllowance("big"), 100);
  assert.equal(smsAllowance("nonsense"), 0, "anything unrecognised is treated as Free");
});

test("Free gets zero included texts AND cannot send at all", () => {
  // Two separate promises: the gate says no, and even if a gate were skipped
  // there is no allowance behind it to spend.
  assert.equal(canUseSms("free"), false);
  assert.equal(smsAllowance("free"), 0);
  assert.equal(smsAllowanceRemaining("free", 0), 0, "nothing to hand out even before a single send");
});

test("smsAllowance reads PLANS rather than a hardcoded literal", () => {
  // Change the table and the helper must follow - otherwise the pricing page,
  // the billing panel and the RPC argument can drift apart the moment the
  // owner picks a different number.
  const saved = PLANS.small.smsPerMonth;
  try {
    PLANS.small.smsPerMonth = 77;
    assert.equal(smsAllowance("small"), 77, "the helper must not carry its own copy of 50");
    assert.equal(smsAllowanceRemaining("small", 5), 72);
  } finally {
    PLANS.small.smsPerMonth = saved;
  }
  assert.equal(smsAllowance("small"), 50, "restored");
});

test("remaining never goes negative, however the count arrives", () => {
  assert.equal(smsAllowanceRemaining("small", 0), 50);
  assert.equal(smsAllowanceRemaining("small", 50), 0, "exactly spent");
  assert.equal(smsAllowanceRemaining("small", 61), 0, "over-spent still reads as zero, never -11");
  assert.equal(smsAllowanceRemaining("small", -3), 50, "a nonsense count cannot mint extra texts");
  assert.equal(smsAllowanceRemaining("small", Number.NaN), 50);
});

/**
 * Mirrors public.consume_sms_allowance_or_credit: included allowance first,
 * prepaid credit second, null when neither is available. The refund goes back
 * to whichever pot paid - refunding a credit for an allowance send would mint
 * free credits out of every provider failure.
 */
function smsWallet(plan, { credits = 0, allowanceUsed = 0 } = {}) {
  return {
    credits,
    allowanceUsed,
    spend() {
      if (!canUseSms(plan)) return null;
      if (this.allowanceUsed < smsAllowance(plan)) {
        this.allowanceUsed += 1;
        return "allowance";
      }
      if (this.credits < 1) return null;
      this.credits -= 1;
      return "credit";
    },
    refund(source) {
      if (source === "allowance") this.allowanceUsed -= 1;
      else if (source === "credit") this.credits += 1;
    },
  };
}

test("included texts are spent before a single paid credit is touched", () => {
  const wallet = smsWallet("small", { credits: 10 });
  const sources = [];
  for (let i = 0; i < 50; i++) sources.push(wallet.spend());

  assert.deepEqual(new Set(sources), new Set(["allowance"]), "all 50 came out of the allowance");
  assert.equal(wallet.credits, 10, "not one bought credit was burned while free texts remained");
  assert.equal(smsAllowanceRemaining("small", wallet.allowanceUsed), 0);
});

test("the 51st text on Small falls through to a prepaid credit", () => {
  const wallet = smsWallet("small", { credits: 2, allowanceUsed: 50 });
  assert.equal(wallet.spend(), "credit");
  assert.equal(wallet.credits, 1);
});

test("Big gets twice Small's included texts before it pays for one", () => {
  const big = smsWallet("big", { credits: 0, allowanceUsed: 50 });
  assert.equal(big.spend(), "allowance", "Small would be out of allowance here, Big is not");
  const small = smsWallet("small", { credits: 0, allowanceUsed: 50 });
  assert.equal(small.spend(), null, "and with no credits Small cannot send at all");
});

test("allowance spent and no credits means the caller must not send", () => {
  const wallet = smsWallet("big", { credits: 0, allowanceUsed: 100 });
  assert.equal(wallet.spend(), null);
});

test("a provider refusal gives back the pot it actually took from", () => {
  const wallet = smsWallet("small", { credits: 4 });

  const first = wallet.spend();
  assert.equal(first, "allowance");
  wallet.refund(first);
  assert.equal(wallet.allowanceUsed, 0, "the included text is genuinely given back, not silently eaten");
  assert.equal(wallet.credits, 4, "and a refused allowance send must never mint a free credit");

  wallet.allowanceUsed = 50;
  const second = wallet.spend();
  assert.equal(second, "credit");
  wallet.refund(second);
  assert.equal(wallet.credits, 4, "the credit comes back");
  assert.equal(wallet.allowanceUsed, 50, "and the allowance is untouched");
});

// ---------------------------------------------------------------------------
// Source pins. The allowance only works if the send paths actually ask for it -
// a call to consumeSmsCredit still compiles and still sends, it just quietly
// charges for a message the plan already included.
// ---------------------------------------------------------------------------

const read = (relative) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");

test("both send paths spend through the allowance-aware function", () => {
  for (const path of ["../src/app/api/cron/reminders/route.ts", "../src/app/api/send-reminder/route.ts"]) {
    const source = read(path);
    // Strip comments: this file's own prose names the old function.
    const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*(\/\/|\*).*$/gm, "");

    assert.match(code, /consumeSmsAllowanceOrCredit\(/, `${path} must spend allowance-first`);
    assert.doesNotMatch(
      code,
      /\bconsumeSmsCredit\(/,
      `${path} must not debit a credit directly - that skips the plan's included texts`
    );
    assert.match(code, /releaseSmsSend\(/, `${path} must refund the pot it spent from`);
    assert.doesNotMatch(
      code,
      /\breleaseSmsCredit\(/,
      `${path} must not refund a credit blindly - an allowance send would mint one`
    );
  }
});

test("the allowance passed to the RPC comes from plans.ts, not from the route", () => {
  const entitlements = read("../src/lib/entitlements.ts");
  const code = entitlements.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*(\/\/|\*).*$/gm, "");
  assert.match(code, /from "@\/lib\/plans"/, "the wrapper reads the allowance from the plans table");
  assert.match(code, /p_allowance:\s*smsAllowance\(/, "and passes that number into the RPC");
  assert.doesNotMatch(code, /p_allowance:\s*\d/, "never a literal - the database holds no copy of a plan limit");
});

// ---------------------------------------------------------------------------
// Containment. Once the cron has CLAIMED a row, every exit path has to either
// send or put the claim back - including the debit throwing. A leaked claim is
// permanent: sms_reminder_sent_at stays stamped, so no later sweep ever looks
// at that booking again and the customer is never texted.
// ---------------------------------------------------------------------------

/**
 * Mirrors one iteration of runSmsSweep in
 * src/app/api/cron/reminders/route.ts: plan gate -> claim -> debit -> send,
 * with the debit inside the try so a throwing RPC still releases the claim.
 */
async function cronSmsIteration({ plan, debit, send }) {
  const row = { claimed: false };
  const log = [];
  let refunded = null;

  if (!canUseSms(plan)) return { log: ["plan-gate"], row, refunded };

  row.claimed = true;
  log.push("claim");

  let spent = null;
  try {
    spent = await debit();
    if (!spent) {
      log.push("no-credit");
      row.claimed = false;
      return { log, row, refunded };
    }
    log.push(`debit:${spent}`);
    await send();
    log.push("sent");
  } catch {
    log.push("failed");
    if (spent) refunded = spent;
    row.claimed = false;
  }
  return { log, row, refunded };
}

test("a throwing debit RPC releases the claim instead of stranding the booking", async () => {
  const result = await cronSmsIteration({
    plan: "small",
    debit: async () => {
      throw new Error("consume_sms_allowance_or_credit: connection reset");
    },
    send: async () => assert.fail("nothing was paid for, so nothing may be sent"),
  });

  assert.equal(result.row.claimed, false, "the claim must not leak - the row has to be retryable");
  assert.equal(result.refunded, null, "nothing was spent, so nothing may be refunded");
  assert.deepEqual(result.log, ["claim", "failed"]);
});

test("a claim taken before a refused send is released and the pot refunded", async () => {
  const result = await cronSmsIteration({
    plan: "big",
    debit: async () => "allowance",
    send: async () => {
      throw new Error(statusErrorMessage(messageStatusOf(payloadWith({ groupName: "REJECTED" }))));
    },
  });

  assert.equal(result.row.claimed, false, "released so a later sweep inside the window can retry");
  assert.equal(result.refunded, "allowance", "refunded to the pot that paid, never a credit");
});

test("no credit and no allowance releases the claim so a top-up still texts", async () => {
  const result = await cronSmsIteration({
    plan: "small",
    debit: async () => null,
    send: async () => assert.fail("nothing to spend"),
  });
  assert.equal(result.row.claimed, false, "a top-up while the window is open must still produce the text");
});

// ---------------------------------------------------------------------------
// The email is free, always allowed, and is what the customer depends on. No
// SMS failure - gate, debit or provider - may prevent it or roll it back.
// ---------------------------------------------------------------------------

/** Mirrors the POST body of src/app/api/send-reminder/route.ts. */
async function manualReminder({ plan, debit, send, sendEmail }) {
  let smsId = null;
  try {
    if (canUseSms(plan)) {
      const spent = await debit();
      if (spent) {
        try {
          await send();
          smsId = "sent";
        } catch {
          /* refunded */
        }
      }
    }
  } catch {
    /* SMS is contained; the email below still goes out */
  }
  return { smsId, emailId: await sendEmail() };
}

test("a throwing debit RPC still lets the reminder email go out", async () => {
  const result = await manualReminder({
    plan: "small",
    debit: async () => {
      throw new Error("consume_sms_allowance_or_credit: RPC missing");
    },
    send: async () => assert.fail("unreachable"),
    sendEmail: async () => "email_1",
  });
  assert.equal(result.emailId, "email_1", "an SMS billing failure must never swallow the email");
  assert.equal(result.smsId, null);
});

test("a provider refusal still lets the reminder email go out", async () => {
  const result = await manualReminder({
    plan: "big",
    debit: async () => "credit",
    send: async () => {
      throw new Error("Infobip refused the message");
    },
    sendEmail: async () => "email_2",
  });
  assert.equal(result.emailId, "email_2");
  assert.equal(result.smsId, null);
});

test("a Free business gets the email even though the SMS gate refuses", async () => {
  const result = await manualReminder({
    plan: "free",
    debit: async () => assert.fail("a Free business must never be debited"),
    send: async () => assert.fail("a Free business must never reach the provider"),
    sendEmail: async () => "email_3",
  });
  assert.equal(result.emailId, "email_3");
  assert.equal(result.smsId, null);
});

test("the migration counts the month in Europe/London, like the booking quota", () => {
  const migration = read("../supabase/migrations/0019_sms_allowance.sql");
  assert.match(migration, /date_trunc\('month', now\(\) at time zone 'Europe\/London'\) at time zone 'Europe\/London'/i);
  // Sends minus refunds - counting sends alone eats a text on every rejection.
  assert.match(migration, /case when reason = 'allowance' then 1 else -1 end/);
  assert.match(migration, /'allowance','allowance_refund'/, "the reason CHECK has to allow both");
  assert.match(migration, /for update/, "the same row lock consume_sms_credit takes");
});

// ---------------------------------------------------------------------------
// The booking-confirmation text. This path had NO gate and NO debit: the
// moment an Infobip key existed, every booking on every tier - Free included -
// would have sent a text at the platform's expense, uncapped. It was the
// largest cost exposure in the integration and it contradicted
// canUseSms("free") === false, so it is pinned here.
// ---------------------------------------------------------------------------

test("the booking-confirmation SMS is gated and metered like the reminders", () => {
  // The send lives in notifyNewBooking (bookingServer.ts), shared by
  // /api/bookings and accepted job bids; the route must still call it.
  assert.match(read("../src/app/api/bookings/route.ts"), /await notifyNewBooking\(admin, created/);
  const route = read("../src/lib/bookingServer.ts");

  const gate = route.indexOf("canUseSms(plan)");
  const debit = route.indexOf("consumeSmsAllowanceOrCredit(smsBusinessId");
  const send = route.indexOf("sendBookingConfirmationSms(");

  assert.ok(gate > 0, "the confirmation SMS must check the plan");
  assert.ok(debit > 0, "the confirmation SMS must spend allowance or credit");
  assert.ok(send > 0, "expected the confirmation SMS call to still exist");

  // Order is the whole point: a Free business must not be debited for a
  // message it cannot have, and nothing may dispatch before it is paid for.
  assert.ok(gate < debit, "the plan gate must run BEFORE the debit");
  assert.ok(debit < send, "the debit must happen BEFORE dispatch");

  // A refusal has to give the message back to whichever pot paid for it.
  assert.match(route, /releaseSmsSend\(smsBusinessId, spent/, "a refused send must be refunded");
});

test("a reminder text is written in the customer's own language", () => {
  // The manual reminder button was translated but the nightly cron was not, so
  // the same customer got a Turkish email and an English text.
  const cron = read("../src/app/api/cron/reminders/route.ts");
  assert.match(cron, /customerLocale\(/, "the cron must resolve the recipient's locale");
  assert.match(cron, /tSms\("sms\.reminder"/, "the cron must use the shared dictionary key");
  assert.ok(
    !/Reminder from \$\{booking\.business_name/.test(cron),
    "the hardcoded English reminder body must not come back"
  );
});
