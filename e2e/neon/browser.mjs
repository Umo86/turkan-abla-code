// Real-browser pass: the pages exactly as a person uses them, with the Neon
// auth adapter, Data API and app API all running in Chromium.
import fs from "node:fs";
import { chromium } from "playwright";
import { SITE, SHARE, check, results, newInbox, waitForMail, otpFrom, q, db } from "./lib.mjs";

const ids = JSON.parse(fs.readFileSync("ids.json", "utf8"));
const PW = "QaPass!2345678";
fs.mkdirSync("shots", { recursive: true });
const browser = await chromium.launch();

async function newPage(label) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.request.get(`${SITE}/?_vercel_share=${SHARE}`); // protection-bypass cookie
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const problems = [];
  page.on("console", (m) => { if (m.type() === "error") problems.push(`console: ${m.text().slice(0, 200)}`); });
  page.on("pageerror", (e) => problems.push(`pageerror: ${String(e).slice(0, 200)}`));
  page.on("response", (r) => {
    const u = r.url();
    if (r.status() >= 400 && (u.startsWith(SITE) || u.includes("neon.tech")) && !u.includes("/_vercel/") && !u.includes("favicon"))
      problems.push(`${r.status()} ${r.request().method()} ${u.replace(SITE, "").slice(0, 140)}`);
  });
  return { ctx, page, problems, label };
}
async function shot(p, name) { await p.page.screenshot({ path: `shots/${name}.png`, fullPage: false }).catch(() => {}); }
// The Vercel preview toolbar script is blocked by the app's CSP on previews only.
const ALWAYS_ALLOW = [/vercel\.live/, /permissions policy violation: payment/];
function report(p, name, allow = []) {
  allow = [...allow, ...ALWAYS_ALLOW];
  const real = p.problems.filter((x) => !allow.some((a) => a.test(x)));
  check(`${name}: no console errors / failed requests`, real.length === 0, real.slice(0, 6).join(" | "));
  p.problems.length = 0;
}
async function waitUrl(page, re, ms = 30000) {
  try { await page.waitForURL(re, { timeout: ms }); return true; } catch { return false; }
}

// --------------------------------------------------------------- customer sign-up via the UI
{
  const p = await newPage("cust-ui");
  const inbox = await newInbox("custui");
  await p.page.goto(`${SITE}/customer`, { waitUntil: "networkidle" });
  // the second pill button is "Sign up"
  await p.page.locator("div.rounded-full.p-1 button").nth(1).click();
  await p.page.fill("#customer-register-name", "UI Customer");
  await p.page.fill("#customer-register-email", inbox.address);
  await p.page.fill("#customer-register-phone", "77009" + String(Math.floor(Math.random()*1e5)).padStart(5, "0"));
  await p.page.fill("#customer-register-password", PW);
  await p.page.fill("#customer-register-confirm-password", PW);
  await p.page.check("#customer-register-consent");
  await p.page.locator("form button[type=submit]").last().click();
  const gotOtpScreen = await p.page.waitForSelector("#otp-code-input", { timeout: 30000 }).then(() => true).catch(() => false);
  await shot(p, "cust-1-after-signup");
  check("[ui cust] sign-up form -> code screen", gotOtpScreen, (await p.page.locator("[role=alert], .text-red-600, .text-red-700").allInnerTexts().catch(() => [])).join(" "));
  const mail = gotOtpScreen ? await waitForMail(inbox, { match: /\b\d{6}\b/ }) : null;
  const otp = otpFrom(mail);
  check("[ui cust] code email arrived", !!otp, "no email");
  await p.page.fill("#otp-code-input", otp || "000000");
  await p.page.locator("#otp-code-input").press("Enter");
  const onboarded = await waitUrl(p.page, /\/customer\/onboarding|\/customer\/dashboard/);
  await shot(p, "cust-2-after-verify");
  check("[ui cust] code accepted -> onboarding", onboarded, p.page.url());
  const [row] = await q("select role, email_verified, display_name from profiles where email = $1", [inbox.address]);
  check("[ui cust] profile created in Neon from the UI", row?.role === "customer" && row?.email_verified === true, JSON.stringify(row));
  await p.page.waitForTimeout(3000);
  await shot(p, "cust-3-onboarding");
  report(p, "[ui cust] sign-up journey");
  // a second email should not have been sent (one dispatch per sign-up)
  const extra = await waitForMail(inbox, { match: /\b\d{6}\b/, timeoutMs: 8000 });
  check("[ui cust] no duplicate code email", !extra, extra?.subject);
  await p.ctx.close();
}

// --------------------------------------------------------------- customer sign-in + dashboard
{
  const p = await newPage("cust-login");
  await p.page.goto(`${SITE}/customer`, { waitUntil: "networkidle" });
  await p.page.fill("#customer-login-email", ids.emails.C);
  await p.page.fill("#customer-login-password", ids.newPw);
  await p.page.locator("form button[type=submit]").last().click();
  const ok = await waitUrl(p.page, /\/customer\/dashboard|\/customer\/onboarding|\/discover|\/$/);
  await p.page.waitForLoadState("networkidle").catch(() => {});
  await p.page.waitForTimeout(3000);
  await shot(p, "cust-4-dashboard");
  check("[ui cust] sign in -> dashboard", ok && !/\/customer$/.test(new URL(p.page.url()).pathname), p.page.url());
  const body = await p.page.locator("body").innerText();
  check("[ui cust] dashboard shows data read back from Neon (review + loyalty points)", /1 review/i.test(body) && /40 points/i.test(body), body.replace(/\s+/g, " ").slice(0, 300));
  await p.page.locator("button", { hasText: /My Bookings/i }).first().click().catch(() => {});
  await p.page.waitForTimeout(2500);
  const bk = await p.page.locator("body").innerText();
  check("[ui cust] My Bookings lists the Ayla appointments", /Ayla Hair Studio/i.test(bk) || /QA Cut/i.test(bk), bk.replace(/\s+/g, " ").slice(0, 300));
  report(p, "[ui cust] dashboard");
  // public pages while signed in
  for (const path of ["/discover", "/offers", "/gift-cards"]) {
    await p.page.goto(SITE + path, { waitUntil: "networkidle" });
    await p.page.waitForTimeout(1500);
    report(p, `[ui cust] ${path}`);
  }
  // sign-out keeps working
  await p.ctx.close();
}

