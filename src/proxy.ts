import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE } from "@/lib/i18n/config";

// On Supabase this proxy refreshed the auth session cookie on every request.
// Neon Auth keeps its own session cookie on the Neon Auth domain and the
// browser SDK refreshes tokens itself, so there is nothing to refresh here.
// Route authorization is still enforced server-side (requireServerRole /
// requireAdmin in the API routes).
//
// PRE-LAUNCH "COMING SOON" GATE
// -----------------------------
// While COMING_SOON is on, every public page is served the /coming-soon page
// (a rewrite, so the URL stays as typed). Left untouched so the platform keeps
// working behind the gate: API routes (Stripe webhooks, crons, auth), sign-in
// and dashboards for existing accounts, and Stripe return pages (none of these are linked from the holding page).
//
// Turn the gate OFF by setting the Vercel env var COMING_SOON=off (or by
// deleting this block). The owner can see the real site by opening any page
// with ?preview=<COMING_SOON_BYPASS>, which sets a cookie for 30 days;
// ?preview=off clears it. There is no default key in code: with
// COMING_SOON_BYPASS unset (or empty) the preview bypass is simply off.
const COMING_SOON = (process.env.COMING_SOON ?? "on").toLowerCase() !== "off";
const BYPASS_KEY = process.env.COMING_SOON_BYPASS || "";
const BYPASS_COOKIE = "ta_preview";
// The cookie holds a hash of the key, not a fixed "1": a hand-made cookie can't
// open the site without the key, and changing COMING_SOON_BYPASS ends every
// earlier preview. Empty when the bypass is off, so no cookie ever matches.
const BYPASS_TOKEN = BYPASS_KEY ? createHash("sha256").update(`ta_preview:${BYPASS_KEY}`).digest("hex") : "";

const ALWAYS_OPEN = [
  "/terms", "/privacy", "/cookies", "/help", "/contact",
  "/coming-soon",
  "/partners",
  "/api",
  "/trpc",
  "/auth",
  "/business/login",
  "/business/start",
  "/dashboard",
  "/customer",
  "/staff",
  "/gs",
  "/reschedule",
  "/checkout",
  // CRM SMS opt-out links (/o/<token>) must work for every texted client.
  "/o",
  "/robots.txt",
  "/sitemap.xml",
  "/manifest.webmanifest",
  "/sw.js",
  "/offline.html",
];

// Stripe's success_url for a paid deal (src/app/api/checkout/route.ts): the
// paying customer must see their voucher. The deal page itself stays gated.
const OPEN_PATTERNS = [/^\/offers\/[^/]+\/success\/?$/];

function isOpenPath(pathname: string): boolean {
  return (
    ALWAYS_OPEN.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)) ||
    OPEN_PATTERNS.some((re) => re.test(pathname))
  );
}

/**
 * ?lang=en / ?lang=tr in ANY address wins over the stored language, for this
 * request (the cookie is rewritten on the request the app sees) and the next
 * ones (the cookie is stored on the response). It used to be ignored once a
 * language was stored, e.g. on the dashboard.
 */
export function proxy(request: NextRequest) {
  const lang = request.nextUrl.searchParams.get("lang");
  if (lang !== "en" && lang !== "tr") return route(request);
  request.cookies.set(LOCALE_COOKIE, lang);
  const res = route(request);
  res.cookies.set(LOCALE_COOKIE, lang, { path: "/", maxAge: LOCALE_COOKIE_MAX_AGE, sameSite: "lax" });
  return res;
}

function route(request: NextRequest): NextResponse {
  // Standalone landing pages (e.g. /partners) get a minimal root layout: no
  // site navbar/footer, but still the cookie banner and consent-gated analytics.
  if (request.nextUrl.pathname === "/partners") {
    const headers = new Headers(request.headers);
    headers.set("x-landing", "1");
    return NextResponse.next({ request: { headers } });
  }

  if (!COMING_SOON) return NextResponse.next({ request: { headers: request.headers } });

  const { pathname, searchParams } = request.nextUrl;
  const preview = searchParams.get("preview");

  if (BYPASS_KEY && preview === BYPASS_KEY) {
    const url = request.nextUrl.clone();
    url.searchParams.delete("preview");
    const res = NextResponse.redirect(url);
    res.cookies.set(BYPASS_COOKIE, BYPASS_TOKEN, {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
    return res;
  }
  if (preview === "off") {
    const url = request.nextUrl.clone();
    url.searchParams.delete("preview");
    const res = NextResponse.redirect(url);
    res.cookies.delete(BYPASS_COOKIE);
    return res;
  }

  if (pathname === "/coming-soon") {
    const headers = new Headers(request.headers);
    headers.set("x-coming-soon", "1");
    return NextResponse.next({ request: { headers } });
  }
  if (isOpenPath(pathname)) return NextResponse.next({ request: { headers: request.headers } });
  if (BYPASS_TOKEN && request.cookies.get(BYPASS_COOKIE)?.value === BYPASS_TOKEN) return NextResponse.next({ request: { headers: request.headers } });

  // Tell the root layout to drop the site chrome (navbar, footer, banners) so
  // the holding page carries no links into the site.
  const headers = new Headers(request.headers);
  headers.set("x-coming-soon", "1");
  return NextResponse.rewrite(new URL("/coming-soon", request.url), { request: { headers } });
}

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|json|webmanifest|ttf|woff2?|png|jpg|jpeg|gif|svg|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Always run for API routes
    "/(api|trpc)(.*)",
  ],
};
