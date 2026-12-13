import pg from "pg";
export const SITE = process.env.SITE;            // preview origin
export const SHARE = process.env.SHARE;          // _vercel_share token
export const AUTH = process.env.AUTH;
export const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
export const q = async (sql, params = []) => (await db.query(sql, params)).rows;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- results ---------------------------------------------------------------
export const results = [];
export function check(name, ok, detail = "") {
  results.push({ name, ok: !!ok, detail: String(detail).slice(0, 300) });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  -> " + String(detail).slice(0, 300)}`);
  return !!ok;
}

// --- Vercel protection bypass cookie --------------------------------------
let bypassCookie = "";
export async function getBypass() {
  if (bypassCookie) return bypassCookie;
  const r = await fetch(`${SITE}/?_vercel_share=${SHARE}`, { redirect: "manual" });
  const sc = r.headers.getSetCookie?.() || [];
  bypassCookie = sc.map((c) => c.split(";")[0]).join("; ");
  return bypassCookie;
}

// --- app API ------------------------------------------------------------------
export async function api(method, path, { token, body, headers = {} } = {}) {
  const cookie = await getBypass();
  const r = await fetch(SITE + path, {
    method,
    headers: { cookie, ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text: text.slice(0, 500) };
}

// --- mail.tm disposable inbox --------------------------------------------------
const MT = "https://api.mail.tm";
export async function newInbox(tag) {
  const domains = await (await fetch(`${MT}/domains`)).json();
  const domain = domains["hydra:member"][0].domain;
  const password = "Mt!" + Math.random().toString(36).slice(2, 12);
  let address, r;
  for (let i = 0; i < 5; i++) {
    address = `qa${tag.replace(/[^a-z]/g, "")}${Math.floor(Math.random() * 1e9)}@${domain}`.toLowerCase();
    r = await fetch(`${MT}/accounts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address, password }) });
    if (r.ok) break;
    if (r.status === 429) await sleep(5000);
  }
  if (!r.ok) throw new Error("mail.tm account: " + r.status + " " + (await r.text()));
  r = await fetch(`${MT}/token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address, password }) });
  const { token } = await r.json();
  return { address, token, seen: new Set() };
}
export async function waitForMail(inbox, { match = /./, timeoutMs = 90000 } = {}) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const list = await (await fetch(`${MT}/messages`, { headers: { authorization: `Bearer ${inbox.token}` } })).json();
    for (const m of list["hydra:member"] || []) {
      if (inbox.seen.has(m.id)) continue;
      const full = await (await fetch(`${MT}/messages/${m.id}`, { headers: { authorization: `Bearer ${inbox.token}` } })).json();
      const text = `${full.subject}\n${full.text || ""}\n${(full.html || []).join("\n")}`;
      if (match.test(text)) { inbox.seen.add(m.id); return { subject: full.subject, from: full.from?.address, text }; }
    }
    await sleep(3000);
  }
  return null;
}
export const otpFrom = (mail) => (mail?.text.match(/\b(\d{6})\b/) || [])[1] || null;

// --- Neon Auth (Better Auth REST) ---------------------------------------------
function cookiesFrom(res, jar) {
  for (const c of res.headers.getSetCookie?.() || []) {
    const [kv] = c.split(";"); const i = kv.indexOf("=");
    jar.set(kv.slice(0, i).trim(), kv.slice(i + 1));
  }
}
export function authSession() {
  const jar = new Map();
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  async function call(path, body) {
    const r = await fetch(AUTH + path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", origin: SITE, cookie: cookie() }, body: body ? JSON.stringify(body) : undefined });
    cookiesFrom(r, jar);
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
    return { status: r.status, json: j, text: t.slice(0, 300) };
  }
  return {
    call,
    signUp: (email, password, name) => call("/sign-up/email", { email, password, name }),
    signIn: (email, password) => call("/sign-in/email", { email, password }),
    sendOtp: (email) => call("/email-otp/send-verification-otp", { email, type: "email-verification" }),
    verify: (email, otp) => call("/email-otp/verify-email", { email, otp }),
    async jwt() { const r = await call("/token"); return r.json?.token || null; },
  };
}
