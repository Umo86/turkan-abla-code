"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/utils/supabase/client";
import { useSupabaseUser } from "@/hooks/useSupabaseUser";
import { normalizeCountry } from "@/lib/markets";

/**
 * The signed-in business's registered country and listing status, read from
 * its own row (the owner-read RLS policy covers the client-side read). Both
 * are null while loading.
 */
export function useBusinessCountry(): { country: string | null; listingStatus: string | null } {
  const { user } = useSupabaseUser();
  const [state, setState] = useState<{ country: string | null; listingStatus: string | null }>({ country: null, listingStatus: null });

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void (async () => {
      const supabase = createClient();
      const { data } = await supabase.from("businesses").select("matching_profile, listing_status").eq("id", user.id).maybeSingle();
      if (cancelled) return;
      const profile = (data?.matching_profile ?? {}) as Record<string, unknown>;
      setState({
        country: normalizeCountry(profile.country),
        listingStatus: (data?.listing_status as string) || null,
      });
    })();
    return () => { cancelled = true; };
  }, [user]);

  return state;
}