// --------------------------------------------------------------- the salon's public page
{
  const p = await newPage("public");
  const [biz] = await q("select slug from businesses where id = $1", [ids.B]);
  const path = biz?.slug ? `/${biz.slug}` : `/business/${ids.B}`;
  const r = await p.page.goto(SITE + path, { waitUntil: "networkidle" });
  await p.page.waitForTimeout(2000);
  await shot(p, "public-salon");
  const body = await p.page.locator("body").innerText();
  check(`[ui public] salon page ${path} renders`, r?.status() === 200 && /Ayla Hair Studio/.test(body) && /QA Cut/.test(body), `${r?.status()} ${body.slice(0, 200)}`);
  report(p, "[ui public] salon page");
  for (const path2 of ["/", "/discover", "/salons", "/pricing"]) {
    await p.page.goto(SITE + path2, { waitUntil: "networkidle" });
    await p.page.waitForTimeout(1000);
    report(p, `[ui public] ${path2}`);
  }
  await p.ctx.close();
}

// --------------------------------------------------------------- business owner sign-in + dashboard
{
  const p = await newPage("biz");
  await p.page.goto(`${SITE}/business/login`, { waitUntil: "networkidle" });
  await p.page.fill("input[type=email]", ids.emails.B);
  await p.page.fill("input[type=password]", PW);
  await p.page.locator("input[type=password]").press("Enter");
  const ok = await waitUrl(p.page, /\/dashboard/);
  await p.page.waitForLoadState("networkidle").catch(() => {});
  await p.page.waitForTimeout(4000);
  await shot(p, "biz-dashboard");
  check("[ui biz] sign in -> dashboard", ok, p.page.url());
  const body = await p.page.locator("body").innerText();
  check("[ui biz] dashboard loads the salon", /Ayla Hair Studio|QA Cut|QA Customer/i.test(body), body.slice(0, 300));
  report(p, "[ui biz] dashboard");
  // walk every dashboard tab the sidebar offers
  const tabs = await p.page.locator("nav button, aside button").allInnerTexts().catch(() => []);
  const seen = new Set();
  for (const label of tabs.map((t) => t.trim()).filter((t) => t && t.length < 30)) {
    if (seen.has(label) || /sign out|log out|çıkış/i.test(label)) continue;
    seen.add(label);
    await p.page.locator("nav button, aside button", { hasText: label }).first().click({ timeout: 3000 }).catch(() => {});
    await p.page.waitForTimeout(1500);
  }
  await shot(p, "biz-dashboard-last-tab");
  console.log("   dashboard tabs visited:", [...seen].join(", "));
  report(p, "[ui biz] dashboard tabs");
  await p.ctx.close();
}

// --------------------------------------------------------------- staff sign-in + dashboard
{
  const p = await newPage("staff");
  await p.page.goto(`${SITE}/staff/login`, { waitUntil: "networkidle" });
  await p.page.fill("#staff-login-email", ids.emails.S);
  await p.page.fill("#staff-login-password", PW);
  await p.page.locator("#staff-login-password").press("Enter");
  const ok = await waitUrl(p.page, /\/staff\/dashboard/);
  await p.page.waitForLoadState("networkidle").catch(() => {});
  await p.page.waitForTimeout(4000);
  await shot(p, "staff-dashboard");
  check("[ui staff] sign in -> staff dashboard", ok, p.page.url());
  report(p, "[ui staff] dashboard");
  await p.ctx.close();
}

// --------------------------------------------------------------- admin panel
{
  const p = await newPage("admin");
  await p.page.goto(`${SITE}/gs`, { waitUntil: "networkidle" });
  await shot(p, "admin-0");
  const emailBox = p.page.locator("input[type=email]");
  if (await emailBox.count()) {
    await emailBox.first().fill("qa-admin@example.com");
    await p.page.fill("input[type=password]", PW);
    await p.page.locator("input[type=password]").press("Enter");
  }
  await p.page.waitForTimeout(6000);
  await shot(p, "admin-1");
  const body = await p.page.locator("body").innerText();
  check("[ui admin] admin panel opens with data", /users|bookings|businesses|overview/i.test(body) && !/not an administrator|sign in to continue/i.test(body), body.slice(0, 300));
  report(p, "[ui admin] panel");
  await p.ctx.close();
}

await browser.close();
const failed = results.filter((x) => !x.ok);
console.log(`\nUI TOTAL ${results.length}  PASS ${results.length - failed.length}  FAIL ${failed.length}`);
fs.writeFileSync("ui-results.json", JSON.stringify(results, null, 1));
await db.end();
