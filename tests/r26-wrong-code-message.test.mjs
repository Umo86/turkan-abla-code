// r26 fix 2: a wrong or expired sign-in code says so (and points at "Send a
// new code"), instead of the adapter's generic "check the details you entered".
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { getFriendlyErrorMessage, isWrongCodeError } from "../src/lib/errors.ts";
import { commonMessages } from "../src/lib/i18n/messages/common.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const codeError = (code, message = "Bad request") => Object.assign(new Error(message), { code });

test("a refused code is recognised; other failures are not", () => {
  // What Neon Auth's adapter returns for a wrong code: the generic code.
  assert.equal(getFriendlyErrorMessage(codeError("validation_failed")), "Please check the details you entered and try again.");
  assert.equal(isWrongCodeError(codeError("validation_failed")), true);
  assert.equal(isWrongCodeError(codeError("otp_expired")), true);
  assert.equal(isWrongCodeError(codeError("INVALID_OTP")), true);
  assert.equal(isWrongCodeError(codeError("invalid_code")), true);
  assert.equal(isWrongCodeError(new Error("Invalid OTP")), true);
  assert.equal(isWrongCodeError(new Error("That code has expired or is invalid.")), true);
  assert.equal(isWrongCodeError(codeError("over_email_send_rate_limit", "Too many")), false);
  assert.equal(isWrongCodeError(new Error("Failed to fetch")), false);
  assert.equal(isWrongCodeError(null), false);
});

test("the new message exists in both languages and names the way out", () => {
  const en = commonMessages.en["login.code.wrongOrExpired"];
  const tr = commonMessages.tr["login.code.wrongOrExpired"];
  assert.match(en, /expired/);
  assert.match(en, /new code/);
  assert.match(tr, /süresi doldu/);
  assert.match(tr, /yeni bir kod/);
  // Never says whether the address has an account.
  assert.doesNotMatch(en, /account|registered|not found/i);
});

test("customer, business and staff sign-in show it for a wrong code", () => {
  for (const page of ["src/app/customer/page.tsx", "src/app/business/login/page.tsx", "src/app/staff/login/page.tsx"]) {
    const source = read(page);
    assert.match(source, /login\.error === "invalid_code"[^?]*\?\s*t\("login\.code\.wrongOrExpired"\)/, page);
    // The resend action stays on the code step.
    assert.match(source, /login\.code\.resend/, page);
  }
  assert.match(read("src/app/business/login/page.tsx"), /isWrongCodeError\(caught\) \? t\("login\.code\.wrongOrExpired"\)/);
  assert.match(read("src/components/ProfilePage.tsx"), /isWrongCodeError\(err\) \? t\("login\.code\.wrongOrExpired"\)/);
  const auth = read("src/lib/auth.ts");
  assert.match(auth, /isWrongCodeError\(error\) \? "invalid_code"/);
  // The invitation sign-in tags only a refused code, not every failure.
  const invite = auth.slice(auth.indexOf("export const acceptStaffInviteWithCode"));
  assert.match(invite, /isWrongCodeError\(error\) \? "invalid_code" : \(error as \{ code\?: string \} \| null\)\?\.code/);
  assert.doesNotMatch(invite.slice(0, invite.indexOf("if (!user)")), /new AuthError\([^;]*?, "invalid_code"\)/);
});
