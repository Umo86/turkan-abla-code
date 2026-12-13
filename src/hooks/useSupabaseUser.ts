"use client";

import { useEffect, useState } from "react";
import type { User } from "@/utils/supabase/client";
import { createClient } from "@/utils/supabase/client";
import { observeAccount, onAccountReset } from "@/lib/accountScope";

export interface SupabaseUserState {
  user: User | null;
  /** Role from the user's profiles row (null until loaded / signed out). */
  role: string | null;
  loading: boolean;
}

/**
 * Client-side hook exposing the current Supabase Auth user and their profile
 * role. Replaces the old Firebase `onAuthStateChanged` + Firestore user-doc
 * pattern used across the dashboards and Navbar.
 */
export function useSupabaseUser(): SupabaseUserState {
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const supabase = createClient();
    let active = true;

    const loadRole = async (uid: string) => {
      try {
        const { data } = await supabase.from("profiles").select("role").eq("id", uid).maybeSingle();
        if (active) setRole((data?.role as string) ?? "customer");
      } catch (err) {
        console.warn("useSupabaseUser: role lookup failed", err);
      }
    };

    // A rejected getUser() (network blip, auth endpoint down) used to be an
    // unhandled rejection that left `loading` true forever, so every page
    // gated on it sat on its spinner.
    const readUser = () => supabase.auth.getUser().then(({ data }) => {
      if (!active) return;
      const u = data.user ?? null;
      if (u) observeAccount(u.id, u.email);
      setUser(u);
      setLoading(false);
      if (u) void loadRole(u.id);
      else setRole(null);
    }).catch((err) => {
      console.warn("useSupabaseUser: getUser failed", err);
      if (active) setLoading(false);
    });
    void readUser();

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      const u = session?.user ?? null;
      if (u) observeAccount(u.id, u.email);
      else if (event === "SIGNED_OUT") observeAccount(null);
      setUser(u);
      setLoading(false);
      if (u) void loadRole(u.id);
      else setRole(null);
    });

    // The account changed in this tab (a same-tab sign-in, which the auth
    // client does not broadcast, or a sign-out): nothing of the previous
    // account may stay on screen, so empty first, then read who it is now.
    const stopReset = onAccountReset((next) => {
      if (!active) return;
      setUser(null);
      setRole(null);
      // Signed in as someone else: "loading", not "signed out", until read.
      if (next) {
        setLoading(true);
        void readUser();
      }
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
      stopReset();
    };
  }, []);

  return { user, role, loading };
}
