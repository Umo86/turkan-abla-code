"use client";

import { Info } from "lucide-react";
import { AUDIENCES, CATEGORY_GROUPS, type Audience } from "@/lib/businessOnboarding";
import { OTHER_CATEGORY, OTHER_CATEGORY_MAX } from "@/lib/accountIdentity";
import { regulatedCategoriesIn } from "@/lib/regulatedCategories";
import { LANGUAGE_OPTIONS } from "@/lib/setupSections";
import { ChipGroup, ChoiceCards, ErrorLine, TextField } from "./FormFields";
import type { BusinessDraft, FieldMessages, WizardT } from "./wizardTypes";

/**
 * Step 3: treatments as grouped chips, and who the business serves. Choosing
 * a higher-risk treatment shows a note, not a blocker - the licence details
 * are asked for in the dashboard checklist before those categories go live.
 */
export default function StepOffer({ draft, onChange, errors, t, categoryLabel, languageLabel }: { draft: BusinessDraft; onChange: (patch: Partial<BusinessDraft>) => void; errors: FieldMessages; t: WizardT; categoryLabel: (value: string) => string; languageLabel: (value: string) => string }) {
  const toggle = (value: string) => onChange({ categories: draft.categories.includes(value) ? draft.categories.filter((item) => item !== value) : [...draft.categories, value] });
  const regulated = regulatedCategoriesIn(draft.categories);
  const languageOptions = [...new Set<string>([...LANGUAGE_OPTIONS, ...draft.languages])];
  const toggleLanguage = (value: string) => onChange({ languages: draft.languages.includes(value) ? draft.languages.filter((item) => item !== value) : [...draft.languages, value] });
  return (
    <div className="space-y-6">
      <fieldset aria-describedby={`offer-help${errors.categories ? " offer-error" : ""}`} data-group-invalid={errors.categories ? "true" : undefined}>
        <legend className="mb-1.5 block text-sm font-semibold text-gray-900">{t("offer.legend")}</legend>
        <p id="offer-help" className="mb-3 text-sm text-gray-600">{t("offer.help")}</p>
        <div className="space-y-4">
          {CATEGORY_GROUPS.map((group) => (
            <ChipGroup
              key={group.id}
              legend={t(`offer.group.${group.id}` as Parameters<WizardT>[0])}
              legendClassName="mb-1.5 block text-xs font-bold uppercase tracking-wide text-gray-600"
              options={group.categories.map((value) => ({ value, label: categoryLabel(value) }))}
              selected={draft.categories}
              onToggle={toggle}
              error={Boolean(errors.categories)}
            />
          ))}
        </div>
        <ErrorLine id="offer-error" message={errors.categories} />
        <p className="mt-2 text-sm text-gray-600" aria-live="polite">{draft.categories.length > 0 ? t("offer.selected", { count: draft.categories.length }) : ""}</p>
      </fieldset>

      {draft.categories.includes(OTHER_CATEGORY) && (
        <TextField label={t("offer.otherLabel")} placeholder={t("offer.otherPlaceholder")} value={draft.otherCategory} onChange={(otherCategory) => onChange({ otherCategory })} error={errors.otherCategory ? t("offer.customError") : undefined} maxLength={OTHER_CATEGORY_MAX} />
      )}

      {regulated.length > 0 && (
        <div className="flex gap-3 rounded-xl border border-gray-200 bg-gray-50 p-4 text-sm text-gray-800" role="note">
          <Info size={18} className="mt-0.5 shrink-0 text-gray-600" aria-hidden="true" />
          <p><span className="font-semibold">{regulated.map(categoryLabel).join(", ")}.</span> {t("offer.regulated")}</p>
        </div>
      )}

      <ChoiceCards<Audience>
        name="audience"
        legend={t("offer.audience.legend")}
        help={t("offer.audience.help")}
        columns={3}
        value={draft.audience}
        onChange={(audience) => onChange({ audience })}
        error={errors.audience}
        options={AUDIENCES.map((audience) => ({ value: audience, label: t(`offer.audience.${audience}`) }))}
      />

      {/* Shown on the public page ("Good to know"); also editable later in the checklist. */}
      <details className="rounded-xl border border-gray-200 p-4">
        <summary className="cursor-pointer text-sm font-semibold">{t("offer.languages.optional")}{draft.languages.length > 0 ? " (" + draft.languages.length + ")" : ""}</summary>
        <div className="mt-4">
          <ChipGroup
            legend={t("offer.languages.legend")}
            describedBy="offer-languages-help"
            options={languageOptions.map((value) => ({ value, label: languageLabel(value) }))}
            selected={draft.languages}
            onToggle={toggleLanguage}
          />
          <p id="offer-languages-help" className="mt-2 text-sm text-gray-600">{t("offer.languages.help")}</p>
        </div>
      </details>
    </div>
  );
}
