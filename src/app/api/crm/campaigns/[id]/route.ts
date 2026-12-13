import { NextResponse } from "next/server";
import { CrmError, crmErrorResponse, crmT, isUuid, requireCrmOwner } from "@/lib/crm/crmApi";
import { cancelCampaign } from "@/lib/crm/crmServer";

export const dynamic = "force-dynamic";

/** Cancels a SCHEDULED campaign of the caller's business; everything reserved is refunded. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const t = crmT(request);
  try {
    const user = await requireCrmOwner(request);
    const { id } = await params;
    if (!isUuid(id)) throw new CrmError("err.badRequest", 400);
    const cancelled = await cancelCampaign(id, user.uid);
    if (!cancelled) throw new CrmError("err.cannotCancel", 409);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return crmErrorResponse(error, t);
  }
}
