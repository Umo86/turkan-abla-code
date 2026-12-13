import type { MetadataRoute } from "next";

const BASE = "https://www.turkanabla.com";

/**
 * Crawler rules. Public marketing, discovery and business-profile pages are
 * open; anything behind auth or that mutates state is kept out of the index -
 * dashboards, the admin console, API routes, the OTP/checkout/reschedule flows,
 * and the embeddable widget (which should rank via its host page, not itself).
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/dashboard",
        "/customer/dashboard",
        "/staff/",
        "/gs",
        "/auth/",
        "/reset-password",
        "/reschedule",
        "/checkout/",
        "/embed/",
      ],
    },
    sitemap: `${BASE}/sitemap.xml`,
    host: BASE,
  };
}
