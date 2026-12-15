import { cleanOtherCategory } from "./accountIdentity.ts";
import { chosenPrimaryCategory } from "./businessCategory.ts";
import { serviceCategories } from "./constants.ts";
import { foldForSearch } from "./textSearch.ts";

const standard = serviceCategories.filter(name => name !== "Other");
const reserved = new Set(["all", "other", "diğer", "all services", "tüm hizmetler"].map(foldForSearch));

export function categoryName(input: unknown): string {
  const name = cleanOtherCategory(input);
  if (!/\p{L}/u.test(name) || reserved.has(foldForSearch(name)) ||
      /@|https?:|www\.|\d(?:[ .()+-]*\d){6}/i.test(name)) return "";
  return name;
}

// Keep the owner's standard primary category. An extra treatment can be
// searchable without taking over the heading on every listing card.
export function customSearchCategories(extra: Record<string, unknown> | null | undefined): string[] {
  if (!extra) return [];
  const values: string[] = [];
  if (chosenPrimaryCategory(extra) === "Other" ||
      (Array.isArray(extra.signupCategories) && extra.signupCategories.includes("Other"))) {
    values.push(categoryName(extra.otherCategory));
  }
  // Earlier business descriptions were not labelled as public search fields.
  if (extra.businessKind === "other" && extra.publicBusinessKind === true) {
    values.push(categoryName(extra.businessKindOther));
  }
  return [...new Set(values.filter(Boolean))];
}

export function searchCategoryOptions(custom: unknown) {
  const seen = new Set(standard.map(foldForSearch));
  const added: string[] = [];
  if (Array.isArray(custom)) for (const raw of custom) {
    const name = categoryName(raw);
    const key = foldForSearch(name);
    if (name && !seen.has(key)) {
      seen.add(key);
      added.push(name);
    }
  }
  return [...standard, ...added.sort((a,b) => a.localeCompare(b, "en"))];
}
