"use client";

import { BUSINESS_KINDS, TEAM_SIZES, type BusinessKind, type TeamSize } from "@/lib/businessOnboarding";
import { OTHER_CATEGORY_MAX } from "@/lib/accountIdentity";
import { ChoiceCards, TextField } from "./FormFields";
import type { BusinessDraft, FieldMessages, WizardT } from "./wizardTypes";

/** Step 2: the name customers know, the kind of business, and team size. */
export default function StepBusiness({ draft, onChange, errors, t }: { draft: BusinessDraft; onChange: (patch: Partial<BusinessDraft>) => void; errors: FieldMessages; t: WizardT }) {
  return (
    <div className="space-y-6">
      <TextField label={t("biz.name")} help={t("biz.nameHelp")} value={draft.businessName} onChange={(businessName) => onChange({ businessName })} error={errors.businessName} autoComplete="organization" maxLength={120} />
      <div>
        <ChoiceCards<BusinessKind>
          name="business-kind"
          legend={t("biz.kind.legend")}
          help={t("biz.kind.help")}
          value={draft.businessKind}
          onChange={(businessKind) => onChange({ businessKind })}
          error={errors.businessKind}
          options={BUSINESS_KINDS.map((kind) => ({ value: kind, label: t(`biz.kind.${kind}`) }))}
        />
        {draft.businessKind === "other" && (
          <TextField className="mt-3" label={t("biz.kindOther")} placeholder={t("biz.kindOtherPlaceholder")} value={draft.businessKindOther} onChange={(businessKindOther) => onChange({ businessKindOther })} error={errors.businessKindOther ? t("offer.customError") : undefined} maxLength={OTHER_CATEGORY_MAX} />
        )}
      </div>
      <ChoiceCards<TeamSize>
        name="team-size"
        legend={t("biz.team.legend")}
        help={t("biz.team.help")}
        columns={3}
        value={draft.teamSize}
        onChange={(teamSize) => onChange({ teamSize })}
        error={errors.teamSize}
        options={TEAM_SIZES.map((size) => ({ value: size, label: t(`biz.team.${size}`) }))}
      />
    </div>
  );
}
