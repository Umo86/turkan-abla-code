import "server-only";

import { NextResponse } from "next/server";
import { publicErrorMessage } from "@/lib/publicError";
import { requireServerRole, serverErrorStatus, type AuthenticatedServerUser } from "@/lib/serverAuth";
import { localeFromRequest } from "@/utils/locale";
import { makeT, type TFunction } from "@/lib/i18n/t";
import type { Locale } from "@/lib/i18n/config";
import { crmMessages } from "@/lib/i18n/messages/crm";

type CrmDict = (typeof crmMessages)["en"];
export type CrmT = TFunction<CrmDict>;
export type CrmErrorKey = Extract<keyof CrmDict, `err.${string}`>;

/** A user-facing CRM refusal: a translated message and an HTTP status. */
export class CrmError extends Error {
  constructor(
    public key: CrmErrorKey,
    public status: number,
    public vars?: Record<string, string | number>,
    public extra?: Record<string, unknown>
  ) {
    super(key);
  }
}

/** The locale each bound CRM t() was made for, so error answers use it too. */
const crmLocales = new WeakMap<CrmT, Locale>();

export function crmT(request: Request): CrmT {
  const locale = localeFromRequest(request);
  const t = makeT(crmMessages, locale);
  crmLocales.set(t, locale);
  return t;
}

/**
 * The CRM is the OWNER's: requireServerRole(["business"]) - a staff login
 * (role "staff") is refused here, so staff can never see campaigns, credits,
 * consent tools or another business's clients. Every query below is scoped to
 * user.uid, which IS the business id.
 */
export async function requireCrmOwner(request: Request): Promise<AuthenticatedServerUser> {
  return requireServerRole(request, ["business"]);
}

export function crmErrorResponse(error: unknown, t: CrmT, fallbackKey: CrmErrorKey = "err.generic") {
  if (error instanceof CrmError) {
    return NextResponse.json({ error: t(error.key, error.vars), code: error.key, ...(error.extra ?? {}) }, { status: error.status });
  }
  console.error("[crm] route error:", error);
  const status = serverErrorStatus(error);
  const message = status === 500 ? t(fallbackKey) : publicErrorMessage(error, t(fallbackKey), crmLocales.get(t));
  return NextResponse.json({ error: message }, { status });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}
