/**
 * Content rules for CRM messages: branding validation, merge tags and a small
 * anti-spam / anti-phishing screen. Dependency-free for node --test.
 */

export type ButtonStyle = "rounded" | "pill" | "square";
export type EmailTemplateId = "classic" | "offer" | "minimal";
export type EmailImageChoice = "none" | "header" | "logo";

export const EMAIL_TEMPLATES: EmailTemplateId[] = ["classic", "offer", "minimal"];
export const BUTTON_STYLES: ButtonStyle[] = ["rounded", "pill", "square"];
export const IMAGE_CHOICES: EmailImageChoice[] = ["none", "header", "logo"];

export interface CrmBranding {
  primaryColor: string;
  accentColor: string;
  buttonStyle: ButtonStyle;
  signOff: string;
  replyTo: string;
  showLogo: boolean;
}

/** Turkan Abla's own palette: black, gold #F2BE71. */
export const DEFAULT_BRANDING: CrmBranding = {
  primaryColor: "#111111",
  accentColor: "#F2BE71",
  buttonStyle: "pill",
  signOff: "",
  replyTo: "",
  showLogo: true,
};

const HEX = /^#[0-9a-fA-F]{6}$/;

export function isHexColor(value: unknown): value is string {
  return typeof value === "string" && HEX.test(value);
}

/** Cleans branding from the browser or the database; invalid fields fall back to defaults. */
export function sanitizeBranding(input: unknown): CrmBranding {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const replyTo = String(raw.replyTo ?? "").trim().toLowerCase().slice(0, 254);
  return {
    primaryColor: isHexColor(raw.primaryColor) ? raw.primaryColor.toUpperCase() : DEFAULT_BRANDING.primaryColor,
    accentColor: isHexColor(raw.accentColor) ? raw.accentColor.toUpperCase() : DEFAULT_BRANDING.accentColor,
    buttonStyle: BUTTON_STYLES.includes(raw.buttonStyle as ButtonStyle) ? (raw.buttonStyle as ButtonStyle) : DEFAULT_BRANDING.buttonStyle,
    signOff: String(raw.signOff ?? "").replace(/\r/g, "").trim().slice(0, 200),
    replyTo: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(replyTo) ? replyTo : "",
    showLogo: raw.showLogo !== false,
  };
}

/** WCAG relative luminance of a #RRGGBB colour. */
export function luminance(hex: string): number {
  const value = isHexColor(hex) ? hex : "#000000";
  const channel = (start: number) => {
    const c = parseInt(value.slice(start, start + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** Black or white, whichever reads better on the given background. */
export function readableTextOn(hex: string): "#111111" | "#FFFFFF" {
  return luminance(hex) > 0.4 ? "#111111" : "#FFFFFF";
}

export function buttonRadius(style: ButtonStyle): string {
  return style === "pill" ? "999px" : style === "square" ? "0px" : "10px";
}

// ---------------------------------------------------------------------------
// Merge tags. Only {firstName} and {businessName}, email only (an SMS body is
// sent as written so the cost shown is the cost charged).
// ---------------------------------------------------------------------------
export function firstNameOf(name: unknown): string {
  return String(name ?? "").trim().split(/\s+/)[0]?.slice(0, 40) || "";
}

export function applyMergeTags(text: string, vars: { firstName: string; businessName: string; fallbackName: string }): string {
  return String(text ?? "")
    .replace(/\{firstName\}/g, vars.firstName || vars.fallbackName)
    .replace(/\{businessName\}/g, vars.businessName);
}

// ---------------------------------------------------------------------------
// Spam / phishing screen - deliberately small: block what is never legitimate
// in a salon's marketing message.
// ---------------------------------------------------------------------------
export const URL_SHORTENERS = [
  "bit.ly", "tinyurl.com", "t.co", "goo.gl", "ow.ly", "is.gd", "buff.ly", "cutt.ly", "rebrand.ly",
  "shorturl.at", "tiny.cc", "rb.gy", "t.ly", "s.id", "v.gd", "lnkd.in", "bl.ink", "short.io", "tr.im",
];

const PHISHING_PATTERNS: RegExp[] = [
  /verify\s+your\s+(account|identity|card|bank)/i,
  /(confirm|update|enter)\s+your\s+(password|card|bank|payment)\s*(details)?/i,
  /account\s+(has\s+been|will\s+be)\s+(suspended|locked|closed)/i,
  /\bbank\s+details\b/i,
  /\bpassword\b/i,
  /\b(bitcoin|crypto|usdt)\b/i,
  /hesab(ınız|iniz)ı?\s+doğrula/i,
  /şifre(niz|nizi)/i,
  /kart\s+bilgi/i,
];

const URL_IN_TEXT = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;

export type ContentProblem = "shortener" | "phishing" | "insecure_link" | "too_many_links" | "bad_button_url";

function hostOf(url: string): string {
  try {
    return new URL(url.startsWith("www.") ? `https://${url}` : url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

export function isShortenerHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^www\./, "");
  return URL_SHORTENERS.some((s) => h === s || h.endsWith(`.${s}`));
}

/** A button link must be a plain https URL that is not a shortener. */
export function isAllowedButtonUrl(value: unknown): boolean {
  const url = String(value ?? "").trim();
  if (!url) return true;
  if (url.length > 500) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;
  return !isShortenerHost(parsed.hostname);
}

/** Returns every problem found; empty = OK to send. */
export function screenContent(parts: { subject?: string; body: string; buttonUrl?: string }, channel: "email" | "sms"): ContentProblem[] {
  const problems = new Set<ContentProblem>();
  const text = `${parts.subject ?? ""}\n${parts.body ?? ""}`;
  const links = text.match(URL_IN_TEXT) ?? [];
  for (const link of links) {
    if (/^http:\/\//i.test(link)) problems.add("insecure_link");
    if (isShortenerHost(hostOf(link))) problems.add("shortener");
  }
  if (links.length > (channel === "sms" ? 1 : 3)) problems.add("too_many_links");
  if (PHISHING_PATTERNS.some((pattern) => pattern.test(text))) problems.add("phishing");
  if (parts.buttonUrl && !isAllowedButtonUrl(parts.buttonUrl)) problems.add("bad_button_url");
  return [...problems];
}
