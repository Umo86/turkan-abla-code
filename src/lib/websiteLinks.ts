/**
 * Public-profile website links. A "Website" that is really another booking
 * platform sends our visitors straight to a competitor, so those are dropped;
 * tracking parameters are stripped from everything else.
 */

const COMPETITOR_HOSTS = [
  "setmore.com",
  "fresha.com",
  "treatwell.co.uk",
  "treatwell.com",
  "treatwell.es",
  "booksy.com",
  "vagaro.com",
  "squareup.com",
  "square.site",
  "acuityscheduling.com",
  "as.me",
  "calendly.com",
  "mindbodyonline.com",
  "mindbody.io",
  "schedulicity.com",
  "styleseat.com",
  "timely.com",
  "gettimely.com",
  "phorest.com",
  "phorestapp.com",
  "planity.com",
  "simplybook.me",
  "simplybook.it",
  "resurva.com",
  "salonrunner.com",
  "setster.com",
  "genbook.com",
  "reservio.com",
  "booker.com",
  "myonlinebooker.com",
  "bookingbug.com",
  "jane.app",
  "bookero.org",
  "zenoti.com",
  "boulevard.io",
  "joinblvd.com",
];

function isCompetitorHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^www\./, "");
  return COMPETITOR_HOSTS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

/**
 * The website to show on a public profile: an https/http URL with utm_* and
 * click-id parameters removed, or "" when the value is unusable or points at
 * another booking platform.
 */
export function publicWebsiteUrl(raw: string | null | undefined): string {
  const value = String(raw ?? "").trim();
  if (!value) return "";
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    return "";
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return "";
  if (!url.hostname.includes(".")) return "";
  if (isCompetitorHost(url.hostname)) return "";
  for (const key of [...url.searchParams.keys()]) {
    if (/^utm_/i.test(key) || ["fbclid", "gclid", "msclkid", "igshid", "mc_cid", "mc_eid"].includes(key.toLowerCase())) {
      url.searchParams.delete(key);
    }
  }
  let out = url.toString();
  // A bare origin round-trips with a trailing slash; drop it for display.
  if (url.pathname === "/" && !url.search && !url.hash) out = out.replace(/\/$/, "");
  return out;
}
