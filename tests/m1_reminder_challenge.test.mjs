import test from "node:test";
import assert from "node:assert/strict";

// --- Extracted & Executable pure logic from route.ts & infobip.ts for direct unit & stress testing ---

function sanitizePhoneNumber(phone) {
  let cleaned = phone.replace(/[\s\-\(\)]/g, '');
  if (cleaned && !cleaned.startsWith('+')) {
    cleaned = '+' + cleaned;
  }
  return cleaned;
}

function isValidE164(phone) {
  return /^\+[1-9]\d{6,14}$/.test(phone);
}

function formatSmsText({ customerName, serviceName, businessName, appointmentDate, appointmentTime }) {
  const rawText = `Hi ${customerName || 'Customer'}, reminder for your ${serviceName || 'appointment'} at ${businessName || 'Turkan Abla'} on ${appointmentDate || ''} at ${appointmentTime || ''}.`;
  return rawText.slice(0, 160);
}

// Simulated sendSms logic matching src/lib/infobip.ts implementation exactly
async function sendSmsSimulated(params, mockFetch, mockEnv) {
  try {
    const rawHost = mockEnv.INFOBIP_BASE_URL;
    const apiKey = mockEnv.INFOBIP_API_KEY;

    if (!rawHost || !apiKey) {
      return {
        success: false,
        error: "INFOBIP_BASE_URL or INFOBIP_API_KEY is missing",
      };
    }

    const cleanHost = rawHost.replace(/^(https?:\/\/)+/, "").replace(/\/+$/, "");
    const url = `https://${cleanHost}/sms/2/text/advanced`;

    const response = await mockFetch(url, {
      method: "POST",
      headers: {
        Authorization: `App ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messages: [
          {
            destinations: [{ to: params.to }],
            from: params.from || "TurkanAbla",
            text: params.text,
          },
        ],
      }),
    });

    const data = await response.json();

    if (data?.messages?.[0]?.status?.name === "MESSAGE_ACCEPTED") {
      return {
        success: true,
        messageId: data.messages[0].messageId,
      };
    }

    const errorMsg =
      data?.messages?.[0]?.status?.description ||
      data?.messages?.[0]?.status?.name ||
      data?.requestError?.serviceException?.text ||
      `Infobip request failed with status ${response.status}`;

    return {
      success: false,
      error: errorMsg,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      error: message,
    };
  }
}

// Simulated send-reminder route SMS processing logic matching route.ts lines 42-64
async function processSmsInRoute(body, sendSmsFn) {
  const { customerPhone, customerName, serviceName, businessName, appointmentDate, appointmentTime } = body;
  let smsId = null;

  if (customerPhone && typeof customerPhone === 'string' && customerPhone.trim()) {
    const sanitizedPhone = sanitizePhoneNumber(customerPhone);
    if (/^\+[1-9]\d{6,14}$/.test(sanitizedPhone)) {
      const rawText = `Hi ${customerName || 'Customer'}, reminder for your ${serviceName || 'appointment'} at ${businessName || 'Turkan Abla'} on ${appointmentDate || ''} at ${appointmentTime || ''}.`;
      const smsText = rawText.slice(0, 160);
      try {
        const smsResult = await sendSmsFn({ to: sanitizedPhone, text: smsText });
        if (smsResult.success && smsResult.messageId) {
          smsId = smsResult.messageId;
        } else {
          // console.warn('SMS reminder failed:', smsResult.error);
          smsId = null;
        }
      } catch (smsError) {
        // console.warn('Unexpected error sending SMS reminder:', smsError);
        smsId = null;
      }
    } else {
      // console.warn('Invalid customerPhone format for SMS:', customerPhone);
      smsId = null;
    }
  }

  return smsId;
}

// ==========================================
// TEST SUITE 1: SMS String Formatting
// ==========================================

test("SMS Formatting - All fields provided", () => {
  const text = formatSmsText({
    customerName: "Elif",
    serviceName: "Haircut",
    businessName: "Güzellik Salonu",
    appointmentDate: "2026-08-10",
    appointmentTime: "15:30"
  });
  assert.equal(text, "Hi Elif, reminder for your Haircut at Güzellik Salonu on 2026-08-10 at 15:30.");
  assert.ok(!text.includes("undefined"));
});

test("SMS Formatting - Missing customerName fallback", () => {
  const text = formatSmsText({
    serviceName: "Haircut",
    businessName: "Güzellik Salonu",
    appointmentDate: "2026-08-10",
    appointmentTime: "15:30"
  });
  assert.equal(text, "Hi Customer, reminder for your Haircut at Güzellik Salonu on 2026-08-10 at 15:30.");
  assert.ok(!text.includes("undefined"));
});

test("SMS Formatting - Missing serviceName fallback", () => {
  const text = formatSmsText({
    customerName: "Elif",
    businessName: "Güzellik Salonu",
    appointmentDate: "2026-08-10",
    appointmentTime: "15:30"
  });
  assert.equal(text, "Hi Elif, reminder for your appointment at Güzellik Salonu on 2026-08-10 at 15:30.");
  assert.ok(!text.includes("undefined"));
});

test("SMS Formatting - Missing businessName fallback", () => {
  const text = formatSmsText({
    customerName: "Elif",
    serviceName: "Haircut",
    appointmentDate: "2026-08-10",
    appointmentTime: "15:30"
  });
  assert.equal(text, "Hi Elif, reminder for your Haircut at Turkan Abla on 2026-08-10 at 15:30.");
  assert.ok(!text.includes("undefined"));
});

test("SMS Formatting - Missing appointmentDate results in empty slot rather than undefined", () => {
  const text = formatSmsText({
    customerName: "Elif",
    serviceName: "Haircut",
    businessName: "Güzellik Salonu",
    appointmentTime: "15:30"
  });
  assert.equal(text, "Hi Elif, reminder for your Haircut at Güzellik Salonu on  at 15:30.");
  assert.ok(!text.includes("undefined"));
});

test("SMS Formatting - Missing appointmentTime results in empty slot rather than undefined", () => {
  const text = formatSmsText({
    customerName: "Elif",
    serviceName: "Haircut",
    businessName: "Güzellik Salonu",
    appointmentDate: "2026-08-10"
  });
  assert.equal(text, "Hi Elif, reminder for your Haircut at Güzellik Salonu on 2026-08-10 at .");
  assert.ok(!text.includes("undefined"));
});

test("SMS Formatting - Empty object (all fields missing)", () => {
  const text = formatSmsText({});
  assert.equal(text, "Hi Customer, reminder for your appointment at Turkan Abla on  at .");
  assert.ok(!text.includes("undefined"));
});

test("SMS Formatting - Explicit nulls for all fields", () => {
  const text = formatSmsText({
    customerName: null,
    serviceName: null,
    businessName: null,
    appointmentDate: null,
    appointmentTime: null
  });
  assert.equal(text, "Hi Customer, reminder for your appointment at Turkan Abla on  at .");
  assert.ok(!text.includes("undefined"));
});

test("SMS Formatting - Explicit string 'undefined' is preserved literally", () => {
  const text = formatSmsText({
    customerName: "undefined",
    serviceName: "Haircut"
  });
  assert.ok(text.includes("undefined"), "Passing string 'undefined' will result in literal 'undefined' in text");
});

test("SMS Formatting - Truncation of multi-byte surrogate pair at char limit 160", () => {
  // Prefix "Hi " is 3 chars. To put high surrogate at index 159 of rawText:
  // customerName needs 156 'A's + emoji "💅" (high surrogate at 156, low surrogate at 157).
  const longName = "A".repeat(156) + "💅";
  const text = formatSmsText({ customerName: longName });
  assert.equal(text.length, 160);
  // Check if surrogate pair was split (last char in text is high surrogate without low surrogate)
  const lastCharCode = text.charCodeAt(159);
  const isHighSurrogate = lastCharCode >= 0xD800 && lastCharCode <= 0xDBFF;
  assert.ok(isHighSurrogate, "Trimming at char index 160 splits surrogate pair, creating invalid Unicode");
});

// ==========================================
// TEST SUITE 2: Phone Number Edge Cases
// ==========================================

test("Phone Number Edge Cases - Empty string", () => {
  const phone = "";
  const sanitized = sanitizePhoneNumber(phone);
  assert.equal(sanitized, "");
  assert.equal(isValidE164(sanitized), false);
});

test("Phone Number Edge Cases - Whitespace only", () => {
  const phone = "   \t\n  ";
  const sanitized = sanitizePhoneNumber(phone);
  assert.equal(sanitized, "");
  assert.equal(isValidE164(sanitized), false);
});

test("Phone Number Edge Cases - Number without leading +", () => {
  const phone = "905551234567";
  const sanitized = sanitizePhoneNumber(phone);
  assert.equal(sanitized, "+905551234567");
  assert.equal(isValidE164(sanitized), true);
});

test("Phone Number Edge Cases - Number with leading + and spaces", () => {
  const phone = " +90 555 123 45 67 ";
  const sanitized = sanitizePhoneNumber(phone);
  assert.equal(sanitized, "+905551234567");
  assert.equal(isValidE164(sanitized), true);
});

test("Phone Number Edge Cases - Number with dashes and parens", () => {
  const phone = "+1 (800) 555-0199";
  const sanitized = sanitizePhoneNumber(phone);
  assert.equal(sanitized, "+18005550199");
  assert.equal(isValidE164(sanitized), true);
});

test("Phone Number Edge Cases - Invalid alpha characters", () => {
  const phone = "+905551234567abc";
  const sanitized = sanitizePhoneNumber(phone);
  assert.equal(sanitized, "+905551234567abc");
  assert.equal(isValidE164(sanitized), false);
});

test("Phone Number Edge Cases - Turkish national format 05XX... prepends + to form +0... which fails E.164", () => {
  const phone = "05321234567";
  const sanitized = sanitizePhoneNumber(phone);
  assert.equal(sanitized, "+05321234567");
  assert.equal(isValidE164(sanitized), false, "National prefix 0 results in +0... which is invalid E.164");
});

test("Phone Number Edge Cases - Too short (< 7 digits)", () => {
  const phone = "+12345";
  const sanitized = sanitizePhoneNumber(phone);
  assert.equal(isValidE164(sanitized), false);
});

test("Phone Number Edge Cases - Too long (> 15 digits)", () => {
  const phone = "+1234567890123456";
  const sanitized = sanitizePhoneNumber(phone);
  assert.equal(isValidE164(sanitized), false);
});

test("Phone Number Edge Cases - Multiple plus signs ++90...", () => {
  const phone = "++905551234567";
  const sanitized = sanitizePhoneNumber(phone);
  assert.equal(sanitized, "++905551234567");
  assert.equal(isValidE164(sanitized), false);
});

// ==========================================
// TEST SUITE 3: Error Safety
// ==========================================

test("Error Safety - sendSms missing env vars returns failure object without throwing", async () => {
  const result = await sendSmsSimulated(
    { to: "+905551234567", text: "Hello" },
    async () => {},
    {} // empty env
  );
  assert.equal(result.success, false);
  assert.equal(result.error, "INFOBIP_BASE_URL or INFOBIP_API_KEY is missing");
});

test("Error Safety - sendSms fetch network exception is caught internally", async () => {
  const mockFetch = async () => {
    throw new Error("Network request failed");
  };
  const mockEnv = { INFOBIP_BASE_URL: "https://api.infobip.com", INFOBIP_API_KEY: "secret" };

  const result = await sendSmsSimulated(
    { to: "+905551234567", text: "Hello" },
    mockFetch,
    mockEnv
  );
  assert.equal(result.success, false);
  assert.equal(result.error, "Network request failed");
});

test("Error Safety - sendSms handles non-JSON response from Infobip gracefully", async () => {
  const mockFetch = async () => ({
    status: 502,
    json: async () => {
      throw new SyntaxError("Unexpected token < in JSON at position 0");
    }
  });
  const mockEnv = { INFOBIP_BASE_URL: "https://api.infobip.com", INFOBIP_API_KEY: "secret" };

  const result = await sendSmsSimulated(
    { to: "+905551234567", text: "Hello" },
    mockFetch,
    mockEnv
  );
  assert.equal(result.success, false);
  assert.equal(result.error, "Unexpected token < in JSON at position 0");
});

test("Error Safety - sendSms handles Infobip API error response", async () => {
  const mockFetch = async () => ({
    status: 400,
    json: async () => ({
      requestError: { serviceException: { text: "Invalid destination address" } }
    })
  });
  const mockEnv = { INFOBIP_BASE_URL: "https://api.infobip.com", INFOBIP_API_KEY: "secret" };

  const result = await sendSmsSimulated(
    { to: "+905551234567", text: "Hello" },
    mockFetch,
    mockEnv
  );
  assert.equal(result.success, false);
  assert.equal(result.error, "Invalid destination address");
});

test("Error Safety - Route handles sendSms throwing exception without failing", async () => {
  // Mock sendSms function that throws directly
  const faultySendSms = async () => {
    throw new Error("Fatal Infobip SDK / Network failure");
  };

  const body = {
    customerPhone: "+905551234567",
    customerName: "Test User"
  };

  const smsId = await processSmsInRoute(body, faultySendSms);
  assert.equal(smsId, null, "Route catches sendSms error and sets smsId to null instead of crashing");
});

test("Error Safety - Route handles sendSms throwing primitive (non-Error)", async () => {
  const faultySendSms = async () => {
    throw "String error exception";
  };

  const body = {
    customerPhone: "+905551234567",
    customerName: "Test User"
  };

  const smsId = await processSmsInRoute(body, faultySendSms);
  assert.equal(smsId, null, "Route catches non-Error exception and sets smsId to null");
});

test("Error Safety - Route handles invalid phone types (number, boolean, object)", async () => {
  const mockSendSms = async () => ({ success: true, messageId: "MSG123" });

  assert.equal(await processSmsInRoute({ customerPhone: 905551234567 }, mockSendSms), null);
  assert.equal(await processSmsInRoute({ customerPhone: true }, mockSendSms), null);
  assert.equal(await processSmsInRoute({ customerPhone: {} }, mockSendSms), null);
  assert.equal(await processSmsInRoute({ customerPhone: null }, mockSendSms), null);
});
