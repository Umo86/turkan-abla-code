"use client";

import { useCallback } from "react";
import { useT } from "@/context/LocaleContext";
import { categoryLabelKey, homeMessages } from "@/lib/i18n/messages/home";
import { canonicalServiceCategory } from "@/lib/constants";

/**
 * Display label for a stored service category ("Lashes & Brows" ->
 * "Kirpik ve Kaş" in Turkish). The stored value never changes - it is the
 * filter key and the database column. Legacy spellings are mapped first; a
 * custom category the owner typed is shown as typed.
 */
export function useCategoryLabel(): (category: string) => string {
  const t = useT(homeMessages);
  return useCallback(
    (category: string) => {
      const key = categoryLabelKey(canonicalServiceCategory(category));
      return key ? t(key) : category;
    },
    [t]
  );
}
