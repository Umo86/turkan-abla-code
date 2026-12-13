import { NextResponse } from "next/server";
import { isLocalContactVerificationBypassEnabled } from "@/lib/localEnvironment";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(
    { localEmulatorMode: isLocalContactVerificationBypassEnabled() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
