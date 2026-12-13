import type { NextConfig } from "next";

/**
 * Security headers (B3). One CSP per path so the directives never conflict.
 *
 * `frameable` is true ONLY for /embed/* — the booking widget is designed to be
 * iframed on arbitrary business websites, so it gets `frame-ancestors *` and no
 * X-Frame-Options. Every other path is `frame-ancestors 'none'` + DENY.
 *
 * script/style carry 'unsafe-inline' because Next injects an inline hydration
 * bootstrap and GA/Pixel/Maps use inline snippets; the origin allowlists still
 * restrict which hosts may load scripts, be connected to, or be framed.
 *
 * Mapbox (r48, /discover map): the pinned GL JS + CSS come from
 * api.mapbox.com; styles, fonts and tiles from api.mapbox.com and
 * *.tiles.mapbox.com; usage events go to events.mapbox.com; and the library
 * runs its workers from blob: URLs (worker-src / child-src).
 */
function securityHeaders(opts: { frameable: boolean }): { key: string; value: string }[] {
  // React Fast Refresh (dev only) needs eval + a websocket to the dev server;
  // production Next needs neither, so those relaxations are gated to dev and the
  // shipped policy stays strict.
  const isDev = process.env.NODE_ENV !== "production";
  const devScript = isDev ? " 'unsafe-eval'" : "";
  const devConnect = isDev ? " ws: http://localhost:*" : "";
  // The browser talks to Neon Auth and the Neon Data API directly. Both URLs
  // are baked in at build time (NEXT_PUBLIC_*), so the policy names exactly
  // those two origins; the wildcard is only a fallback for a build without them.
  const neonOrigins = [process.env.NEXT_PUBLIC_NEON_AUTH_URL, process.env.NEXT_PUBLIC_NEON_DATA_API_URL]
    .map((url) => { try { return url ? new URL(url).origin : ""; } catch { return ""; } })
    .filter(Boolean);
  const neonConnect = neonOrigins.length === 2 ? ` ${neonOrigins.join(" ")}` : " https://*.aws.neon.tech";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${devScript} https://js.stripe.com https://maps.googleapis.com https://www.googletagmanager.com https://www.google-analytics.com https://connect.facebook.net https://api.mapbox.com`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://api.mapbox.com",
    "img-src 'self' data: blob: https:",
    "font-src 'self' https://fonts.gstatic.com data:",
    `connect-src 'self'${devConnect}${neonConnect} https://api.stripe.com https://maps.googleapis.com https://places.googleapis.com https://www.googletagmanager.com https://www.google-analytics.com https://region1.google-analytics.com https://www.facebook.com https://api.mapbox.com https://events.mapbox.com https://*.tiles.mapbox.com`,
    "worker-src 'self' blob:",
    "child-src 'self' blob:",
    "frame-src 'self' https://js.stripe.com https://hooks.stripe.com https://www.facebook.com https://www.google.com",
    `frame-ancestors ${opts.frameable ? "*" : "'none'"}`,
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");

  const headers = [
    { key: "Content-Security-Policy", value: csp },
    { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self), payment=(self)" },
  ];
  if (!opts.frameable) headers.push({ key: "X-Frame-Options", value: "DENY" });
  return headers;
}

// A NEXT_PUBLIC_* value is inlined into the browser bundle at build time, so
// a SECRET Mapbox token ("sk.") would be published even though mapboxToken()
// refuses it at runtime. Stop the build (and dev) instead.
if ((process.env.NEXT_PUBLIC_MAPBOX_TOKEN || "").trim().startsWith("sk.")) {
  throw new Error(
    "NEXT_PUBLIC_MAPBOX_TOKEN holds a SECRET Mapbox token (sk.). It would be published in the browser bundle. Use a public pk. token restricted to the site's URLs.",
  );
}

const nextConfig: NextConfig = {
  // Local emulator and browser tests use the loopback address explicitly.
  allowedDevOrigins: ["127.0.0.1"],
  experimental: {
    // Keep production builds reliable on memory-constrained CI and local machines.
    cpus: 1,
    staticGenerationMaxConcurrency: 1,
    staticGenerationMinPagesPerWorker: 100,
  },
  async redirects() {
    return [
      // The business login/onboarding portal moved from /business to
      // /business/login; these keep old staff-invite emails, referral links
      // and onboarding-resume bookmarks working.
      { source: "/business", has: [{ type: "query", key: "inviteId" }], destination: "/business/login", permanent: false },
      { source: "/business", has: [{ type: "query", key: "ref" }], destination: "/business/start", permanent: false },
      { source: "/business", has: [{ type: "query", key: "onboarding" }], destination: "/business/start", permanent: false },
      // Business sign-up moved to its own five-step page; /business/login is
      // sign-in (and staff invites) only. Registration links, the dashboard's
      // old "finish onboarding" link and referral links all land there. The
      // query string is passed through (so ?ref= is kept).
      { source: "/business/login", has: [{ type: "query", key: "mode", value: "register" }], missing: [{ type: "query", key: "inviteId" }], destination: "/business/start", permanent: false },
      { source: "/business/login", has: [{ type: "query", key: "onboarding" }], missing: [{ type: "query", key: "inviteId" }], destination: "/business/start", permanent: false },
      { source: "/business/login", has: [{ type: "query", key: "ref" }], missing: [{ type: "query", key: "inviteId" }], destination: "/business/start", permanent: false },
      // /customer-features was a thin re-export of /features; keep old links working.
      { source: "/customer-features", destination: "/features", permanent: true },
      // Anyone in any country can sign up (5 Dec 2026), so the old list of
      // countries a business could join is gone: 308 to /business.
      { source: "/business/countries", destination: "/business", permanent: true },
    ];
  },
  async headers() {
    return [
      {
        // The service worker file itself must never be cached, or browsers
        // can get stuck on a stale version and never pick up fixes.
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }],
      },
      {
        // The embeddable booking widget must stay iframe-able on partner sites.
        source: "/embed/:path*",
        headers: securityHeaders({ frameable: true }),
      },
      {
        // Everything except /embed/* gets strict clickjacking protection.
        source: "/:path((?!embed).*)",
        headers: securityHeaders({ frameable: false }),
      },
    ];
  },
};

export default nextConfig;
