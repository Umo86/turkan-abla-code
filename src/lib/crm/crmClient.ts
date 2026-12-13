"use client";

import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { sanitizeBranding, type CrmBranding } from "./content";

/** Authenticated JSON fetch for the CRM screens. Throws the server's (translated) message. */
export async function crmFetch<T = Record<string, unknown>>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const token = await getSupabaseAccessToken();
  const response = await fetch(path, {
    method: init?.method ?? (init?.body !== undefined ? "POST" : "GET"),
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(init?.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  const result = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const error = new Error(typeof result.error === "string" && result.error ? result.error : "Request failed.") as Error & { data?: Record<string, unknown> };
    error.data = result;
    throw error;
  }
  return result as T;
}

export interface CrmConsentInfo {
  status: "granted" | "withdrawn";
  source: string;
  grantedAt?: string | null;
  withdrawnAt?: string | null;
}

export interface CrmClientMarketing {
  consent: { email?: CrmConsentInfo; sms?: CrmConsentInfo };
  emailSuppressed: boolean;
  smsSuppressed: boolean;
  smsReachable: boolean;
  stats: { visits: number; lastVisitMs: number | null; totalSpendMinor: number; birthday: string | null; tags: string[]; services: string[] };
}

export interface CrmOverview {
  business: {
    name: string;
    country: string;
    turkey: boolean;
    plan: string;
    published: boolean;
    paused: boolean;
    logoUrl: string;
    headerUrl: string;
    address: string;
    phone: string;
    ownerEmail: string;
  };
  branding: CrmBranding;
  balances: { emailCredits: number; smsCredits: number; emailAllowance: number; emailAllowanceUsed: number; emailAllowanceLeft: number };
  notices: { id: string; kind: string; channel: string | null; detail: Record<string, unknown>; created_at: string }[];
  config: { emailConfigured: boolean; smsConfigured: boolean; smsTestMode: boolean };
  clients: Record<string, CrmClientMarketing>;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/**
 * /api/crm/overview with every part the CRM screens read filled in, so a
 * partial answer (an older server, a failed sub-query, a proxy that strips a
 * key) shows zero credits and no notices instead of crashing the Clients tab.
 */
export function normaliseCrmOverview(raw: unknown): CrmOverview {
  const o = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof CrmOverview, unknown>>;
  const business = (o.business && typeof o.business === "object" ? o.business : {}) as Partial<CrmOverview["business"]>;
  const balances = (o.balances && typeof o.balances === "object" ? o.balances : {}) as Partial<CrmOverview["balances"]>;
  const config = (o.config && typeof o.config === "object" ? o.config : {}) as Partial<CrmOverview["config"]>;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    business: {
      name: str(business.name),
      country: str(business.country),
      turkey: Boolean(business.turkey),
      plan: str(business.plan),
      published: Boolean(business.published),
      paused: Boolean(business.paused),
      logoUrl: str(business.logoUrl),
      headerUrl: str(business.headerUrl),
      address: str(business.address),
      phone: str(business.phone),
      ownerEmail: str(business.ownerEmail),
    },
    branding: sanitizeBranding(o.branding ?? {}),
    balances: {
      emailCredits: num(balances.emailCredits),
      smsCredits: num(balances.smsCredits),
      emailAllowance: num(balances.emailAllowance),
      emailAllowanceUsed: num(balances.emailAllowanceUsed),
      emailAllowanceLeft: num(balances.emailAllowanceLeft),
    },
    notices: Array.isArray(o.notices) ? (o.notices as CrmOverview["notices"]) : [],
    config: {
      emailConfigured: Boolean(config.emailConfigured),
      smsConfigured: Boolean(config.smsConfigured),
      smsTestMode: Boolean(config.smsTestMode),
    },
    clients: o.clients && typeof o.clients === "object" ? (o.clients as CrmOverview["clients"]) : {},
  };
}

export function isEmailMarketable(m: CrmClientMarketing | undefined): boolean {
  return Boolean(m && m.consent.email?.status === "granted" && !m.emailSuppressed);
}

export function isSmsMarketable(m: CrmClientMarketing | undefined): boolean {
  return Boolean(m && m.consent.sms?.status === "granted" && !m.smsSuppressed && m.smsReachable);
}
